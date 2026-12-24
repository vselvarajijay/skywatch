// OurAirports reference point, field elevation and surveyed runway endpoints.
const iadField={id:'IAD',icao:'KIAD',name:'Washington Dulles International',city:'Washington Dulles',
  county:'Loudoun',kind:'Airport',lat:38.9445,lon:-77.455803,elevation:312,runways:[
    [[-77.45980072,38.93909836],[-77.45929718,38.97060013]],
    [[-77.47482,38.945],[-77.47445,38.97078]],
    [[-77.43640137,38.92380142],[-77.43599701,38.95529938]],
    [[-77.49040222,38.94380188],[-77.45590210,38.93360138]]
  ]};

function unpackLocalRecording(recording,field){
  const tracks=[],groundTracks=[];
  const routes={epoch:recording.startUTC,airports:[[field.id,field.name]],legs:{}};
  for(const track of recording.tracks){
    const air=[],surface=[],runs=[];
    // Keep source leg breaks and air/ground transitions on their observed fixes.
    for(const leg of track.legs){
      let run=null;
      for(const point of leg){
        const ground=point[3]===null;
        if(!run || run.ground!==ground){
          run={ground,points:[]};
          runs.push(run);
        }
        run.points.push(point);
      }
    }
    for(const [i,run] of runs.entries()){
      const points=run.points;
      if(run.ground){
        surface.push(points.map(([t,lon,lat,,gs,dir])=>[t,lat,lon,gs,dir]));
        continue;
      }
      if(track.kind!=='aircraft')continue;
      air.push(points.map(([t,lon,lat,alt,gs,dir])=>[t,lat*10000,lon*10000,alt,gs,dir]));
      const a=points[0],b=points.at(-1);
      const before=runs[i-1],after=runs[i+1];
      function handoff(ground,fix,sign){
        if(!ground || Math.abs(fix[3]-field.elevation)>600)return null;
        const end=sign===1?ground.points.at(-1):ground.points[0];
        const dt=(fix[0]-end[0])*sign;
        const dist=111320*Math.hypot((fix[1]-end[1])*Math.cos(fix[2]*Math.PI/180),fix[2]-end[2]);
        return dt>=0 && dt<=14 && dist<=Math.max(35,dt*125)?[0,end[0],'g']:null;
      }
      const from=handoff(before?.ground?before:null,a,1),to=handoff(after?.ground?after:null,b,-1);
      if(from || to)(routes.legs[track.id]??=[]).push({start:from?before.points[0][0]:a[0],
        end:to?after.points.at(-1)[0]:b[0],airStart:a[0],airEnd:b[0],
        callsign:track.callsigns.findLast(change=>change[0]<=a[0])?.[1],from,to});
    }
    if(air.length)tracks.push([track.id,track.reg,track.type,track.callsigns,air,track.category]);
    if(surface.length)groundTracks.push({id:track.id,airport:field.id,registration:track.reg,type:track.type,
      category:track.category,callsigns:track.callsigns,kind:track.kind,segments:surface});
  }
  return {tracks,groundTracks,routes};
}

function iadMapLayout(source){
  const features=source.features.filter(f=>f.kind!=='road').map(f=>{
    const ring=f.rings[0],name=f.name || '';
    const label=f.kind==='runway' && ring?.length?ring[0]:null;
    return {kind:f.kind,name,label,geometry:{type:'Polygon',coordinates:f.rings}};
  });
  const pavement=source.features.filter(f=>f.kind==='runway' || f.kind==='terminal').flatMap(f=>f.rings.flat());
  const xs=pavement.map(p=>p[0]),ys=pavement.map(p=>p[1]);
  return {source:'FAA airport mapping and OpenStreetMap',
    bbox:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],features};
}

function localStation(reports,start,icao){
  return {icao,observations:reports.map(r=>({
    minute:r.sec/60,utc:new Date(Date.parse(start)+r.sec*1000).toISOString(),
    temperatureF:r.tempC==null?null:Math.round(r.tempC*9/5+32),visibilityMi:r.visibilityMi,
    windKt:r.windKt,windFromDeg:r.windDeg,gustKt:r.gustKt,windVariable:/\bVRB\d/.test(r.raw),
    clouds:(r.clouds || []).map(layer=>({cover:layer.cover,baseFt:layer.baseFtAGL})),raw:r.raw
  }))};
}
