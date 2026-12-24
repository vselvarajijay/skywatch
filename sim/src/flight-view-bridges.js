// The map and windshield use the same surveyed decks, towers and cable stations.
// Index the primitives by location so the camera only projects the spans ahead.
const flightBridgeAreas=[[-122.4784,37.8198,1850],[-122.365,37.811,4900]];
const flightBridgeDetails=new WeakMap();

function flightBridgeInView(camera,point,radius,W,H){
  if(point.z+radius<=camera.near || point.z-radius>65000)return false;
  const kx=W/(2*camera.focal),ky=H/(2*camera.focal);
  return Math.abs(point.x)<=point.z*kx+radius*Math.hypot(1,kx) &&
    Math.abs(point.y)<=point.z*ky+radius*Math.hypot(1,ky);
}

function indexFlightBridge(model){
  const vertices=model.vertices.map(p=>({
    lon:p.lon,lat:Math.atan(Math.sinh(p.north*radians))/radians,feet:p.alt/.3048,
  }));
  const cells=new Map();
  const eastM=111320*Math.cos(vertices[0].lat*radians);
  const cableRuns=[],deckRuns=[];
  let deck=null,cable=null;
  function add(primitive,minDensity=0,maxDensity=Infinity){
    const points=primitive.ids.map(id=>vertices[id]);
    let lon=0,lat=0,feet=0;
    for(const p of points){lon+=p.lon;lat+=p.lat;feet+=p.feet;}
    lon/=points.length;lat/=points.length;feet/=points.length;
    const col=Math.floor(lon*eastM/450),row=Math.floor(lat*111320/450),key=col+','+row;
    let cell=cells.get(key);
    if(!cell){
      cell={lon:(col+.5)*450/eastM,lat:(row+.5)*450/111320,feet:330,radius:0,items:[]};
      cells.set(key,cell);
    }
    for(const p of points)cell.radius=Math.max(cell.radius,Math.hypot(
      (p.lon-cell.lon)*eastM,(p.lat-cell.lat)*111320,(p.feet-cell.feet)*.3048));
    cell.items.push({primitive,minDensity,maxDensity});
  }
  for(const item of model.primitives){
    const {type,kind,ids}=item;
    if(kind==='cable'){
      // A distant strand keeps its sag with fewer short, subpixel segments.
      if(!cable || cable.at(-1)!==ids[0]){
        cable=[ids[0]];cableRuns.push(cable);
      }
      cable.push(ids[1]);add(item,.23);
    }else if(kind===(model.golden?'deck':'road')){
      // The two builders wind their deck panels differently. Store common
      // station pairs so we can merge adjacent panels of the same roadway.
      const [a,b,c,d]=model.golden?[ids[0],ids[3],ids[2],ids[1]]:ids;
      if(!deck || deck.at(-1)[0]!==a || deck.at(-1)[1]!==b){
        deck=[[a,b]];deckRuns.push(deck);
      }
      deck.push([d,c]);add(item,.20);
    }else if(kind==='deckSide'){
      add(item,.074);
    }else if(kind==='tower' || kind==='anchor' || kind==='pier'){
      const minDensity=kind==='pier'?.045:model.golden && kind==='tower'?.055:0;
      add(item,minDensity);
    }else if(type==='light'){
      const threshold=kind==='artLight'?.14:kind==='redLight'?.012:.024;
      add(item,Math.max(threshold,item.minScale/108000));
    }else{
      const threshold=kind==='truss'?.25:kind==='rail'?.28:kind==='hanger'?.038:
        kind==='road'?.20:kind==='brace'?.045:0;
      add(item,Math.max(threshold,item.minScale/36000));
    }
  }
  for(const ids of cableRuns){
    for(let i=0;i<ids.length-1;i+=4){
      const b=ids[Math.min(i+4,ids.length-1)];
      add({type:'line',kind:'cable',ids:[ids[i],b],widthM:model.golden?data.goldenGate.cableWidthM:1.25},0,.23);
    }
  }
  for(const stations of deckRuns){
    for(let i=0;i<stations.length-1;i+=4){
      const [a,b]=stations[i],[d,c]=stations[Math.min(i+4,stations.length-1)];
      add({type:'face',kind:'deck',ids:[a,b,c,d],e:0,n:0,u:1},0,.20);
      // An edge is still visible at shallow sight angles where the deck top
      // projects to a fraction of a pixel.
      add({type:'line',kind:'deckSide',ids:[a,d],widthM:1.8},0,.074);
    }
  }
  if(model.golden){
    // At peninsula distances a shaft is narrower than a pixel. Keep its
    // silhouette at the surveyed crown position without submitting hundreds
    // of faces for the small steps in the steelwork.
    for(const part of data.goldenGate.towerParts){
      if(part.role!=='tower' || part.hi!==data.goldenGate.towerTopM)continue;
      const n=part.ring.length;
      const lon=part.ring.reduce((sum,p)=>sum+p[0],0)/n;
      const lat=part.ring.reduce((sum,p)=>sum+p[1],0)/n;
      const a=vertices.length;
      vertices.push({lon,lat,feet:13/.3048},{lon,lat,feet:part.hi/.3048});
      add({type:'line',kind:'tower',ids:[a,a+1],widthM:6.5},0,.055);
    }
  }
  return {vertices,cells:[...cells.values()],colors:new Map(),stamp:0};
}

