// Full-resolution sky, terrain and water for both flight cameras.
//
// The CPU rasterizer still runs first: its depth sheet drives every occlusion
// test. This pass reads that sheet as a starting estimate, then refines each
// screen pixel against the same elevation samples, so scenery drawn on top
// stays registered. Without WebGL 2 the CPU picture is used unchanged.
const flightAtmosphere=(()=>{
  // Sea-level scattering per metre. Aerosol is set for the 10 SM reports.
  const rayleigh=[5.8e-6,13.5e-6,33.1e-6],mie=4.5e-6;
  const airMass=up=>1/(Math.max(up,0)+.025*Math.exp(-11*Math.max(up,0)));
  function light(sun){
    const day=clamp((sun.up+.12)/.17,0,1),mass=airMass(sun.up);
    const strength=20*day*day*(3-2*day);
    const ozone=[.016,.047,.002],through=share=>rayleigh.map((b,i)=>Math.exp(-(b*8400+mie*1500+ozone[i])*mass*share)*strength);
    // Skylight scatters high up, where less air has reddened the sun.
    const beam=through(1),glow=through(.42);
    // The eye adapts: a low winter sun is still a bright scene.
    return {beam,glow,exposure:.50+.62*Math.pow(1-clamp(sun.up/.6,0,1),2)};
  }
  const aces=x=>clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0,1);
  // Horizon color in a direction, matching sky() in the shader.
  function haze(sun,heading,altitude,night){
    if(night)return [30,37,50];
    const {glow:beam,exposure}=light(sun),kr=Math.exp(-Math.max(0,altitude)/8400),km=Math.exp(-Math.max(0,altitude)/1500);
    const mu=Math.sin(heading*radians)*sun.east+Math.cos(heading*radians)*sun.north;
    const pr=.0597*(1+mu*mu),g=.76,pm=.1194*(1-g*g)*(1+mu*mu)/((2+g*g)*Math.pow(1+g*g-2*g*mu,1.5));
    return rayleigh.map((b,i)=>{
      const tr=b*8400*kr,tm=mie*1500*km,tau=tr+tm;
      const value=beam[i]*(pr*tr+pm*tm)/tau*(1-Math.exp(-tau*airMass(.012)))+beam[1]*.010*[.62,.92,1.45][i];
      return Math.round(255*Math.pow(aces(value*exposure),1/2.2));
    });
  }
  return {light,haze,rayleigh,mie};
})();

const flightSceneryGpu=(()=>{
  const vertex=`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
  const fragment=`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D uDepth,uRegion,uFine,uMask,uCoast,uAerial,uApron;
uniform vec4 uAerialMap,uApronMap;uniform float uBare;
uniform vec2 uResolution,uOrigin,uToGrid,uWind;
uniform vec4 uDetail,uCoastMap;
uniform mat3 uView;
uniform float uFocal,uEye,uGridMetres,uTime,uExposure,uCity,uCirrus,uCirrusHeight;
uniform vec3 uSun,uBeam,uGlow;
uniform bool uFogPass;uniform sampler2D uCloud;uniform vec4 uCloudMap,uBank;uniform vec3 uBankDrift;uniform float uDeckTop;
uniform bool uNight,uRegional,uHeights,uRoads,uHasCoast;
out vec4 color;
const vec3 RAYLEIGH=vec3(5.8e-6,13.5e-6,33.1e-6);
const float MIE=4.5e-6;

float hash(vec2 p){uvec2 q=uvec2(ivec2(floor(p)));q=q*uvec2(1597334673u,3812015801u);
  uint n=(q.x^q.y)*1597334673u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n)*(1./4294967295.);}
float noise(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+17.3;a*=.5;}return s;}
// Detail fades to its mean once a pixel spans it, which keeps distance quiet.
float seen(float size,float footprint){return 1.-smoothstep(.35,1.1,footprint/size);}

float airMass(float up){up=max(up,0.);return 1./(up+.025*exp(-11.*up));}
vec3 sky(vec3 d){
  if(uNight){
    float h=exp(-max(d.z,0.)*5.);
    return mix(vec3(.0022,.0042,.0105),vec3(.021,.026,.038),h);
  }
  float kr=exp(-max(uEye,0.)/8400.),km=exp(-max(uEye,0.)/1500.),mu=dot(d,uSun);
  vec3 tr=RAYLEIGH*8400.*kr;float tm=MIE*1500.*km;vec3 tau=tr+tm;
  float g=.76,pr=.0597*(1.+mu*mu);
  float pm=.1194*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  return uGlow*(pr*tr+pm*tm)/tau*(1.-exp(-tau*airMass(max(d.z,.012))))+uGlow.g*.010*vec3(.62,.92,1.45);
}
vec3 ambientLight(){return uNight?vec3(.010,.014,.024):sky(vec3(-uSun.xy*.3,.9))*2.2+uBeam*.012;}

