/* The renderer of the 3D airport page (docs/sim-gta6.html). Plain WebGL 2, no dependencies.

   Units are metres. x = east, y = up, z = south (so north is -z). Headings are radians clockwise from north.

   const scene = createFlightScene(canvas, { look: 'golden' });
   scene.setPlace({ mid, far, near, photos, glow });     // real ground: see setPlace below
   scene.setBuildings(Float32Array);                     // 8 numbers each: x, y, z, rotation, width, height, depth, seed
   scene.setStructures([{ x, y, z, w, d, h, rot, kind }]);   // bridges
   scene.setShapes([Float32Array]);                      // true building shapes: 11 numbers per vertex, see VERT in app.js
   scene.setClose(i, { box, photo, glow });              // a sharper square: photo image, glow { n, data } of its street lamps
   scene.setLamps(Float32Array);                         // 4 numbers each: x, y, z, class
   scene.setFlight({ actual: [{ t, x, y, z }], predictions: [{ label, t, x, y, z, near, miss, color }], scale });
   scene.setLook('golden' | 'dusk' | 'night' | 'day');
   scene.render({ time, clock, eye, target, fov, traffic: [{ x, y, z, heading, scale, paint }], lights, boats, cables });
   scene.setLiveries({ canvas, columns, rows });         // airline drawings, see liveries.js; paint is one airline's entry
   scene.project(x, y, z);                               // CSS pixels, for HTML labels
*/
import { maker, model, shapeOf } from './aircraft.js';
export const LOOKS = {
  golden: { sunEl: .085, sunAz: -.2, zenith: [.09,.2,.46], mid: [.36,.31,.5], horizon: [1.05,.44,.24], glow: [1.7,.6,.17], sun: [9,4.4,1.8],
    cloudLit: [1.75,.68,.4], cloudDark: [.2,.16,.31], ambient: [.44,.4,.56], cover: .56, lights: .4, stars: 0, exposure: .8, haze: 40000, water: [.008,.05,.075], shallow: [.05,.36,.36] },
  dusk: { sunEl: .012, sunAz: -.2, zenith: [.045,.055,.24], mid: [.36,.13,.42], horizon: [1.15,.3,.36], glow: [1.9,.42,.24], sun: [3.4,1.1,.6],
    cloudLit: [1.7,.42,.52], cloudDark: [.13,.08,.25], ambient: [.27,.2,.42], cover: .6, lights: .85, stars: .3, exposure: 1.05, haze: 28000, water: [.008,.018,.06], shallow: [.03,.16,.22] },
  night: { sunEl: .42, sunAz: -.32, zenith: [.006,.01,.034], mid: [.018,.026,.075], horizon: [.12,.065,.16], glow: [.05,.07,.13], sun: [.34,.42,.62],
    cloudLit: [.13,.13,.22], cloudDark: [.03,.025,.06], ambient: [.04,.045,.1], cover: .5, lights: 1, stars: 1, exposure: 1.75, haze: 34000, water: [.002,.006,.016], shallow: [.005,.03,.045] },
  day: { sunEl: .75, sunAz: .75, zenith: [.07,.24,.66], mid: [.24,.5,.88], horizon: [.72,.86,1], glow: [.8,.75,.6], sun: [6.2,5.6,4.7],
    cloudLit: [2.1,2.05,1.95], cloudDark: [.5,.58,.74], ambient: [.55,.68,.88], cover: .5, lights: 0, stars: 0, exposure: .68, haze: 42000, water: [.004,.07,.13], shallow: [.05,.52,.52], ground: .5 },
};
/* Position, heading, pitch and bank at a moment on a timed track. */
export function sampleTrack(p, t) {
  const at = q => {
    q = Math.max(p[0].t, Math.min(p[p.length - 1].t, q));
    let i = 1, hi = p.length - 1; while (i < hi) { const m = (i + hi) >> 1; if (p[m].t < q) i = m + 1; else hi = m; }
    const a = p[i - 1], b = p[i], f = (q - a.t) / (b.t - a.t || 1);
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f];
  };
  const end = p[p.length - 1].t, dir = q => { q = Math.max(p[0].t + 1.5, Math.min(end - 1.5, q)); const a = at(q - 1.5), b = at(q + 1.5); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; };
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const c = at(t), d = dir(t), h = Math.atan2(d[0], -d[2]), a = dir(t - 6), b = dir(t + 6);
  const rate = wrap(Math.atan2(b[0], -b[2]) - Math.atan2(a[0], -a[2])) / 12, speed = Math.hypot(...d) / 3;
  return { x: c[0], y: c[1], z: c[2], heading: h, pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) + .035, roll: Math.max(-.6, Math.min(.6, Math.atan(rate * speed / 9.8))), speed };
}

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;
const COMMON = `
uniform mat4 uVP; uniform vec3 uCam,uSun,uSunCol,uAmb; uniform float uHaze,uLights,uClock; uniform sampler2D uSky,uTer,uTerFar,uNear,uMid,uFar,uGlow,uSharp0,uSharp1; uniform vec4 uTerBox,uFarBox,uNearBox,uClose[2]; uniform vec2 uSharp;
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 vnd(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
 float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+1.);
 return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));}
vec3 skyL(vec3 d,float l){return textureLod(uSky,vec2(atan(d.x,abs(d.x)+abs(d.z)<1e-5?1.:-d.z)/6.2831853+.5,sqrt(max(d.y,0.))),l).rgb;}
vec3 haze(vec3 c,vec3 w){vec3 v=w-uCam;float d=length(v);v/=d;float f=1.-exp(-pow(d/uHaze,1.35));
 return mix(c,skyL(normalize(vec3(v.x,.025,v.z)),4.5),f);}
float inside(vec2 u,float s){vec2 e=min(u,1.-u);return smoothstep(0.,s,min(e.x,e.y));}
vec2 ter(vec2 p){vec2 u=(p-uTerBox.xy)/uTerBox.zw,v=(p-uFarBox.xy)/uFarBox.zw;float k=inside(u,.02);
 if(k>=1.)return textureLod(uTer,u,0.).rg;
 vec2 f=inside(v,.001)>0.?textureLod(uTerFar,v,0.).rg:vec2(-60,0);
 return k>0.?mix(f,textureLod(uTer,u,0.).rg,k):f;}
vec3 photo(vec2 p,vec2 dx,vec2 dy){vec2 n=(p-uNearBox.xy)/uNearBox.zw,m=(p-uTerBox.xy)/uTerBox.zw,f=(p-uFarBox.xy)/uFarBox.zw;
 float a=inside(n,.03),b=inside(m,.03);vec3 c=vec3(0);
 if(b<1.)c=textureGrad(uFar,f,dx/uFarBox.zw,dy/uFarBox.zw).rgb;
 if(b>0.&&a<1.)c=mix(c,textureGrad(uMid,m,dx/uTerBox.zw,dy/uTerBox.zw).rgb,b);
 if(a>0.)c=mix(c,textureGrad(uNear,n,dx/uNearBox.zw,dy/uNearBox.zw).rgb,a);
 vec2 s0=(p-uClose[0].xy)/uClose[0].zw,s1=(p-uClose[1].xy)/uClose[1].zw;float k0=inside(s0,.03)*uSharp.x,k1=inside(s1,.03)*uSharp.y;
 if(k0>0.)c=mix(c,textureGrad(uSharp0,s0,dx/uClose[0].zw,dy/uClose[0].zw).rgb,k0);
 if(k1>0.)c=mix(c,textureGrad(uSharp1,s1,dx/uClose[1].zw,dy/uClose[1].zw).rgb,k1);
 return c;}
/* landing and taxi lights: beams from up to four lamps, falling on the ground and on aircraft ahead */
uniform vec4 uBp[4];uniform vec3 uBd[4];
vec3 beams(vec3 w,vec3 n,float skip){float s=0.;for(int i=0;i<4;i++){if(uBp[i].w<=0.)continue;vec3 v=w-uBp[i].xyz;float r=length(v);v/=r;
 s+=uBp[i].w*(smoothstep(.965,.995,dot(v,uBd[i]))*.5+smoothstep(.99,.999,dot(v,uBd[i])))*(.25+.75*max(dot(n,-v),0.))/(1.+r*r/14000.)*smoothstep(skip*.6,skip+.01,r);}return vec3(1.,.96,.88)*s;}
float ggx(float nh,float a2){float d=nh*nh*(a2-1.)+1.;return a2/(3.14159*d*d);}
`;
const FULL = HEAD + `out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,1.,1.);}`;