function flightBridgeColor(details,model,item,daylight,haze){
  const beam=item.type==='line';
  const rgb=(bridgeMaterials[model.golden?'golden':'bay'][item.kind]||bridgeMaterials.bay.truss)[nightLights?1:0];
  const incidence=beam?0:Math.max(0,item.e*daylight.east+item.n*daylight.north+Math.abs(item.u)*daylight.up);
  const light=beam?1:nightLights?.87+.10*Math.abs(item.e)+.14*Math.abs(item.u):
    .76+.17*daylight.ambient+.46*daylight.direct*incidence;
  const shade=Math.round(light*16);
  const flood=nightLights && (item.kind==='tower' || item.kind==='brace')?
    Math.round(nightIntensity*(model.golden?12:5)):0;
  const key=item.kind+'/'+shade+'/'+flood+'/'+haze+'/'+Number(nightLights);
  let color=details.colors.get(key);
  if(!color){
    const fog=haze/16,sky=nightLights?[56,70,83]:[155,177,181];
    const glow=model.golden?[13,5,2]:[7,8,9];
    const channels=rgb.map((c,i)=>Math.round((1-fog)*(c*shade/16+glow[i]*flood)+fog*sky[i]));
    color='rgb('+channels.join(',')+')';
    details.colors.set(key,color);
  }
  return color;
}

function collectFlightBridges(scene,camera,W,H){
  if(!showBridges)return;
  for(let index=0;index<flightBridgeAreas.length;index++){
    const [lon,lat,radius]=flightBridgeAreas[index];
    if(Math.abs(camera.lat-lat)>.66 || Math.abs(camera.lon-lon)>.86)continue;
    if(!flightBridgeInView(camera,camera.toView(lon,lat,330),radius,W,H))continue;
    const model=getBayBridgeModel(index);
    if(!flightBridgeDetails.has(model))flightBridgeDetails.set(model,indexFlightBridge(model));
    const details=flightBridgeDetails.get(model),stamp=++details.stamp;
    const daylight=cityLight(Math.floor(time/60)*60,lon,lat);
    function view(id){
      const p=details.vertices[id];
      if(p.stamp!==stamp){p.v=camera.toView(p.lon,p.lat,p.feet);p.stamp=stamp;}
      return p.v;
    }
    for(const cell of details.cells){
      const center=camera.toView(cell.lon,cell.lat,cell.feet);
      if(!flightBridgeInView(camera,center,cell.radius,W,H))continue;
      const ppm=camera.focal/Math.max(camera.near,center.z);
      const haze=Math.round(16*(1-Math.exp(-Math.max(0,center.z)/(nightLights?34000:68000))));
      for(const {primitive:item,minDensity,maxDensity} of cell.items){
        if(ppm<minDensity || ppm>=maxDensity)continue;
        if(item.type==='light'){
          if(!nightLights || nightIntensity<=0)continue;
          const strength=Math.pow(nightIntensity,.65)*(item.gain??1)*(1-haze/24);
          const color='rgba('+bridgeLightColors[item.kind].join(',')+','+(strength*.92).toFixed(2)+')';
          const lightSize=item.kind==='redLight'?1.75:item.kind==='artLight'?.95:1.25;
          scene.light(view(item.ids[0]),color,clamp(lightSize*Math.sqrt(ppm*3),.55,3.5),.5);
        }else{
          const color=flightBridgeColor(details,model,item,daylight,haze);
          if(item.type==='face')scene.face(item.ids.map(view),color);
          else{
            const primary=item.kind==='cable'||item.kind==='tower'||item.kind==='deckSide';
            const width=clamp(item.widthM*ppm,primary?.72:.39,14);
            scene.line(view(item.ids[0]),view(item.ids[1]),color,width,.15);
          }
        }
      }
    }
  }
}