// Reported high cloud only. The deck height and amount come from the METAR.
vec3 cirrus(vec3 d,vec3 c){
  if(uCirrus<=0.||d.z<.015||uEye>uCirrusHeight-100.||uNight)return c;
  float t=(uCirrusHeight-uEye)/d.z;
  vec2 p=(uOrigin*vec2(1,-1)*uGridMetres+d.xy*t)/5200.+uTime*vec2(.0016,.0007);
  p=mat2(.82,.57,-.57,.82)*p;
  vec2 warp=vec2(fbm(p*.35),fbm(p*.35+8.7));
  float strands=fbm(vec2(p.x*.42,p.y*2.1)+warp*3.4),fine=fbm(vec2(p.x*1.6,p.y*7.)+warp*6.);
  float a=smoothstep(.66-.36*uCirrus,.98-.26*uCirrus,strands+.22*fine)*(.35+.65*uCirrus);
  a*=exp(-t/70000.)*smoothstep(.015,.10,d.z);
  float forward=pow(max(dot(d,uSun),0.),6.);
  return mix(c,uBeam*(.062+.09*forward)+c*.55,a*.85);
}
vec3 fullSky(vec3 d){
  vec3 c=sky(d);
  if(uNight){
    vec2 s=vec2(atan(d.x,d.y)*170.,asin(clamp(d.z,-1.,1.))*170.),cell=floor(s);
    float h=hash(cell+900.);
    if(h>.965&&d.z>0.){vec2 q=s-cell-vec2(hash(cell+31.),hash(cell+77.))*.7-.15;
      c+=vec3(.75,.85,1.)*pow((h-.965)/.035,3.)*.55*exp(-dot(q,q)*160.)*smoothstep(.02,.3,d.z);}
    return c;
  }
  float mu=dot(d,uSun);
  c=cirrus(d,c);
  c+=uBeam*(smoothstep(.999965,.99999,mu)*5.+.045*exp((mu-1.)*900.)+.005*exp((mu-1.)*70.));
  return c;
}

float groundHeight(vec2 g){
  if(!uHeights)return 0.;
  if(uRegional){
    vec2 f=uDetail.xy+g*uDetail.zw,s=vec2(textureSize(uFine,0));
    if(f.x>=0.&&f.y>=0.&&f.x<s.x-1.&&f.y<s.y-1.)return textureLod(uFine,(f+.5)/s,0.).r;
  }
  vec2 s=vec2(textureSize(uRegion,0));
  return textureLod(uRegion,(clamp(g,vec2(0),s-1.)+.5)/s,0.).r;
}
vec2 gridAt(vec2 metres){return uOrigin+metres*uToGrid;}

float waterWaves(vec2 p,float footprint,out vec2 slope){
  slope=vec2(0);float roughness=.0,amp=.020+.0032*length(uWind);
  vec2 dir=normalize(uWind+vec2(.31,-.62));
  float size=46.;
  for(int i=0;i<5;i++){
    float a=float(i)*1.37;vec2 along=mat2(cos(a),sin(a),-sin(a),cos(a))*dir;
    vec2 q=p/size+along*uTime*(.55/sqrt(size));
    float k=seen(size,footprint*1.6),e=.22;
    float n=noise(q);
    vec2 g=vec2(noise(q+vec2(e,0))-n,noise(q+vec2(0,e))-n)/e;
    slope+=g*amp*k;roughness+=amp*amp*(1.-k)*.35;
    size*=.46;amp*=1.06;
  }
  return roughness;
}