/* Sky and ray-marched clouds, baked once per look into a dome texture that also feeds every reflection. */
const BAKE = HEAD + `in vec2 v;out vec4 o;
uniform vec3 uSun,zenith,mid,horizon,glow,cloudLit,cloudDark;uniform float cover,stars;
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=p-i;f=f*f*(3.-2.*f);vec2 e=vec2(0,1);
 return mix(mix(mix(h31(i),h31(i+e.yxx),f.x),mix(h31(i+e.xyx),h31(i+e.yyx),f.x),f.y),mix(mix(h31(i+e.xxy),h31(i+e.yxy),f.x),mix(h31(i+e.xyy),h31(i+1.),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}
float dens(vec3 p){float h=(p.y-1.5)/2.6;if(h<0.||h>1.)return 0.;
 float big=vn(vec3(p.xz*.13,2.3))*.65+vn(vec3(p.xz*.31,8.1))*.35;
 float c=cover*smoothstep(.22,.72,big);
 return max(0.,fbm(p*vec3(.8,1.,.8))+c-.72-h*h*.34-.25*(1.-smoothstep(0.,.07,h)))*7.;}
vec3 sky(vec3 d){float e=d.y,m=max(dot(d,uSun),0.);
 vec3 c=mix(horizon,mid,smoothstep(0.,.2,e));c=mix(c,zenith,smoothstep(.1,.72,e));
 float side=.5+.5*dot(normalize(d.xz+1e-5),normalize(uSun.xz));
 c*=mix(.62,1.,side*side*(1.-e)+e);
 return c+glow*(pow(m,5.)*.22+pow(m,40.)*.4+pow(m,420.)*1.1)*exp(-max(e-uSun.y,0.)*3.);}
void main(){float y=v.y*v.y,a=(v.x-.5)*6.2831853,r=sqrt(max(0.,1.-y*y));vec3 d=vec3(sin(a)*r,y,-cos(a)*r);
 vec3 c=sky(d);
 vec3 sp=d*170.,si=floor(sp);float sh=h31(si);c+=stars*step(.992,sh)*smoothstep(.45,.05,length(sp-si-.5))*(sh-.99)*110.*smoothstep(.03,.3,y);
 float m=max(dot(d,uSun),0.);
 if(y>.01){vec2 q=d.xz/y*9.;float ci=fbm(vec3(q.x*.05+q.y*.02,q.y*.17-q.x*.05,1.))*.7+fbm(vec3(q*.3,4.))*.3;
  c=mix(c,cloudLit*(.45+.8*pow(m,3.)),smoothstep(.5,.8,ci)*.5*smoothstep(.02,.16,y));
  float t0=1.5/y,t1=min(4.1/y,85.);
  if(t0<85.){float st=(t1-t0)/44.,t=t0+st*h31(vec3(gl_FragCoord.xy,1.)),T=1.;vec3 L=vec3(0);float wt=0.,ws=0.;
   vec3 ld=normalize(vec3(uSun.x,max(uSun.y,.16),uSun.z));
   for(int i=0;i<44&&T>.02;i++,t+=st){vec3 p=d*t+vec3(5,0,3);float n=dens(p);if(n<=0.)continue;
    float s=0.;for(int j=1;j<5;j++)s+=dens(p+ld*float(j)*.24)*.24;
    float b=exp(-s*1.5),ph=.55+1.6*pow(m,8.);
    vec3 e=cloudLit*(b*ph+.25*exp(-s*.35))+cloudDark*(.55+.6*(p.y-1.5)/2.6);
    float k=1.-exp(-n*min(st,.5)*1.7);L+=T*k*e;wt+=T*k*t;ws+=T*k;T*=1.-k;}
   float f=ws>0.?exp(-wt/ws/42.):1.;c=mix(c,c*T+L,f);}}
 o=vec4(min(c,vec3(60)),1);}`;

const SKYF = HEAD + COMMON + `in vec2 v;out vec4 o;uniform mat4 uInv;uniform float uDisc;
void main(){vec4 p=uInv*vec4(v*2.-1.,1,1);vec3 d=normalize(p.xyz/p.w-uCam);vec3 c=skyL(d,0.);
 float m=dot(d,uSun);c+=uSunCol*uDisc*smoothstep(.99985,.99991,m)*smoothstep(-.004,.004,d.y)*5.;o=vec4(c,1);}`;

const WATERV = HEAD + COMMON + `out vec3 w;void main(){vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;w=vec3(uCam.x+q.x*700000.,0,uCam.z+q.y*700000.);gl_Position=uVP*vec4(w,1);}`;
const WATER = HEAD + COMMON + `in vec3 w;out vec4 o;uniform vec3 uDeep,uShal;uniform float uPix;
void main(){vec3 V=uCam-w;float d=length(V);V/=d;float foot=d*uPix/sqrt(max(V.y,.02));
 vec2 g=vec2(0);float lost=0.,L=170.,am=.075;mat2 R=mat2(.8,.6,-.6,.8);vec2 p=w.xz;mat2 M=mat2(1);
 for(int i=0;i<6;i++){float k=1.-smoothstep(.25,.9,foot/L);
  if(k>0.){vec3 n=vnd(M*p/L+vec2(uClock*(.05+.09*float(i)),float(i)*17.));g+=(n.yz*M)*am*k;}
  lost+=am*am*(1.-k*k)*.55;L*=.47;am*=1.1;M=R*M;}
 float gust=vnd(w.xz/1400.).x*.6+vnd(w.xz/420.+9.).x*.4;g*=.55+.8*gust;lost*=.4+.9*gust;
 vec3 N=normalize(vec3(-g.x,1,-g.y));
 float nv=clamp(dot(N,V),.03,1.),F=.02+.98*pow(1.-nv,5.)/(1.+lost*14.);
 vec3 r=reflect(-V,N);r.y=abs(r.y)+lost*1.1;r=normalize(r);
 vec3 refl=skyL(r,2.5+min(lost*30.,2.5));
 float dep=-ter(w.xz).x;float sh=exp(-max(dep,0.)/7.);
 vec3 sun=uSunCol*max(uSun.y+.12,.1);
 vec3 body=mix(uDeep,uShal,sh)*(uAmb*1.1+sun*.35);
 vec3 H=normalize(V+uSun);float a2=.0009+lost*.55;
 float sp=ggx(max(dot(N,H),0.),a2)*(.02+.98*pow(clamp(1.-dot(V,H),0.,1.),5.))/(4.*max(nv,.12));
 vec3 c=mix(body,refl,F)+uSunCol*min(sp*.16,1.5)*smoothstep(-.02,.05,uSun.y);
 float fo=smoothstep(3.2,.2,dep+2.*vnd(w.xz/24.+uClock*.1).x)*step(-3.,dep)*smoothstep(.35,.7,vnd(w.xz/9.-uClock*.2).x+.25);
 float cap=smoothstep(.86,1.05,vnd(w.xz/vec2(13,5)+uClock*.13).x*(.6+.5*gust)+.12*vnd(w.xz/2.3).x)*(1.-smoothstep(1.,9.,foot));
 c=mix(c,uAmb*1.1+sun*.5,clamp(fo*.8+cap*.4,0.,1.));
 o=vec4(haze(c,w),1);}`;

/* The ground: square rings of a grid around the camera, each twice as coarse as the one inside it. Towards its edge a
   ring's odd vertices slide onto the next ring's grid, so the rings meet without gaps. */
const RN = 128;
const TERV = HEAD + COMMON + `layout(location=0)in vec2 p;uniform vec3 uRing;out vec3 w;void main(){vec2 g=p*${RN}.,q=uRing.xy+g*uRing.z;vec2 far=abs(q-uCam.xz)/(uRing.z*${RN / 2}.);
 float a=clamp((max(far.x,far.y)-.72)/.2,0.,1.);q-=fract(g*.5)*2.*uRing.z*a;w=vec3(q.x,max(ter(q).x,0.),q.y);gl_Position=uVP*vec4(w,1);}`;