vec3 shadeWater(vec3 d,vec2 metres,vec2 world,float dist,float footprint,float near){
  vec2 slope;float rough=waterWaves(world,footprint,slope);
  vec3 n=normalize(vec3(-slope,1.)),v=-d;
  float nv=max(dot(n,v),.02),f=.02+.98*pow(1.-nv,5.)/(1.+18.*sqrt(rough+.0006));
  vec3 r=reflect(d,n);r.z=abs(r.z)+.02;
  // The Bay carries silt; the Pacific beyond the Gate is deeper and bluer.
  float turbid=clamp(near*1.25+.22+.3*(fbm(world/2600.)-.5),0.,1.);
  vec3 deep=mix(vec3(.0045,.021,.034),vec3(.030,.056,.050),turbid);
  vec3 up=ambientLight();
  if(uNight)return deep*.012+sky(normalize(r))*f*.9;
  float sunUp=max(uSun.z,0.);
  vec3 c=deep*(uBeam*sunUp*.30+up*1.1)+sky(normalize(r))*f;
  // Unresolved facets widen the glint instead of flickering inside a pixel.
  vec3 h=normalize(v+uSun);
  float a2=.0011+rough*2.4,nh=max(dot(n,h),.001),t2=(1.-nh*nh)/(nh*nh);
  float spread=exp(-t2/a2)/(3.1416*a2*nh*nh*nh*nh);
  float fh=.02+.98*pow(1.-max(dot(h,v),0.),5.);
  c+=uBeam*min(spread*fh/(4.*max(nv,.12)),2.6)*.42*smoothstep(-.01,.06,uSun.z);
  // Long wind lanes, visible from altitude.
  c*=.93+.14*fbm(world/vec2(1900.,620.)+3.);
  return c;
}

// Aerial survey of the field, graded dark for the map. Recover its tones and
// tint them for the season; the source is nearly monochrome.
vec4 aerial(vec2 g,float footprint){
  vec2 a=uAerialMap.xy+g*uAerialMap.zw,b=uApronMap.xy+g*uApronMap.zw;
  vec2 ia=min(a,1.-a),ib=min(b,1.-b);
  float keep=smoothstep(0.,.05,min(ia.x,ia.y));
  if(uAerialMap.z==0.||keep<=0.)return vec4(0);
  vec3 c=textureLod(uAerial,a,max(0.,log2(footprint/3.7)-.4)).rgb;
  float close=uApronMap.z==0.?0.:smoothstep(0.,.03,min(ib.x,ib.y));
  if(close>0.)c=mix(c,textureLod(uApron,b,max(0.,log2(footprint/1.8)-.4)).rgb,close);
  float t=clamp((dot(c,vec3(.3,.6,.1))-.145)/.31,0.,1.3);
  vec3 tone=mix(vec3(.030,.030,.020),vec3(.118,.108,.062),smoothstep(0.,.44,t));
  tone=mix(tone,vec3(.235,.232,.220),smoothstep(.50,.88,t));
  tone=mix(tone,vec3(.46,.46,.45),smoothstep(.95,1.3,t));
  return vec4(tone,keep);
}

vec3 shadeLand(vec3 pos,vec2 g,vec2 world,float dist,float footprint,vec4 mask,float shore){
  float urban=uRegional?smoothstep(.10,.62,mask.a):.12;
  float e=max(uRegional?mix(26.,64.,urban):220.,footprint*1.2);
  float h=pos.z;
  vec2 slope=vec2(0);
  if(uHeights){
    slope=vec2(groundHeight(gridAt(pos.xy+vec2(e,0)))-groundHeight(gridAt(pos.xy-vec2(e,0))),
      groundHeight(gridAt(pos.xy+vec2(0,e)))-groundHeight(gridAt(pos.xy-vec2(0,e))))/(2.*e);
  }
  // City elevation samples pick up streets and roofs; calm them.
  slope*=1.-.45*urban;
  float steep=length(slope);
  urban*=1.-smoothstep(.25,.6,steep);
  float broad=fbm(world/1700.),patchy=fbm(world/310.+5.),canopy=mix(.5,noise(world/9.),seen(9.,footprint));
  float speck=mix(.5,noise(world/2.6),seen(2.6,footprint));
  // North-facing and wetter coastal slopes hold trees. Winter grass elsewhere.
  float shadeSide=clamp(slope.y*2.6,-.5,.8);
  float wood=smoothstep(.44,.60,patchy*.62+broad*.42+shadeSide*.22+min(steep,.5)*.24-.02-.16*urban);
  vec3 grass=mix(vec3(.150,.138,.062),vec3(.088,.112,.040),smoothstep(.32,.66,broad));
  grass=mix(grass,mix(vec3(.128,.113,.066),vec3(.098,.094,.050),smoothstep(.32,.66,broad)),uBare);
  vec3 trees=mix(vec3(.018,.034,.015),vec3(.042,.062,.024),canopy);
  trees=mix(trees,mix(vec3(.034,.030,.021),vec3(.080,.069,.048),canopy),uBare);
  vec3 albedo=mix(grass*(.84+.32*speck),trees,wood);
  albedo=mix(albedo,vec3(.125,.108,.085),smoothstep(.55,.95,steep)*.55);
  if(urban>.01){
    // Roof, street and garden scale variation. Real streets and mapped
    // buildings are drawn over this where the survey covers them.
    vec2 q=mat2(.891,.454,-.454,.891)*world;
    vec2 lot=q/vec2(17.,12.),block=q/vec2(96.,62.);
    float lh=hash(floor(lot)),bh=hash(floor(block)+41.),lotSeen=seen(12.,footprint),blockSeen=seen(62.,footprint);
    vec3 roof=mix(vec3(.105,.103,.100),vec3(.30,.298,.288),lh*lh);
    roof=mix(roof,vec3(.155,.105,.082),step(.86,hash(floor(lot)+7.))*.7);
    vec2 lf=fract(lot),bf=fract(block);
    float yard=1.-smoothstep(.02,.12,min(min(lf.x,1.-lf.x),min(lf.y,1.-lf.y)));
    float street=1.-smoothstep(.0,.075,min(min(bf.x,1.-bf.x)*1.5,min(bf.y,1.-bf.y)));
    float garden=smoothstep(.50,.66,fbm(world/58.+9.));
    vec3 near=mix(roof,vec3(.055,.070,.035),yard*.62);
    vec3 meanTone=mix(vec3(.122,.121,.112),vec3(.166,.163,.155),bh*blockSeen+.5*(1.-blockSeen));
    vec3 city=mix(meanTone,near,lotSeen);
    city=mix(city,vec3(.105,.107,.108),street*blockSeen*.75);
    city=mix(city,trees*1.4,garden*.62);
    albedo=mix(albedo,city,urban*.92);
  }
  vec4 photo=aerial(g,footprint);
  if(photo.a>0.){
    float grain=.5*(speck-.5)+.35*(mix(.5,noise(world/.9),seen(.9,footprint))-.5);
    albedo=mix(albedo,photo.rgb*(1.+.55*grain),photo.a);wood*=1.-photo.a;
  }
  if(uRoads)albedo=mix(albedo,vec3(.21,.205,.195),mask.g*.55*smoothstep(3000.,9000.,dist));
  float beach=smoothstep(.62,.53,shore)*(1.-smoothstep(3.,9.,h))*(1.-urban*.7)*smoothstep(.35,.62,broad+.12);
  albedo=mix(albedo,vec3(.27,.245,.195),beach*.7);
  vec2 rough=vec2(0);
  float bump=seen(9.,footprint)*wood*(1.-.8*urban);
  if(bump>.01){float n0=noise(world/9.);rough=vec2(noise(world/9.+vec2(.4,0))-n0,noise(world/9.+vec2(0,.4))-n0)*.7*bump;}
  vec3 n=normalize(vec3(-slope-rough,1.));
  if(uNight){
    vec3 c=albedo*vec3(.012,.017,.028)*(.5+.5*n.z);
    float glow=uRegional?mask.a*uCity*(1.-photo.a):0.;
    // Resolve individual lamps close in and the measured radiance far out.
    for(int i=0;i<2;i++){
      float cell=i==0?46.:118.;vec2 q=world/cell+float(i)*13.7,id=floor(q);
      float r=hash(id),keep=seen(cell*1.7,footprint);
      vec2 o=vec2(hash(id+3.1),hash(id+9.7))*.7+.15;
      float px=footprint/cell,w=max(2.2/(cell*cell),px*px*.55);
      float lamp=exp(-dot(q-id-o,q-id-o)/w)*min(1.,.0032/w+.18);
      vec3 tint=mix(vec3(1.,.55,.20),vec3(.93,.95,1.),step(.62,hash(id+5.5)));
      c+=tint*lamp*step(1.-glow*(i==0?1.35:1.),r)*keep*(i==0?1.15:2.1);
    }
    c+=vec3(1.,.63,.30)*glow*glow*mix(.02,.17,1.-seen(200.,footprint));
    if(uRoads)c+=vec3(1.,.68,.36)*mask.g*(.05+.09*uCity)*smoothstep(2500.,11000.,dist);
    return c;
  }
  float direct=max(dot(n,uSun),0.);
  if(uHeights&&dist<26000.&&direct>0.){
    float t=max(35.,dist*.004),lit=1.;
    for(int i=0;i<9;i++){
      vec3 s=pos+uSun*t;float over=s.z-groundHeight(gridAt(s.xy));
      lit=min(lit,clamp(over*9./t+.55,0.,1.));t*=1.62;
    }
    direct*=mix(1.,lit,1.-.8*urban);
  }
  vec3 bounce=ambientLight()*(.62+.38*n.z)*mix(1.,.72,wood*seen(20.,footprint));
  return albedo*(uBeam*direct*.52+bounce*1.08);
}