const TERF = HEAD + COMMON + `in vec3 w;out vec4 o;uniform float uPix,uDay,uRwN;uniform sampler2D uStreet0,uStreet1;uniform vec2 uStreet;uniform vec4 uHole,uRw[8];
float bar(float x,float a,float b,float f){return smoothstep(a-f,a+f,x)*smoothstep(b+f,b-f,x);}
/* runways, 46 m wide: worn asphalt with painted edges, centre line, thresholds and touchdown marks */
vec4 runway(vec2 p,float foot){vec4 r=vec4(0);for(int i=0;i<int(uRwN);i++){vec2 a=uRw[i].xy,d=uRw[i].zw-a;float L=length(d);d/=L;vec2 q=p-a;float s=dot(q,d),x=q.x*d.y-q.y*d.x,ax=abs(x),e=min(s,L-s),f=max(foot,.15);
  float on=smoothstep(30.+f,30.-f,ax)*smoothstep(-f-8.,f-8.,e);if(on<=0.)continue;
  vec3 c=vec3(.1,.1,.105)*(.8+.4*vnd(p/11.).x);c=mix(c,vec3(.17,.165,.16),smoothstep(23.,24.5,ax));
  c*=1.-.45*exp(-x*x/60.)*bar(e,150.,900.,120.);
  float m=bar(ax,21.6,22.6,f)+step(ax,1.+f)*smoothstep(.45+f/3.,.45-f/3.,ax)*step(fract(s/61.),.6)*step(140.,e)*1.;
  m+=bar(e,8.,46.,f)*bar(ax,2.,21.,f)*mix(step(fract(ax/3.6),.5),.5,smoothstep(.4,2.,f));
  m+=bar(e,300.,345.,f)*bar(ax,5.,13.,f)+bar(e,150.,172.,f)*bar(ax,5.,11.,f)*step(.3,fract(ax/3.));
  r=mix(r,vec4(mix(c,vec3(.78),clamp(m,0.,1.)*.85),1),on);}return r;}
void main(){vec2 p=w.xz,dx=dFdx(p),dy=dFdy(p);if(p.x>uHole.x&&p.y>uHole.y&&p.x<uHole.z&&p.y<uHole.w)discard;
 vec2 t=ter(p);if(t.x<0.)discard;float h=t.x,d=length(uCam-w),foot=d*uPix*2.;
 float e=max(uTerBox.z/2048.,d*.002);vec3 N=normalize(vec3(ter(p-vec2(e,0)).x-ter(p+vec2(e,0)).x,2.*e,ter(p-vec2(0,e)).x-ter(p+vec2(0,e)).x));
 if(h<1.5)N=vec3(0,1,0);
 vec3 c=photo(p,dx,dy);float n1=vnd(p/210.).x;
 vec3 veg=mix(vec3(.05,.08,.04),vec3(.12,.13,.07),n1);c=mix(veg,c,smoothstep(.0008,.004,dot(c,vec3(.333))));
 c=pow(c,vec3(.88))*1.3;
 float close=1.-smoothstep(1.,9.,foot);if(close>0.)c*=1.+close*((vnd(p/7.).x-.5)*.35+(vnd(p/1.9).x-.5)*.4);
 if(foot<14.){vec4 rw=runway(p,foot);c=mix(c,rw.rgb,rw.a*(1.-smoothstep(9.,14.,foot)));}
 float nl=max(dot(N,uSun),0.),flatl=max(uSun.y,0.);
 vec3 L=uSunCol*(nl*.75+flatl*.25+.035*smoothstep(-.02,.08,uSun.y))*.62+uAmb*(.55+.45*N.y);
 vec3 q=c*L*uDay;
 if(t.y>.5){vec3 V=normalize(uCam-w),n=normalize(vec3((vnd(p/9.+uClock*.2).yz)*.04,1.).xzy),r=reflect(-V,n);r.y=abs(r.y);float F=.03+.97*pow(1.-max(dot(n,V),0.),5.);q=mix(vec3(.012,.03,.035)*(uAmb+uSunCol*flatl),skyL(r,2.),F);}
 vec2 gu=(p-uTerBox.xy)/uTerBox.zw;float gl=texture(uGlow,gu).r*step(0.,min(min(gu.x,gu.y),min(1.-gu.x,1.-gu.y)));
 vec2 s0=(p-uClose[0].xy)/uClose[0].zw,s1=(p-uClose[1].xy)/uClose[1].zw;float k0=inside(s0,.03)*uStreet.x,k1=inside(s1,.03)*uStreet.y;
 if(k0>0.)gl=mix(gl,gl*.3+texture(uStreet0,s0).r*2.2,k0);if(k1>0.)gl=mix(gl,gl*.3+texture(uStreet1,s1).r*2.2,k1);
 q+=vec3(1.,.55,.24)*uLights*uLights*gl*(.25+c*2.2)*.8;
 q+=c*beams(w,N,0.);
 o=vec4(haze(q,w),1);}`;

const BLDV = HEAD + COMMON + `layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 a;layout(location=3)in vec4 b;out vec3 w,N,l;flat out vec4 k;
void main(){vec3 q=p*b.xyz;float s=sin(a.w),c=cos(a.w);w=vec3(c*q.x-s*q.z,q.y,s*q.x+c*q.z)+a.xyz;N=vec3(c*n.x-s*n.z,n.y,s*n.x+c*n.z);l=vec3(abs(n.x)>.5?q.z:q.x,q.y,abs(n.x));k=b;gl_Position=uVP*vec4(w,1);}`;
const BLDF = HEAD + COMMON + `in vec3 w,N,l;flat in vec4 k;out vec4 o;
void main(){float s=k.w;vec3 V=normalize(uCam-w);vec3 c,em=vec3(0);float gl=0.;vec2 dx=dFdx(w.xz),dy=dFdy(w.xz);vec3 ph=pow(photo(w.xz,dx,dy),vec3(.85))*1.35;
 if(s>=2.){c=s>=5.?vec3(.8,.79,.76):s>=4.?vec3(.62,.12,.06):s>=3.?vec3(.07,.07,.08):vec3(.5,.47,.45);}
 else{float r=h21(vec2(s*91.,3.));bool glass=k.y>55.&&h21(vec2(s*53.,2.))>.4;c=r<.3?vec3(.8,.66,.56):r<.5?vec3(.78,.5,.45):r<.7?vec3(.52,.68,.66):r<.85?vec3(.85,.8,.72):vec3(.25,.31,.38);
  if(glass)c=mix(vec3(.16,.21,.26),vec3(.3,.37,.4),r);if(k.x<0.){float q=-k.x-1.;c=pow(vec3(floor(q/1024.),mod(floor(q/32.),32.),mod(q,32.))/31.,vec3(2.2))*.9+.02;}
  if(N.y<.5){vec2 g=vec2(l.x/3.4,l.y/3.7),id=floor(g),f=fract(g);float fw=max(fwidth(g.x),fwidth(g.y));float a=smoothstep(.9,.25,fw),home=smoothstep(16.,9.,k.y);c=mix(c,mix(vec3(.62,.58,.53),c,.35),home);
   float wi=step(.16,f.x)*step(f.x,.84)*step(.25,f.y)*step(f.y,.85);if(glass)wi=step(.05,f.x)*step(.14,f.y);gl=mix(.48,wi,a)*mix(1.,.35,home);if(glass)gl=mix(.85,wi,a);
   float on=step(1.-(k.y>40.?.42:.3)*uLights,h21(id+s*777.+l.z*31.));
   vec3 lc=mix(vec3(1.,.62,.28),vec3(.8,.9,1.),step(.72,h21(id*1.7+s*55.)));
   em=lc*uLights*mix(k.y>40.?.11:.075,wi*on,a)*1.5;
   if(k.y>70.&&h21(vec2(s*37.,8.))>.6){float cr=smoothstep(k.y-4.,k.y-3.,l.y);em+=mix(vec3(1.5,.12,.75),vec3(.08,1.1,1.3),step(.5,h21(vec2(s*13.,1.))))*cr*uLights*2.2;}
   em*=mix(1.,.55,home);
  }else c=ph;}
 if(s>=5.)em=c*vec3(1.,.93,.82)*uLights*uLights*.3;
 vec3 L=uSunCol*max(dot(N,uSun),0.)*.55+uAmb*(.62+.38*N.y)*mix(.55,1.,smoothstep(0.,25.,l.y+N.y*30.));
 vec3 R=reflect(-V,N);R.y=abs(R.y);float F=.06+.94*pow(clamp(1.-dot(N,V),0.,1.),5.);
 vec3 q=mix(c,c*.22,gl)*L+skyL(R,3.)*gl*(.22+F*.7)+em;
 o=vec4(haze(q,w),1);}`;

/* buildings in their true shape share the look of the boxes; k.x below zero is a color of their own */
const SHPV = HEAD + COMMON + `layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec2 s;layout(location=3)in vec3 b;out vec3 w,N,l;flat out vec4 k;
void main(){w=p;N=n;l=vec3(s,abs(n.x)>abs(n.z)?1.:0.);k=vec4(b.x,b.y,0.,b.z);gl_Position=uVP*vec4(w,1);}`;

const MESHV = HEAD + COMMON + `layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in float m;layout(location=3)in vec3 q;layout(location=4)in vec4 h;layout(location=5)in vec3 x;uniform mat4 uM;uniform float uAct[7];out vec3 w,N,l;flat out float mt;
void main(){l=q;mt=m;vec3 a=p;if(m>7.5){vec3 d=p-q;float t=uClock*(m<8.5?41.:23.),c=cos(t),s=sin(t);a=q+(m<8.5?vec3(c*d.x-s*d.y,s*d.x+c*d.y,d.z):vec3(c*d.x-s*d.z,d.y,s*d.x+c*d.z));}
 vec3 nn=n;if(h.w>-.5){int i=int(h.w+.5);float g=uAct[i];if(i==0){if(g<.004)a=h.xyz;g=1.-g;}float an=length(x)*g;
  if(abs(an)>1e-4){vec3 k=normalize(x),d=a-h.xyz;float c=cos(an),s=sin(an);a=h.xyz+d*c+cross(k,d)*s+k*dot(k,d)*(1.-c);nn=n*c+cross(k,n)*s+k*dot(k,n)*(1.-c);}}
 w=(uM*vec4(a,1)).xyz;N=mat3(uM)*nn;gl_Position=uVP*vec4(w,1);}`;