// Low cloud and fog from the archive: a satellite deck with measured tops and
// the bank reported at the field. Returns premultiplied light and opacity.
float bankWaves(vec2 p){return .50*sin(p.x*.0016+p.y*.00065)+.32*sin(p.y*.0022-p.x*.0007)+.18*cos(p.x*.0037+p.y*.0012);}
// Density at a point, and how far below the local fog surface it lies.
float fogAt(vec3 p,bool fine,out float depth){
  float z=p.z+uEye;vec2 g=gridAt(p.xy),w=g*vec2(1,-1)*uGridMetres,detail=w-uBankDrift.xy;
  vec2 q=detail/520.;
  float lumps=noise(q)*.55+(fine?noise(q*2.+17.3)*.28+noise(q*4.1+34.)*.17:.22);
  float curl=fine?noise(detail/95.+z*.02)-.5:0.;
  // Reported airport bank.
  vec2 e=p.xy-uBank.xy;
  float edge=1.-pow(e.x/7800.,2.)-pow(e.y/6800.,2.)+.12*bankWaves(e-uBankDrift.xy)+(lumps-.5)*.35;
  float env=smoothstep(0.,.68,edge),top=(uBank.z+60.*(lumps-.5)+16.*curl)*sqrt(env);
  float density=uBank.w*env*smoothstep(top,top-26.,z);depth=top-z;
  // Satellite deck.
  vec2 k=uCloudMap.xy+g*uCloudMap.zw;
  if(k.x>0.&&k.y>0.&&k.x<1.&&k.y<1.){
    vec2 c=textureLod(uCloud,k,0.).rg;
    float mass=smoothstep(.18,.62,c.g+(lumps-.5)*.4),high=(c.r*1000.+130.*(lumps-.5)+26.*curl)*smoothstep(0.,.25,mass);
    float layer=.011*mass*smoothstep(high,high-45.,z)*smoothstep(high-330.,high-250.,z);
    if(mass>.01&&high-z>depth)depth=high-z;
    density=max(density,layer);
  }
  return density;
}
vec4 deck(vec3 ray,float len,float end){
  if(uDeckTop<=0.)return vec4(0);
  vec3 d=ray/len;float a=0.,b=min(end,90000.),depth;
  if(uEye>uDeckTop){if(d.z>=-1e-5)return vec4(0);a=(uEye-uDeckTop)/-d.z;}
  else if(d.z>1e-5)b=min(b,(uDeckTop-uEye)/d.z);
  if(b<=a)return vec4(0);
  // Walk to the fog surface first, so integration starts there with short
  // steps. Fixed steps through a thin layer at a grazing angle alias badly.
  fogAt(d*max(a,1.),false,depth);
  if(depth<0.){
    float t=max(a,20.),last=t,growth=pow(max(b/t,1.001),1./56.);bool met=false;
    for(int i=0;i<57;i++){
      fogAt(d*t,false,depth);
      if(depth>=0.){float lo=last,hi=t;for(int n=0;n<6;n++){float m=.5*(lo+hi);fogAt(d*m,false,depth);if(depth>=0.)hi=m;else lo=m;}a=max(a,lo-60.);met=true;break;}
      last=t;t*=growth;
    }
    if(!met)return vec4(0);
  }
  float first=9.,ratio=pow((b-a)*.25/first+1.,1./30.);ratio=min(ratio,1.24);
  float jitter=.35+.3*hash(gl_FragCoord.xy),clear=1.,before=0.;vec3 light=vec3(0);
  vec3 sunlit=uBeam*.070+uGlow*.062,shade=ambientLight()*.50;
  if(uNight)sunlit=vec3(.018,.022,.031);
  sunlit*=1.+.9*pow(max(dot(d,uSun),0.),8.);
  for(int i=0;i<30&&clear>.008;i++){
    float after=first*(pow(ratio,float(i)+1.)-1.)/(ratio-1.),t=a+mix(before,after,jitter);
    float ds=min(after,b-a)-before;if(ds<=0.)break;before=after;
    float density=fogAt(d*t,true,depth);
    if(density<1e-6)continue;
    float cut=exp(-density*ds),glow=exp(-max(depth,0.)*.014);
    light+=clear*(1.-cut)*(sunlit*(.18+.82*glow)+shade);clear*=cut;
  }
  // Distance softens the deck into the horizon like everything else.
  vec3 air=exp(-(RAYLEIGH+MIE)*a);float o=1.-clear;
  return vec4(light*air+sky(normalize(vec3(d.xy,.012)))*(1.-air)*o,o);
}

vec3 tone(vec3 c){c*=uExposure;return pow(clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.,1.),vec3(1./2.2));}