const MESHF = HEAD + COMMON + `in vec3 w,N,l;flat in float mt;out vec4 o;uniform sampler2D uLiv;uniform vec4 uCell,uRear;uniform vec3 uBody,uBelly,uEng;uniform vec2 uMark;uniform float uLogo;
/* the airline's drawings: a cell holds the fin, 10 by 7.6 m, above a strip with the name for the side */
vec3 cell(vec2 u){u=clamp(u,.015,.985);return textureGrad(uLiv,uCell.xy+u*uCell.zw,dFdx(l.zy)*uCell.zw*vec2(.1,.11),dFdy(l.zy)*uCell.zw*vec2(.1,.11)).rgb;}
void main(){vec3 V=normalize(uCam-w),n=normalize(N);if(dot(n,V)<0.)n=-n;
 vec3 c=uBody;float ro=.28,f0=.045,em=0.;
 if(mt<.5){
  c=mix(c,uBelly,smoothstep(-.85,-.95,l.y));
  if(uRear.a>.5&&l.z>7.)c=mix(c,uRear.rgb,smoothstep(3.6,3.7,l.z*.32+l.y*1.1));
  vec2 t=vec2((l.z+14.)/9.,(1.72-l.y)/1.05);if(uMark.x>.5&&t.x>0.&&t.x<1.&&t.y>0.&&t.y<1.){if(l.x>0.)t.x=1.-t.x;c=cell(vec2(t.x,.8125+.1875*clamp(t.y,.08,.92)));}
  if(abs(l.y-.45)<.2&&l.z>-13.&&l.z<12.){float f=abs(fract(l.z/.62)-.5);if(f<.24){c=vec3(.03);ro=.08;em=uLights*.9;}}
  if(l.z<-16.6&&l.z>-17.9&&l.y>.35){c=vec3(.02);ro=.05;}}
 else if(mt<1.5){ro=.36;if(l.z<-3.&&abs(abs(l.x)-5.6)<1.35&&l.y<-.85){c=uEng;ro=.25;}
  else{c=vec3(.6,.62,.65);float x=abs(l.x),te=x<6.2?1.9+x*.03:mix(2.,5.8,(x-6.2)/11.3);float ln=abs(l.z-(te-1.2));if(x>2.4&&x<16.5&&ln<.05)c*=.45;if(x>2.4&&l.z>te-1.2)c*=.93;}}
 else if(mt<2.5){c=vec3(.025);ro=.5;}
 else if(mt<3.5){float z=l.z;if(uMark.y>.5&&l.x>0.)z=2.*(13.3+(l.y-1.)*.62)-z;c=cell(vec2((z-9.5)/10.,clamp((8.4-l.y)/7.6,0.,.99)*.8125));}
 else if(mt<4.5){c=vec3(.75);ro=.18;f0=.6;}
 else if(mt<5.5)c=vec3(.9,.88,.85);
 else if(mt<6.5)c=uBody;
 else{c=vec3(.03);ro=.5;}
 float a=ro*ro,nl=max(dot(n,uSun),0.),nv=clamp(dot(n,V),.05,1.);vec3 H=normalize(V+uSun);
 float F=f0+(1.-f0)*pow(1.-nv,5.)*(1.-ro*.6);vec3 R=reflect(-V,n);vec3 env=R.y>0.?skyL(R,1.+ro*8.):skyL(vec3(R.x,-R.y,R.z),4.)*.35;
 vec3 q=c*(uSunCol*nl*.32+uAmb*(.6+.4*n.y)+skyL(vec3(n.x,abs(n.y)*.5+.05,n.z)*vec3(1),6.)*.28)+env*F;
 q+=uSunCol*min(ggx(max(dot(n,H),0.),a*a),40.)*(f0+(1.-f0)*pow(clamp(1.-dot(V,H),0.,1.),5.))*nl/(4.*nv+.4);
 q+=vec3(1.,.75,.45)*em;
 q+=(c+.02)*beams(w,n,35.);
 /* logo lights: a lamp on each tailplane shines up at its side of the fin, and spills a little on what is around it */
 if(uLogo>0.&&l.z>8.&&(mt<1.5||(mt>2.5&&mt<3.5))){vec3 d=vec3(abs(l.x)-4.4,l.y-1.5,l.z-15.4);float r2=dot(d,d);
  float g=mt>2.5?.5+16./r2:mt>.5?.9*exp(-r2*.55):.3*smoothstep(.6,1.6,l.y)*exp(-r2*.03);q+=(c+.025)*vec3(1.,.95,.86)*uLogo*g;}
 o=vec4(haze(q,w),1);}`;

const RIBV = HEAD + COMMON + `layout(location=0)in vec3 p;layout(location=1)in vec2 s;layout(location=2)in vec3 e;out vec3 k;out float hw;out vec3 w;
void main(){hw=max(19.,length(uCam-p)*.0032);w=p+vec3(s.x,0,s.y)*e.x*hw;k=e;gl_Position=uVP*vec4(w,1);}`;
const RIBF = HEAD + COMMON + `in vec3 k,w;in float hw;out vec4 o;uniform float uT,uBright;uniform vec3 uRib;
void main(){float x=abs(k.x),fw=fwidth(k.x);float ed=smoothstep(1.-max(.07,fw*3.),1.-max(.05,fw*1.8),x);
 float ah=k.z-uT;if(ah<.25)discard;float near=smoothstep(.25,2.2,ah);
 float ch=fract((k.y+x*26.)/120.-uClock*.35);float pf=fwidth(k.y)/120.;float arrow=smoothstep(.72,.74,ch)*smoothstep(.96,.94,ch)*(1.-smoothstep(.05,.25,pf));
 float a=(ed*.95+.15+arrow*.3)*near;o=vec4(uRib*uBright*(ed*.9+.35+arrow*.4)*near,a*.8);}`;

const LINV = HEAD + COMMON + `layout(location=0)in vec2 c;layout(location=1)in vec3 a;layout(location=2)in vec3 b;layout(location=3)in vec4 col;layout(location=4)in vec4 st;uniform vec2 uRes;out vec4 kc;out vec3 kv;
void main(){vec4 A=uVP*vec4(a,1),B=uVP*vec4(b,1);float n=1.;if(A.w<n&&B.w<n){gl_Position=vec4(2,2,2,1);return;}
 if(A.w<n)A=mix(A,B,(n-A.w)/(B.w-A.w));if(B.w<n)B=mix(B,A,(n-B.w)/(A.w-B.w));
 vec2 sa=A.xy/A.w*uRes,sb=B.xy/B.w*uRes,d=sb-sa;float len=length(d);d=len>.01?d/len:vec2(1,0);
 vec4 P=c.x<.5?A:B;P.xy+=vec2(-d.y,d.x)*c.y*(st.x+1.)/uRes*P.w;kc=vec4(col.rgb,mix(st.z,st.w,c.x)*col.a);kv=vec3(c.y*(st.x+1.),st.x,c.x*len*.5*st.y);gl_Position=P;}`;
const LINF = HEAD + `in vec4 kc;in vec3 kv;out vec4 o;void main(){float a=smoothstep(kv.y+1.,kv.y-1.,abs(kv.x))*kc.a;if(kv.z>0.)a*=smoothstep(.62,.55,abs(fract(kv.z/16.)*2.-1.));o=vec4(kc.rgb*a,a);}`;

/* Sprites hold a constant pixel size. kinds: 0 light, 1 prediction, 2 actual position, 3 traffic diamond */
const SPRV = HEAD + COMMON + `layout(location=0)in vec2 c;layout(location=1)in vec4 a;layout(location=2)in vec4 b;uniform vec2 uRes;out vec2 q;flat out vec4 k;
void main(){vec4 P=uVP*vec4(a.xyz,1);q=c;k=b;P.xy+=c*a.w*2./uRes*P.w;gl_Position=P;}`;
const SPRF = HEAD + `in vec2 q;flat in vec4 k;out vec4 o;uniform float uClock;
void main(){float r=length(q),w=fwidth(r)+.001;
 if(k.w<.5){float g=exp(-r*r*7.)+.9*exp(-r*r*60.);o=vec4(k.rgb*g*smoothstep(1.,.7,r),0);return;}
 if(k.w<1.5){float core=smoothstep(.34+w,.34-w,r),rim=smoothstep(.43+w,.43-w,r),pu=fract(uClock*.45),wv=smoothstep(.05,0.,abs(r-.42-pu*.55))*(1.-pu)*.8;
  vec3 c=k.rgb*(core*(1.15-.5*r+.5*smoothstep(.2,0.,length(q-vec2(-.1,.11))))+wv*.8+.28*exp(-r*r*5.)*(1.-rim)*smoothstep(1.,.6,r));o=vec4(mix(c,vec3(.02,0.,.03),rim-core),max(rim,wv*.3));return;}
 if(k.w<2.5){float O=smoothstep(.92+w,.92-w,r),A=smoothstep(.74+w,.74-w,r),B=smoothstep(.42+w,.42-w,r);o=vec4(k.rgb*(A-B)+vec3(.02)*(O-A+B),O);return;}
 float d=abs(q.x)+abs(q.y),e=fwidth(d);float A=smoothstep(.95+e,.95-e,d),B=smoothstep(.72+e,.72-e,d),C=smoothstep(.38+e,.38-e,d);o=vec4(k.rgb*(B-C),A*.75);}`;
const WAKV = HEAD + COMMON + `layout(location=0)in vec2 c;uniform vec4 uB;out vec2 q;out vec3 w;void main(){q=vec2(c.x,c.y*.5+.5);vec2 f=vec2(sin(uB.z),-cos(uB.z)),r=vec2(-f.y,f.x);vec2 p=uB.xy-f*q.y*uB.w*9.+r*q.x*uB.w*1.7;w=vec3(p.x,.3,p.y);gl_Position=uVP*vec4(w,1);}`;
const WAKF = HEAD + COMMON + `in vec2 q;in vec3 w;out vec4 o;void main(){float y=clamp(q.y,0.,1.),x=abs(q.x),arm=y*.85+.05;float a=smoothstep(.09+y*.06,0.,abs(x-arm))*(1.-y)*.7+smoothstep(.13,0.,x)*pow(1.-y,1.5)*.9;a*=.6+.7*vnd(w.xz/7.).x;vec3 c=uAmb+uSunCol*.14;o=vec4(haze(c,w)*a,a);}`;