void main(){
  vec2 p=(gl_FragCoord.xy-.5*uResolution)/uFocal;
  vec3 ray=uView*vec3(p,1.);float len=length(ray);vec3 d=ray/len;
  ivec2 size=textureSize(uDepth,0);
  vec2 uv=vec2(gl_FragCoord.x,uResolution.y-gl_FragCoord.y)/uResolution;
  ivec2 at=ivec2(uv*vec2(size));
  float near=1e9,far=0.,middle=texelFetch(uDepth,clamp(at,ivec2(0),size-1),0).r;int open=0;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    float z=texelFetch(uDepth,clamp(at+ivec2(x,y),ivec2(0),size-1),0).r;
    if(z>1e8)open++;else{near=min(near,z);far=max(far,z);}
  }
  float sea=ray.z<-1e-6?max(uEye,.3)/-ray.z:1e9,z=1e9;
  if(near<1e8){
    float a=near*.93,b=min(far*(open>0?1.35:1.07),sea),prev=a;
    float ratio=pow(max(b/a,1.0001),1./30.);
    for(int i=0;i<31;i++){
      vec3 q=ray*a;
      if(q.z+uEye<groundHeight(gridAt(q.xy))){
        float lo=prev,hi=a;
        for(int j=0;j<7;j++){float m=.5*(lo+hi);vec3 s=ray*m;
          if(s.z+uEye<groundHeight(gridAt(s.xy)))hi=m;else lo=m;}
        z=hi;break;
      }
      prev=a;a*=ratio;
    }
    if(z>1e8&&sea<1e8&&sea<=b*1.02)z=sea;
    if(z>1e8&&open==0)z=middle;
  }else if(sea<900000.)z=sea;
  if(uFogPass){vec4 f=deck(ray,len,z>1e8?1e9:z*len);f.a*=smoothstep(0.,.02,f.a);color=vec4(tone(f.rgb/max(f.a,1e-3))*f.a,f.a);return;}
  vec3 c;
  if(z>1e8)c=fullSky(d);
  else{
    vec3 q=ray*z;float dist=z*len;
    vec3 pos=vec3(q.xy,q.z+uEye);
    vec2 g=gridAt(q.xy),world=g*vec2(1,-1)*uGridMetres,s=vec2(textureSize(uMask,0));
    // A grazing pixel is long. Use its geometric mean for detail filtering.
    float footprint=z/uFocal/sqrt(max(abs(d.z),.045));
    bool inside=g.x>=0.&&g.y>=0.&&g.x<s.x-1.&&g.y<s.y-1.;
    vec4 mask=inside?textureLod(uMask,(g+.5)/s,0.):vec4(0);
    float land=mask.r,shore=land,shallow=land;
    if(uHasCoast){
      vec2 k=(uCoastMap.xy+g*uCoastMap.zw+.5)/1024.;
      if(k.x>0.&&k.y>0.&&k.x<1.&&k.y<1.){
        land=textureLod(uCoast,k,0.).r;shore=textureLod(uCoast,k,2.).r;
        shallow=textureLod(uCoast,k,4.5).r;
      }
    }
    // Break the bilinear shoreline at close range with a small natural edge.
    float edge=land+(noise(world/14.)-.5)*.16*seen(14.,footprint);
    float dry=smoothstep(.47,.53,edge);
    if(dry<1.){
      c=shadeWater(d,q.xy,world,dist,footprint,shallow);
      if(!uNight)c+=uBeam*.05*smoothstep(.34,.5,edge)*smoothstep(.5,.8,noise(world/21.+uTime*.05))*seen(60.,footprint);
    }
    if(dry>0.)c=mix(dry<1.?c:vec3(0),shadeLand(pos,g,world,dist,footprint,mask,shore),dry);
    // Exponential atmosphere between the eye and the ground.
    float h0=max(uEye,0.),h1=max(pos.z,0.),dh=h1-h0;
    float kr=abs(dh)<1.?exp(-h0/8400.):8400.*(exp(-h0/8400.)-exp(-h1/8400.))/dh;
    float km=abs(dh)<1.?exp(-h0/1500.):1500.*(exp(-h0/1500.)-exp(-h1/1500.))/dh;
    vec3 clear=exp(-(RAYLEIGH*kr+MIE*km*(uNight?1.8:1.))*dist);
    c=c*clear+sky(normalize(vec3(d.xy,.012)))*(1.-clear);
  }
  color=vec4(tone(c)+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}`;

  let surface=null,gl=null,program=null,uniforms=null,textures=null,started=false,uploaded={},failed='';
  const units=['uDepth','uRegion','uFine','uMask','uCoast','uCloud','uAerial','uApron'];

  function start(){
    started=true;
    try{
      surface=document.createElement('canvas');
      surface.addEventListener('webglcontextlost',event=>{event.preventDefault();gl=null;failed='context lost';});
      surface.addEventListener('webglcontextrestored',()=>{started=false;failed='';flightSceneKey='';draw();});
      // A software implementation would be slower than the CPU rasterizer.
      gl=surface.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,
        powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});
      if(!gl)throw new Error('WebGL 2 is unavailable');
      const compile=(type,source)=>{
        const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)||'Shader failed');
        return shader;
      };
      program=gl.createProgram();
      gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||'Program failed');
      gl.useProgram(program);gl.bindVertexArray(gl.createVertexArray());
      uniforms={};uploaded={};textures={};
      for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){
        const {name}=gl.getActiveUniform(program,i);uniforms[name]=gl.getUniformLocation(program,name);
      }
      units.forEach((name,i)=>{
        textures[name]=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,textures[name]);
        const filter=name==='uDepth'?gl.NEAREST:gl.LINEAR;
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,name==='uCoast' || name==='uAerial' || name==='uApron'?gl.LINEAR_MIPMAP_LINEAR:filter);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.uniform1i(uniforms[name],i);
      });
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    }catch(error){gl=null;failed=error.message;console.info('Flight scenery is using the CPU renderer:',failed);}
  }
  function bind(name){gl.activeTexture(gl.TEXTURE0+units.indexOf(name));}
  // A half float keeps metre samples smooth and can be filtered everywhere.
  function heightTexture(name,key,heights,width,height){
    if(uploaded[name]===key)return;
    bind(name);
    if(!heights)gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,1,1,0,gl.RED,gl.FLOAT,new Float32Array(1));
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,width,height,0,gl.RED,gl.FLOAT,Float32Array.from(heights));
    uploaded[name]=key;
  }

  function render(ctx,camera,W,H,layer,texture,coast,s,ratio){
    if(!started)start();
    if(!gl)return false;
    const limit=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const grid=texture.detail?.grid;
    if(texture.w>limit || texture.h>limit || grid?.width>limit || grid?.height>limit)return false;
    const w=Math.max(1,Math.min(limit,Math.round(W*ratio))),h=Math.max(1,Math.min(limit,Math.round(H*ratio)));
    if(surface.width!==w)surface.width=w;
    if(surface.height!==h)surface.height=h;
    gl.viewport(0,0,w,h);
    bind('uDepth');
    const depthKey=layer.width+'x'+layer.height;
    // Infinity is not portable in a sampled float texture.
    if(!uploaded.depthScratch || uploaded.depthScratch.length!==layer.depth.length)uploaded.depthScratch=new Float32Array(layer.depth.length);
    const depth=uploaded.depthScratch;
    for(let i=0;i<depth.length;i++)depth[i]=layer.depth[i]<1e8?layer.depth[i]:1e9;
    if(uploaded.uDepth!==depthKey){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R32F,layer.width,layer.height,0,gl.RED,gl.FLOAT,depth);uploaded.uDepth=depthKey;
    }else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,layer.width,layer.height,gl.RED,gl.FLOAT,depth);
    heightTexture('uRegion',texture,texture.heights,texture.w,texture.h);
    // Moving offshore and back keeps the ten-million-sample city grid resident.
    if(grid || !uploaded.uFine)heightTexture('uFine',grid??null,grid?.heights,grid?.width,grid?.height);
    if(uploaded.uMask!==texture){
      bind('uMask');
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,texture.w,texture.h,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(texture.mask.buffer));
      uploaded.uMask=texture;
    }
    if(uploaded.uCoast!==(coast??null)){
      bind('uCoast');
      const size=coast?.size??1,bytes=new Uint8Array(size*size);
      if(coast)for(let i=0;i<bytes.length;i++)bytes[i]=coast.data[i*4+3];
      gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,size,size,0,gl.RED,gl.UNSIGNED_BYTE,bytes);
      gl.generateMipmap(gl.TEXTURE_2D);uploaded.uCoast=coast??null;
    }
    const u=uniforms,{sinH,cosH,sinP,cosP}=s;
    for(const [i,name] of ['uAerial','uApron'].entries()){
      const picture=iadActive && s.regional && iadImageryOn?iadImages[i]:null,key=picture??uploaded[name]??'none';
      if(uploaded[name]!==key){
        bind(name);
        if(picture)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,picture);
        else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
        gl.generateMipmap(gl.TEXTURE_2D);uploaded[name]=key;
      }
      const at=u[name+'Map'];
      if(!picture){gl.uniform4f(at,0,0,0,0);continue;}
      const [west,south,east,north]=data.iad.imagery[i].bounds,sx=1/(east-west),sy=1/(merc(north)-merc(south));
      gl.uniform4f(at,(texture.west-west)*sx,(merc(north)-texture.top)*sy,sx/texture.kx,sy/texture.ky);
    }
    // Virginia's hardwoods are leafless in December.
    gl.uniform1f(u.uBare,iadActive?.8:0);
    gl.uniform2f(u.uResolution,w,h);gl.uniform1f(u.uFocal,camera.focal*w/W);
    gl.uniform2f(u.uOrigin,s.ux,s.uy);gl.uniform2f(u.uToGrid,s.eastToGrid,s.northToGrid);
    gl.uniform1f(u.uEye,s.eye);
    // Anchor the texture scale to the sheet so detail never swims with the eye.
    const middle=Math.atan(Math.sinh((texture.top-texture.h/texture.ky/2)*radians));
    gl.uniform1f(u.uGridMetres,flightViewMetresPerDegree*Math.cos(middle)/texture.kx);
    gl.uniformMatrix3fv(u.uView,false,[cosH,-sinH,0,-sinP*sinH,-sinP*cosH,cosP,cosP*sinH,cosP*cosH,sinP]);
    const f=texture.detail;
    gl.uniform4f(u.uDetail,f?.x0??-1e6,f?.y0??-1e6,f?.kx??0,f?.ky??0);
    gl.uniform4f(u.uCoastMap,coast?.x0??0,coast?.y0??0,coast?.kx??0,coast?.ky??0);
    const {beam,glow,exposure}=flightAtmosphere.light(sceneLight),air=flightAirAt(camera,time);
    gl.uniform3f(u.uSun,sceneLight.east,sceneLight.north,sceneLight.up);gl.uniform3f(u.uBeam,...beam);gl.uniform3f(u.uGlow,...glow);
    gl.uniform1f(u.uExposure,s.night?1.5:exposure);
    gl.uniform1f(u.uCity,.35+1.1*nightIntensity);gl.uniform1f(u.uTime,time);
    gl.uniform2f(u.uWind,air.wind[0],air.wind[1]);
    gl.uniform1f(u.uCirrus,air.cirrus);gl.uniform1f(u.uCirrusHeight,air.cirrusHeight);
    gl.uniform1i(u.uNight,s.night?1:0);gl.uniform1i(u.uRegional,s.regional?1:0);
    gl.uniform1i(u.uHeights,s.heights?1:0);gl.uniform1i(u.uRoads,s.roads?1:0);gl.uniform1i(u.uHasCoast,coast?1:0);
    gl.uniform1i(u.uFogPass,0);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(gl.isContextLost())return false;
    ctx.drawImage(surface,0,0,W,H);
    fogFrame={texture,camera,s};
    return true;
  }
  let fogFrame=null;
  // Second pass over the finished scenery, reusing this frame's camera.
  function renderFog(ctx,W,H,layer){
    if(!gl || !fogFrame || !layer)return false;
    const {texture,camera,s}=fogFrame,u=uniforms;
    if(uploaded.uCloud!==layer.key){
      bind('uCloud');
      const bytes=new Uint8Array(layer.width*layer.height*2);
      for(let i=0;i<layer.width*layer.height;i++){bytes[i*2]=clamp(layer.tops[i]*.255,0,255);bytes[i*2+1]=clamp(layer.mass[i]*255,0,255);}
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,layer.width,layer.height,0,gl.RG,gl.UNSIGNED_BYTE,bytes);uploaded.uCloud=layer.key;
    }
    const [west,south,east,north]=layer.bounds,sx=1/(east-west),sy=1/(merc(north)-merc(south));
    gl.uniform4f(u.uCloudMap,(texture.west-west)*sx,(merc(north)-texture.top)*sy,sx/texture.kx,sy/texture.ky);
    const b=layer.station,perDegree=flightViewMetresPerDegree;
    gl.uniform4f(u.uBank,(layer.lon-camera.lon)*perDegree*Math.cos(camera.lat*radians),(layer.lat-camera.lat)*perDegree,b?.top??0,b?b.weight*b.extinction:0);
    gl.uniform3f(u.uBankDrift,b?.east??0,b?.north??0,0);
    gl.uniform1f(u.uDeckTop,layer.ceiling);
    gl.uniform1i(u.uFogPass,1);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES,0,3);
    ctx.drawImage(surface,0,0,W,H);
    return true;
  }
  return {render,renderFog,get active(){return Boolean(gl);},get status(){return gl?'gpu':failed||'idle';}};
})();