/* Street and runway lights: one point each, thinning out with distance. Classes 0 to 5 are roads, motorway to
   residential; 12 red on towers, 13 the wheel. From 20 on they are runway lights, listed in runways.js: their color
   depends on the side they are seen from, and the glide path lights show white or red for the height of the aircraft
   being followed, 2.5 to 3.5 degrees above the runway. */
const LAMPV = HEAD + COMMON + `layout(location=0)in vec4 a;uniform float uPxl;uniform vec3 uPilot;out vec3 c;
void strip(vec4 P,float d){float kind=floor(a.w),turn=fract(a.w)*6.2831853;vec2 f=vec2(sin(turn),-cos(turn));vec3 e=uCam-a.xyz;float s=dot(normalize(e.xz),f);bool front=s<0.;
 vec3 W=vec3(3.,2.75,2.3),R=vec3(4.2,.1,.05),G=vec3(.08,3.2,.9),q=W;float on=1.,z=1.,ahead=smoothstep(.0,-.25,s);
 if(kind==21.&&front)q=vec3(3.8,1.6,.12);else if(kind==22.)q=front?G:R;else if(kind==23.){q=W*.7;z=.7;}else if(kind==24.){q=front?R*.8:W*.7;z=.7;}
 else if(kind==25.){on=ahead;q=W*.7;z=.7;}else if(kind==26.){on=ahead;z=1.25;}
 else if(kind>29.&&kind<35.){on=ahead*step(fract(uClock*2.+(kind-34.)*.09),.08);q=vec3(7.,7.,8.);z=2.4;}
 else if(kind>39.){vec3 v=uPilot-a.xyz;if(dot(v.xz,f)>-50.)v=e;on=ahead;z=1.7;q=degrees(atan(v.y,length(v.xz)))>3.5-.3333*(kind-40.)?W*1.3:R*1.2;}
 on*=1.-smoothstep(25000.,80000.,d);float size=2600./d*z;if(kind>22.&&kind<26.)on*=1.-smoothstep(5000.,9000.,d);
 gl_PointSize=clamp(size,1.5,10.*z)*uPxl;c=q*on*min(1.,.25+size*.5)*exp(-pow(d/uHaze,1.35))*(kind>29.?.75+.25*uLights:.3+.7*uLights);gl_Position=on<.01?vec4(2,2,2,1):P;}
void main(){vec4 P=uVP*vec4(a.xyz,1);float d=max(P.w,1.);if(a.w>19.5){strip(P,d);return;}bool rw=a.w>9.5;float r=h21(a.xz),k=rw?1.:clamp((a.w>3.5?9000.:26000.)/d-.4*r-.25,0.,1.);
 float s=(rw?2600.:2100.)/d;gl_PointSize=clamp(s,1.6,rw?9.:12.)*uPxl;float dim=min(1.,.22+s*.5)*exp(-pow(d/uHaze,1.35));
 vec3 col=a.w>12.5?.5+.5*cos(uClock*.7+a.y*.12+vec3(0.,2.1,4.2)):a.w>5.5&&!rw?vec3(.12,.3,3.):rw?(a.w<10.5?vec3(3.,2.7,2.):a.w<11.5?vec3(.2,3.2,1.2):vec3(3.6,.2,.12)):r>.8?vec3(2.1,2.2,2.4):vec3(2.9,1.5,.55);
 c=col*k*dim*(rw?.35+.65*uLights:uLights*uLights);gl_Position=k*(rw?1.:uLights)<.01?vec4(2,2,2,1):P;}`;
const LAMPF = HEAD + `in vec3 c;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q);o=vec4(c*(exp(-r*4.)+.7*exp(-r*30.))*smoothstep(1.,.6,r),0);}`;

const DOWN = HEAD + `in vec2 v;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float first;
vec3 s(vec2 d){vec3 c=min(texture(t,v+d*px).rgb,vec3(40));if(first>.5){float l=max(c.r,max(c.g,c.b));c*=smoothstep(.85,2.6,l);}return c;}
void main(){o=vec4(s(vec2(0))*.25+(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125+(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,2))+s(vec2(0,-2)))*.0625,1);}`;
const UP = HEAD + `in vec2 v;out vec4 o;uniform sampler2D t;uniform vec2 px;
void main(){vec3 c=texture(t,v).rgb*4.;for(int i=-1;i<2;i+=2){c+=2.*(texture(t,v+vec2(i,0)*px).rgb+texture(t,v+vec2(0,i)*px).rgb);c+=texture(t,v+vec2(i,i)*px).rgb+texture(t,v+vec2(i,-i)*px).rgb;}o=vec4(c/16.,1);}`;
const POST = HEAD + `in vec2 v;out vec4 o;uniform sampler2D t,b,s;uniform vec3 uSp;uniform vec2 uRes;uniform float uExp,uClock,uPunch;uniform vec3 uSunCol;
float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 aces(vec3 x){x=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);
 return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*x,0.,1.);}
void main(){vec2 c=v-.5;float r2=dot(c,c);vec2 ca=c*r2*.004;
 vec3 k=vec3(texture(t,v+ca).r,texture(t,v).g,texture(t,v-ca).b);
 k+=texture(b,v).rgb*.035;
 vec3 st=vec3(0);for(int i=-7;i<8;i++){float f=float(i);st+=texture(s,v+vec2(f*.022,0)).rgb*exp(-f*f*.05);}k+=st*vec3(.75,.8,1.2)*.0016;
 if(uSp.z>0.){vec2 d=(uSp.xy-v)/26.;vec2 p=v+d*h(gl_FragCoord.xy);vec3 g=vec3(0);float a=1.;for(int i=0;i<24;i++){g+=texture(s,p).rgb*a;a*=.95;p+=d;}
  k+=g*.0016*uSp.z;
  float vis=min(texture(s,uSp.xy).g*.03,1.)*uSp.z,as=uRes.x/uRes.y;vec2 ax=.5-uSp.xy;
  for(int i=0;i<4;i++){float q=.55+float(i)*.42;vec2 e=(v-uSp.xy-ax*q*1.3)*vec2(as,1);float R=.022+.02*float(i%3);float x=length(e);k+=uSunCol*vis*.0028*smoothstep(R,R*.9,x)*(.4+x/R)*(i%2==0?vec3(1,.6,.7):vec3(.5,.9,1));}}
 k*=uExp*(1.-r2*.75);k=aces(k*1.25);k=pow(k,vec3(1./2.2));
 k=clamp(k,0.,1.);float l=dot(k,vec3(.2126,.7152,.0722));k=mix(vec3(l),k,1.+.2*uPunch);
 k+=mix(vec3(-.004,.004,.03),vec3(.022,.004,-.02),smoothstep(.1,.8,l))*uPunch;
 k=mix(k,k*k*(3.-2.*k),.22*uPunch);
 k+=(h(gl_FragCoord.xy+fract(uClock)*91.)-.5)*.022;o=vec4(k,1);}`;

/* ---- small maths ---- */
const F = a => new Float32Array(a);
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]; return o; };
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function pose(p, s = p.scale || 1) {
  const h = p.heading || 0, pt = p.pitch || 0, ro = p.roll || 0, sh = Math.sin(h), ch = Math.cos(h);
  const f = [sh*Math.cos(pt), Math.sin(pt), -ch*Math.cos(pt)], r0 = [ch, 0, sh], u0 = cross(r0, f), c = Math.cos(ro), n = Math.sin(ro);
  const r = r0.map((x, i) => x*c - u0[i]*n), u = u0.map((x, i) => x*c + r0[i]*n);
  return new Float32Array([...r.map(x=>x*s),0, ...u.map(x=>x*s),0, ...f.map(x=>-x*s),0, p.x,p.y,p.z,1]);
}
const at = (m, x, y, z) => [m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]];

/* ---- the boat; the aircraft are in aircraft.js ---- */
function boatMesh() {
  const { m, grid } = maker();
  grid([[-1,0,.05],[-.6,.13,.12],[0,.17,.12],[.9,.15,.1]].map(([z,w,h]) => [[-w*.6,-.05,z],[-w,h,z],[w,h,z],[w*.6,-.05,z]]), 5);
  grid([[-.25,.02,.12],[-.1,.1,.26],[.4,.1,.26],[.5,.09,.12]].map(([z,w,h]) => [[-w,.1,z],[-w*.85,h,z],[w*.85,h,z],[w,.1,z]]), 2);
  return m;
}

export function createFlightScene(canvas, opts = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.capture });
  if (!gl) throw new Error('This view needs WebGL 2.');
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This device cannot render HDR colour.');
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n'));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const P = { bake: prog(FULL, BAKE), sky: prog(FULL, SKYF), water: prog(WATERV, WATER), ter: prog(TERV, TERF), shp: prog(SHPV, BLDF), bld: prog(BLDV, BLDF), mesh: prog(MESHV, MESHF), rib: prog(RIBV, RIBF), lin: prog(LINV, LINF), spr: prog(SPRV, SPRF), wak: prog(WAKV, WAKF), down: prog(FULL, DOWN), up: prog(FULL, UP), post: prog(FULL, POST), lamp: prog(LAMPV, LAMPF) };
  const set = (pr, o) => { for (const k in o) { const l = pr.u[k]; if (l == null) continue; const v = o[k]; if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else if (v.length) gl['uniform' + v.length + 'fv'](l, v); else gl.uniform1f(l, v); } };
  const tex = (pr, n, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); if (pr.u[n] != null) gl.uniform1i(pr.u[n], unit); };
  const mkTex = (w, h, ifmt, fmt, type, data, mip, rep) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  const vao = (bufs, idx) => { const a = gl.createVertexArray(), out = []; gl.bindVertexArray(a); let loc = 0;
    for (const { data, sizes, div = 0 } of bufs) { const b = gl.createBuffer(); out.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const st = sizes.reduce((x, y) => x + y) * 4; let o = 0; for (const s of sizes) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, s, gl.FLOAT, false, st, o); gl.vertexAttribDivisor(loc, div); o += s * 4; loc++; } }
    if (idx) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); }
    gl.bindVertexArray(null); return { a, b: out, n: idx ? idx.length : 0 }; };
  const empty = gl.createVertexArray();

  const solid = (m) => vao([{ data: F(m.v.flat()), sizes: [3,3,1,3,4,3] }], new Uint32Array(m.i)), boat = solid(boatMesh()), hangar = new Map();
  const craft = (ty) => { const key = shapeOf(ty); let c = hangar.get(key); if (!c) { const { v, i, ...rest } = model(ty); hangar.set(key, c = { ...rest, ...solid({ v, i }) }); } return c; };   // made when first seen
  const cube = []; for (const [n, u, w] of [[[1,0,0],[0,1,0],[0,0,1]],[[-1,0,0],[0,1,0],[0,0,1]],[[0,1,0],[1,0,0],[0,0,1]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[1,0,0],[0,1,0]]]) for (const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) cube.push(...[0,1,2].map(i => (n[i]+u[i]*a+w[i]*b)/2 + (i===1 ? .5 : 0)), ...n);
  const bld = vao([{ data: F(cube), sizes: [3,3] }, { sizes: [4,4], div: 1 }])
  const corner = F([-1,-1,1,-1,-1,1,1,1]), lin = vao([{ data: F([0,-1,1,-1,0,1,1,1]), sizes: [2] }, { sizes: [3,3,4,4], div: 1 }]), spr = vao([{ data: corner, sizes: [2] }, { sizes: [4,4], div: 1 }]), wak = vao([{ data: corner, sizes: [2] }]);
  const tv = new Float32Array((RN+1)**2*2), ti = new Uint32Array(RN*RN*6);
  for (let y = 0, i = 0; y <= RN; y++) for (let x = 0; x <= RN; x++) { tv[i++] = x/RN; tv[i++] = y/RN; }
  for (let y = 0, i = 0; y < RN; y++) for (let x = 0; x < RN; x++) { const a = y*(RN+1)+x; ti.set([a,a+RN+1,a+1,a+1,a+RN+1,a+RN+2], i); i += 6; }
  const terV = vao([{ data: tv, sizes: [2] }], ti), lamp = vao([{ sizes: [4] }]), str = vao([{ data: F(cube), sizes: [3,3] }, { sizes: [4,4], div: 1 }]); let shapes = [], close = [], nLamp = 0, nStr = 0, chunks = [], place = null;
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), f32 = gl.getExtension('OES_texture_float_linear');
  const rib = vao([{ sizes: [3,2,3] }]); let nRib = 0, flight = { actual: [], predictions: [] };

  /* sky bake */
  const SW = opts.skySize || 2048, SH = SW / 4, skyT = mkTex(SW, SH, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, true, true), skyF = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, skyF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, skyT, 0);
  let look, sun, baked = null, dirty = true;
  const setLook = l => { look = typeof l === 'string' ? LOOKS[l] : l; const c = Math.cos(look.sunEl); sun = [Math.sin(look.sunAz)*c, Math.sin(look.sunEl), -Math.cos(look.sunAz)*c];
    if (!baked || baked.key !== look.key || dot(sun, baked.sun) < .99997) dirty = true; };      // the sky is drawn again when the sun has moved by about its own width
  setLook(opts.look || 'golden');
  const bake = () => { dirty = false; baked = { sun, key: look.key }; gl.bindFramebuffer(gl.FRAMEBUFFER, skyF); gl.viewport(0, 0, SW, SH); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(P.bake.p); gl.bindVertexArray(empty);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); set(P.bake, { ...look, uSun: sun }); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, skyT); gl.generateMipmap(gl.TEXTURE_2D); };

  /* render targets */
  let W = 0, H = 0, scale = opts.scale || 1, T = null;
  const samples = Math.min(4, Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [0])));
  const resize = () => {
    const d = Math.min(devicePixelRatio || 1, 2) * scale, w = Math.max(2, Math.round(canvas.clientWidth * d)), h = Math.max(2, Math.round(canvas.clientHeight * d));
    if (w === W && h === H) return; W = canvas.width = w; H = canvas.height = h;
    if (T) { T.rb.forEach(r => gl.deleteRenderbuffer(r)); T.fb.forEach(f => gl.deleteFramebuffer(f)); T.tx.forEach(t => gl.deleteTexture(t)); }
    T = { rb: [], fb: [], tx: [], mips: [] };
    const fbo = () => { const f = gl.createFramebuffer(); T.fb.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f); return f; };
    T.ms = fbo(); for (const [f, at] of [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { const r = gl.createRenderbuffer(); T.rb.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); }
    const tgt = (w, h) => { const t = mkTex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null), f = fbo(); T.tx.push(t); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
    T.hdr = tgt(W, H); for (let i = 1; i < 8 && (H >> i) > 6; i++) T.mips.push(tgt(Math.max(1, W >> i), Math.max(1, H >> i)));
  };

  let liv = null, cellSize = [1, 1], VP = null, drawn = 0;
  const photoOf = im => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t; };
  const project = (x, y, z) => { if (!VP) return { visible: false }; const m = VP, w = m[3]*x+m[7]*y+m[11]*z+m[15]; const a = (m[0]*x+m[4]*y+m[8]*z+m[12])/w, b = (m[1]*x+m[5]*y+m[9]*z+m[13])/w;
    return { x: (a*.5+.5)*canvas.clientWidth, y: (.5-b*.5)*canvas.clientHeight, depth: w, visible: w > 1 && Math.abs(a) < 1.02 && Math.abs(b) < 1.02 }; };
  const post = (pr, target, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h); gl.useProgram(pr.p); };
  const PINK = [1.9, .06, .95], AWAY = F([0,0,0,0,0,0,0]), FIXED = F([1,0,0,0,0,0,0]);

  function render(f) {
    resize(); if (dirty) bake();
    const cw = canvas.clientWidth, ch = canvas.clientHeight, fov = f.fov || .9, clock = f.clock ?? f.time;
    const plane = f.ownship || (flight.actual.length ? { ...sampleTrack(flight.actual, f.time), scale: flight.scale } : null), up = [0,1,0];
    if (plane && !f.ownship) { plane.ty = flight.ty; plane.crew = f.crew; if (f.crew) { plane.pitch += f.crew.nose - .035; if (f.crew.on) plane.roll = 0; } }
    const z = norm([0,1,2].map(i => f.eye[i] - f.target[i])), x = norm(cross(up, z)), y = cross(z, x), range = f.range || 0, clear = f.clear ?? 10, n = clear < 40 ? Math.min(8, clear * .8) : Math.max(8, Math.min(range * .02, clear * .2, (f.close ?? 1e9) * .3)), fr = Math.max(200000, range * 3), t = 1 / Math.tan(fov / 2);
    const V = F([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,f.eye),-dot(y,f.eye),-dot(z,f.eye),1]);
    const Pj = F([t*ch/cw,0,0,0, 0,t,0,0, 0,0,(fr+n)/(n-fr),-1, 0,0,2*fr*n/(n-fr),0]); VP = mul(Pj, V);
    const a = cw / ch / t, b = 1 / t, inv = F([x[0]*a,x[1]*a,x[2]*a,0, y[0]*b,y[1]*b,y[2]*b,0, 0,0,0,0, f.eye[0]-z[0],f.eye[1]-z[1],f.eye[2]-z[2],1]);
    const com = { uVP: VP, uCam: f.eye, uSun: sun, uSunCol: look.sun, uAmb: look.ambient, uHaze: Math.max(look.haze * (1.15 + Math.max(0, f.eye[1]) / 5000), range * 2.5), uLights: look.lights, uClock: clock, uTerBox: place ? place.midBox : [0,0,1,1], uFarBox: place ? place.farBox : [0,0,1,1], uNearBox: place ? place.nearBox : [0,0,1,1], uSharp: [0,1].map(i => close[i]?.photo ? 1 : 0), uStreet: [0,1].map(i => close[i]?.glow ? 1 : 0), uPix: 2/t/H, uRes: [W, H] };
    const bp = new Float32Array(16), bd = new Float32Array(12), glare = (.12 + .88 * look.lights) / look.exposure; let nb = 0;      // the followed aircraft's landing lights, then its neighbors'
    for (const o of [plane, ...(f.traffic || [])]) { if (nb > 3) break; const k = o?.crew; if (!k || !(k.land || k.taxi) || Math.hypot(o.x-f.eye[0], o.y-f.eye[1], o.z-f.eye[2]) > 9000) continue; const c = craft(o.ty), m = pose(o), tilt = k.on ? .05 : .1, dir = norm([0,1,2].map(i => -m[8+i] - m[4+i] * tilt));
      for (const [q, power] of k.land ? c.land.map(e => [e, 1.7 * glare]) : [[c.taxi || c.land[0], 0.8 * glare]]) if (nb < 4) { bp.set([...at(m, ...q), power], nb*4); bd.set(dir, nb*3); nb++; } }
    const use = (pr, extra) => { gl.useProgram(pr.p); set(pr, com); if (extra) set(pr, extra); if (pr.u['uBp[0]']) { gl.uniform4fv(pr.u['uBp[0]'], bp); gl.uniform3fv(pr.u['uBd[0]'], bd); } tex(pr, 'uSky', 0, skyT); if (place) { tex(pr, 'uTer', 1, place.mid); tex(pr, 'uTerFar', 2, place.far); place.photos.forEach((t, i) => tex(pr, ['uNear','uMid','uFar'][i], 3 + i, t)); tex(pr, 'uGlow', 6, place.glow);
      for (const i of [0, 1]) { const c = close[i]; tex(pr, 'uSharp' + i, 8 + i, c?.photo || place.photos[0]); tex(pr, 'uStreet' + i, 10 + i, c?.glow || place.glow); }
      if (pr.u['uClose[0]']) gl.uniform4fv(pr.u['uClose[0]'], F([0,1].flatMap(i => close[i]?.box || [0,0,1,1]))); } };
    const px = H / ch;

    gl.bindFramebuffer(gl.FRAMEBUFFER, T.ms); gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(empty); use(P.sky, { uInv: inv, uDisc: look.stars > .9 ? .8 : 1 }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    use(P.water, { uDeep: look.water, uShal: look.shallow }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    if (place) {
      use(P.ter, { uDay: look.ground || 1 }); const near = [...place.runways].sort((p, q) => Math.hypot((p[0]+p[2])/2-f.eye[0], (p[1]+p[3])/2-f.eye[2]) - Math.hypot((q[0]+q[2])/2-f.eye[0], (q[1]+q[3])/2-f.eye[2])).slice(0, 8);
      gl.uniform1f(P.ter.u.uRwN, near.length); if (near.length) gl.uniform4fv(P.ter.u['uRw[0]'], F(near.flat())); gl.bindVertexArray(terV.a); let hole = [1,1,0,0];
      for (let c = 20; c < (range > 30000 ? 6000 : 3000); c *= 2) { if (c * 200 < clear) continue;      // from high up, the finest ground can't be seen
        const ox = (Math.round(f.eye[0]/c/2) - RN/4)*c*2, oz = (Math.round(f.eye[2]/c/2) - RN/4)*c*2;
        set(P.ter, { uRing: [ox, oz, c], uHole: hole }); gl.drawElements(gl.TRIANGLES, terV.n, gl.UNSIGNED_INT, 0); hole = [ox+.5, oz+.5, ox+RN*c-.5, oz+RN*c-.5]; }
    }
    use(P.bld);
    if (nStr) { gl.bindVertexArray(str.a); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, nStr); }
    gl.bindVertexArray(bld.a); gl.bindBuffer(gl.ARRAY_BUFFER, bld.b[1]); drawn = 0;
    for (const c of chunks) { const vx = c.x-f.eye[0], vz = c.z-f.eye[2], d = Math.hypot(vx, f.eye[1], vz);     // near homes, far towers, in front of the camera
      if (d > c.reach * (opts.reach || 1) || (d > 3500 && -(vx*z[0]+vz*z[2]) + f.eye[1]*z[1] < d*.25)) continue;
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, c.at*32); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, c.at*32+16); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, c.n); drawn += c.n; }
    if (shapes.length) { use(P.shp); for (const o of shapes) if (Math.hypot(o.x-f.eye[0], o.z-f.eye[2]) < 45000) { gl.bindVertexArray(o.vao.a); gl.drawArrays(gl.TRIANGLES, 0, o.n); } }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    const boats = f.boats || [], traffic = f.traffic || [];
    if (boats.length) { use(P.wak); gl.bindVertexArray(wak.a); for (const o of boats) { set(P.wak, { uB: [o.x, o.z, o.heading, o.size] }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } }
    gl.disable(gl.BLEND); gl.depthMask(true); use(P.mesh); tex(P.mesh, 'uLiv', 12, liv || skyT);
    const logo = (look.lights ? 1 : .55) / look.exposure;   // as bright to the eye in every light, softer by day
    const paint = (p, lit) => set(P.mesh, p ? { uCell: [...p.cell, ...cellSize], uBody: p.body, uBelly: p.belly, uEng: p.engine, uRear: p.rear, uMark: [p.name, p.flip], uLogo: lit ? logo : 0 } : { uBody: [.86,.86,.86], uBelly: [.6,.6,.62], uEng: [.6,.62,.65], uRear: [0,0,0,0], uMark: [0,0], uLogo: 0 });
    paint(null);
    gl.bindVertexArray(boat.a); for (const o of boats) { set(P.mesh, { uM: pose({ ...o, y: 0 }, o.size / 2) }); gl.drawElements(gl.TRIANGLES, boat.n, gl.UNSIGNED_INT, 0); }
    const S = [], L = [];
    const light = (p, c, s) => S.push(...p, s * px, ...c, 0);
    const strobe = (m, c, k, id, v = 1) => { const on = ((clock * .9 + id * .37) % 1) < .07, [x, y, z] = c.tip; light(at(m,-x,y,z), [5*v,.15*v,.1*v], 7*k); light(at(m,x,y,z), [.1*v,4*v,.8*v], 7*k); if (on) { light(at(m,-x,y+.2,z+.5), [5*v,5*v,5.6*v], 13*k); light(at(m,x,y+.2,z+.5), [5*v,5*v,5.6*v], 13*k); } };
    const body = (o, m) => { const c = craft(o.ty); paint(o.paint, c.lamp); set(P.mesh, { uM: m }); gl.uniform1fv(P.mesh.u['uAct[0]'], o.crew ? F(o.crew.move) : c.fixed ? FIXED : AWAY); gl.bindVertexArray(c.a); gl.drawElements(gl.TRIANGLES, c.n, gl.UNSIGNED_INT, 0); return c; };
    // the lamps themselves: seen only from inside their beam, about 20 degrees either side of the nose, small and fading with distance
    const front = (o, m, c) => { const a = o.crew; if (!a) return; const e = [f.eye[0]-o.x, f.eye[1]-o.y, f.eye[2]-o.z], far = Math.hypot(...e), s = -(e[0]*m[8] + e[1]*m[9] + e[2]*m[10]) / far / Math.hypot(m[8], m[9], m[10]), b = Math.min(1, Math.max(0, (s - .94) / .055)), g = b * b * (3 - 2*b) / (1 + (far/2500) ** 2) / look.exposure; if (g < .03) return;
      const size = 2 + 5 * Math.min(1, 200 / far); if (a.land) for (const q of c.land) light(at(m, ...q), [2.4*g, 2.3*g, 2.1*g], size); if (a.taxi && c.taxi) light(at(m, ...c.taxi), [1.5*g, 1.45*g, 1.3*g], size * .7); };
    traffic.forEach((o, i) => { if (Math.hypot(o.x-f.eye[0], o.z-f.eye[2]) > Math.max(45000, range * 2.5)) return; const d = Math.hypot(o.x-f.eye[0], o.y-f.eye[1], o.z-f.eye[2]), s = Math.max(o.scale || 1, d * 2 / t / ch * (opts.trafficPx || 15) / 36), m = pose(o, s);
      const c = body(o, m), dim = .3 + .7 / (1 + (d/4000) ** 2); strobe(m, c, .55 * dim, i + 1, dim); front(o, m, c); S.push(o.x, o.y + s * 13 + 8, o.z, (2.6 + 1.9 / (1 + (d/6000) ** 2)) * px, 1.1, 1.25, 1.35, 3); });
    if (plane) { const own = plane.scale || 1, s = Math.max(own, Math.hypot(plane.x-f.eye[0], plane.y-f.eye[1], plane.z-f.eye[2]) * 2 / t / ch * 26 / 36);      // never smaller than 26 pixels
      const m = pose({ ...plane, y: plane.y + (s - own) * 4 }, s), c = body({ ...flight, crew: plane.crew }, m), [tx, ty, tz] = c.tip; strobe(m, c, 1, 0); front(plane, m, c); if (c.lamp) for (const q of [-1, 1]) light(at(m,q*c.lamp[0],c.lamp[1],c.lamp[2]), [1.5*logo,1.4*logo,1.2*logo], 4); light(at(m,...c.top), [2.5,2.2,2], 5);
      if (flight.actual.length && !f.ownship && s === own && c.kind !== 'C') for (const sx of [-tx, tx]) { let q = at(m, sx, ty, tz); for (let i = 1; i < 9; i++) { const r = at(pose(sampleTrack(flight.actual, f.time - i*.09), flight.scale || 1), sx, ty, tz); if (f.time - i*.09 < flight.actual[0].t) break; L.push(...q, ...r, 1,1,1,.3, 1.2*px, 0, 1-(i-1)/8, 1-i/8); q = r; } } }

    gl.enable(gl.BLEND); gl.depthMask(false);
    if (nRib) { use(P.rib, { uT: f.time, uRib: [1.05, 1.1, 1.2], uBright: look.ribbon || 1 / look.exposure }); gl.bindVertexArray(rib.a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, nRib); }
    const act = flight.actual, fx = 1 / look.exposure;
    for (let i = 1; i < act.length; i++) { const p = act[i-1], q = act[i]; if (q.t <= f.time) continue; const d = Math.hypot(p.x-f.eye[0], p.y-f.eye[1], p.z-f.eye[2]), k = Math.min(1, Math.max(0, (d-1500)/2500)); if (k) L.push(p.x,p.y,p.z, q.x,q.y,q.z, 1.3*fx,1.35*fx,1.45*fx,.9*k, 1.7*px, 0, 1, 1); }
    for (const o of flight.predictions) { const r = o.near, c = (o.color || PINK).map(v => v * fx);
      if (r) { L.push(r.x,r.y,r.z, o.x,o.y,o.z, .02,0,.03,.55, 3.4*px, 0, 1, 1, r.x,r.y,r.z, o.x,o.y,o.z, ...c,1, 2*px, 0, 1, 1); S.push(r.x,r.y,r.z, 7*px, 1.5*fx,1.5*fx,1.5*fx, 2); }
      L.push(o.x,o.y,o.z, o.x,o.ground || 0,o.z, ...c,.7, 1.1*px, 1/px, .9, .15);
      S.push(o.x,o.y,o.z, (o.color ? 25 : 34)*px, ...c, 1); }
    for (const o of f.cables || []) L.push(...o.a, ...o.b, ...o.c.map((v, i) => v * (look.ambient[i] + look.sun[i]*.3)), 1, 1.1*px, 0, 1, 1);
    if (nLamp) { use(P.lamp, { uPxl: px, uPilot: plane ? [plane.x, plane.y, plane.z] : f.eye }); gl.bindVertexArray(lamp.a); gl.drawArrays(gl.POINTS, 0, nLamp); }
    for (const o of f.lights || []) light([o.x,o.y,o.z], o.c.map(v => v * (.04 + .96*look.lights)), o.s || 5);
    use(P.lin); gl.bindVertexArray(lin.a); gl.bindBuffer(gl.ARRAY_BUFFER, lin.b[1]); gl.bufferData(gl.ARRAY_BUFFER, F(L), gl.DYNAMIC_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.length / 14);
    use(P.spr); gl.bindVertexArray(spr.a); gl.bindBuffer(gl.ARRAY_BUFFER, spr.b[1]); gl.bufferData(gl.ARRAY_BUFFER, F(S), gl.DYNAMIC_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, S.length / 8);

    /* resolve, bloom, sun shafts, tone map, grade */
    gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.hdr.f); gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST); gl.bindVertexArray(empty);
    let src = T.hdr; T.mips.forEach((m, i) => { post(P.down, m.f, m.w, m.h); tex(P.down, 't', 0, src.t); set(P.down, { px: [1/src.w, 1/src.h], first: i ? 0 : 1 }); gl.drawArrays(gl.TRIANGLES, 0, 3); src = m; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = T.mips.length - 1; i > 0; i--) { const m = T.mips[i-1]; post(P.up, m.f, m.w, m.h); tex(P.up, 't', 0, T.mips[i].t); set(P.up, { px: [1/T.mips[i].w, 1/T.mips[i].h] }); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.BLEND);
    const sp = project(f.eye[0]+sun[0]*1e5, f.eye[1]+sun[1]*1e5, f.eye[2]+sun[2]*1e5), sx = sp.x/cw, sy = 1-sp.y/ch, edge = sp.depth > 0 ? Math.max(0, 1 - Math.max(0, Math.abs(sx-.5)-.5, Math.abs(sy-.5)-.5)*4) : 0;
    post(P.post, null, W, H); tex(P.post, 't', 0, T.hdr.t); tex(P.post, 'b', 1, T.mips[0].t); tex(P.post, 's', 2, T.mips[Math.min(2, T.mips.length-1)].t);
    set(P.post, { uSp: [sx, sy, edge], uRes: [W, H], uExp: look.exposure, uClock: clock, uPunch: opts.punch ?? 1, uSunCol: look.sun }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    return plane;
  }
  return {
    gl, render, project, setLook, get look() { return look; },
    get scale() { return scale; }, set scale(s) { scale = Math.max(.4, Math.min(1, s)); },
    get drawn() { return drawn; },
    /* A real place. mid and far: { n, box: [x0, z0, size], height: Float32Array, lake: Uint8Array }; near: [x0, z0, size];
       photos: three images (near, mid, far); runways: [[x0, z0, x1, z1]]; glow: { n, data: Uint8Array } over the mid square. */
    setPlace(p) {
      for (const c of close) for (const t of [c?.photo, c?.glow]) if (t) gl.deleteTexture(t);
      close = [];
      if (place) for (const t of [place.mid, place.far, place.glow, ...place.photos]) gl.deleteTexture(t);
      const box = ([x, z, size]) => [x, z, size, size];
      const ground = g => { const d = new Float32Array(g.n*g.n*2); for (let i = 0; i < g.n*g.n; i++) { d[i*2] = g.height[i]; d[i*2+1] = g.lake[i]; } return mkTex(g.n, g.n, f32 ? gl.RG32F : gl.RG16F, gl.RG, gl.FLOAT, d); };
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      place = { runways: p.runways, mid: ground(p.mid), far: ground(p.far), midBox: box(p.mid.box), farBox: box(p.far.box), nearBox: box(p.near), photos: p.photos.map(photoOf), glow: mkTex(p.glow.n, p.glow.n, gl.R8, gl.RED, gl.UNSIGNED_BYTE, p.glow.data, true) };
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    },
    setLiveries({ canvas: c, columns, rows }) { liv = photoOf(c); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5); cellSize = [1/columns, 1/rows]; },
    setClose(i, { box, photo, glow }) {
      const c = close[i] ||= {}; if (box) c.box = [box[0], box[1], box[2], box[2]];
      if (photo) c.photo = photoOf(photo);
      if (glow) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); c.glow = mkTex(glow.n, glow.n, gl.R8, gl.RED, gl.UNSIGNED_BYTE, glow.data, true); gl.bindTexture(gl.TEXTURE_2D, c.glow); gl.generateMipmap(gl.TEXTURE_2D); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
    },
    setShapes(list) {
      for (const o of shapes) { gl.deleteBuffer(o.vao.b[0]); gl.deleteVertexArray(o.vao.a); }
      shapes = list.map(d => ({ vao: vao([{ data: d, sizes: [3,3,2,3] }]), n: d.length / 11, x: d[0], z: d[2] }));
    },
    /* Sorted into 2 km squares, homes apart from larger buildings, so that only what can be seen is drawn. */
    setBuildings(d) {
      const cells = new Map(), out = new Float32Array(d.length); chunks = [];
      for (let i = 0; i < d.length; i += 8) { const big = d[i+5] > 16 || d[i+4]*d[i+6] > 2500, k = `${Math.floor(d[i]/2000)},${Math.floor(d[i+2]/2000)},${big ? d[i+5] > 45 ? 2 : 1 : 0}`; let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(i); }
      let n = 0; for (const [k, list] of cells) { const [x, z, big] = k.split(',').map(Number); chunks.push({ x: (x+.5)*2000, z: (z+.5)*2000, at: n, n: list.length, reach: [8000, 20000, 60000][big] }); for (const i of list) out.set(d.subarray(i, i+8), 8*n++); }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, bld.b[1]); gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW);
    },
    setStructures(list) { const d = []; for (const b of list) d.push(b.x, b.y, b.z, b.rot || 0, b.w, b.h, b.d, b.kind); nStr = list.length; gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, str.b[1]); gl.bufferData(gl.ARRAY_BUFFER, F(d), gl.STATIC_DRAW); },
    setLamps(d) { nLamp = d.length / 4; gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, lamp.b[0]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); },
    setFlight(fl) { flight = { predictions: [], ...fl }; const d = [], p = flight.actual; let s = 0; for (let i = 0; i < p.length; i++) { const a = p[Math.max(0,i-1)], b = p[Math.min(p.length-1,i+1)], l = Math.hypot(b.x-a.x, b.z-a.z) || 1; if (i) s += Math.hypot(p[i].x-a.x, p[i].z-a.z); for (const e of [-1,1]) d.push(p[i].x,p[i].y,p[i].z, -(b.z-a.z)/l,(b.x-a.x)/l, e,s,p[i].t); } nRib = p.length*2; gl.bindBuffer(gl.ARRAY_BUFFER, rib.b[0]); gl.bufferData(gl.ARRAY_BUFFER, F(d), gl.STATIC_DRAW); },
  };
}
