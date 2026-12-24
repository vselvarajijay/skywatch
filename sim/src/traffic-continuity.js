// Keep the original reports and leg boundaries intact for the inspector and export.
// A display interval can join two verified fixes, or briefly show the last known fix.
const reportHoldSeconds=10;
const nextDisplayInterval=new WeakMap();
const runwayAnchors=new WeakMap();
const connectedStart=new WeakSet();
const displayUntil=new WeakMap();
const byMinute=Array.from({length:lastMinute+1},()=>[]);
function fixDistanceMetres(a,b){
  const meanLat=(a[1]+b[1])/20000*radians;
  return 11.132*Math.hypot(a[1]-b[1],(a[2]-b[2])*Math.cos(meanLat));
}
function addRunwayAnchor(air,ground,fix){
  const field=data.fieldElevations[ground.airportId];
  if(!Number.isFinite(field) || !Number.isFinite(fix[3]) || Math.abs(fix[3]-field)>600)return;
  let anchors=runwayAnchors.get(air);
  if(!anchors)runwayAnchors.set(air,anchors=[]);
  anchors.push({time:fix[0],alt:fix[3],airport:ground.airportId});
}
{
  const histories=new Map();
  for(const segment of fleet.concat(...groundByAirport.values())){
    if(!histories.has(segment.id))histories.set(segment.id,[]);
    histories.get(segment.id).push(segment);
  }
  for(const history of histories.values()){
    history.sort((a,b)=>a.start-b.start || a.end-b.end);
    for(let j=0;j<history.length;j++){
      const segment=history[j], next=history[j+1];
      let end=segment.end+reportHoldSeconds;
      if(next){
        const a=segment.points.at(-1),b=next.points[0],dt=b[0]-a[0];
        const distance=fixDistanceMetres(a,b);
        // Prefer an actual new report to a held fix, including in overlapping legs.
        end=Math.max(segment.end,Math.min(end,next.start));
        const sameApron=segment.airportId && segment.airportId===next.airportId && segment.kind===next.kind;
        const bothStopped=Number.isFinite(a[4]) && Number.isFinite(b[4]) && a[4]<=.5 && b[4]<=.5;
        const parked=sameApron && dt>0 && dt<=100 && distance<=15 && bothStopped;
        const changingSurface=(!segment.kind && next.kind==='aircraft') || (segment.kind==='aircraft' && !next.kind);
        const handoff=changingSurface && Math.abs(dt)<=14 && distance<=Math.max(35,Math.abs(dt)*125);
        if(handoff){
          const air=segment.kind ? next:segment,ground=segment.kind ? segment:next;
          addRunwayAnchor(air,ground,segment.kind ? b:a);
        }
        if(parked || (handoff && dt>0)){
          nextDisplayInterval.set(segment,{next,mode:parked?'parked':'handoff'});
          connectedStart.add(next);
          end=next.start;
        }
      }
      displayUntil.set(segment,end);
      const startMinute=Math.max(0,Math.floor(segment.start/60));
      const endMinute=Math.min(lastMinute,Math.floor(end/60));
      for(let m=startMinute;m<=endMinute;m++)byMinute[m].push(segment);
    }
  }
}
// ADS-B pressure altitude can be several hundred feet below the airport.
// At a documented runway handoff, anchor the *drawn* elevation to field height.
// Gradually return to reported altitude over 150 seconds. Never change p.alt.
// Flight cameras pass a barometric correction that yields to the runway anchor.
function displayTrafficAltitude(segment,at,rawAlt,correction=null){
  const baro=correction??0;
  if(segment.kind)return airfieldElevation(segment.airportId);
  const anchors=runwayAnchors.get(segment);
  if(!anchors?.length || !Number.isFinite(rawAlt))return Number.isFinite(rawAlt)?rawAlt+baro:rawAlt;
  let anchor=anchors[0];
  if(anchors.length>1 && Math.abs(at-anchors[1].time)<Math.abs(at-anchor.time))anchor=anchors[1];
  const age=Math.abs(at-anchor.time);
  if(age>=150)return rawAlt+baro;
  // Flight cameras already have sea-level altitude. Only a small residual is
  // left to absorb, so hold the measured approach path until just before the runway.
  const f=correction!==null?clamp(age/18,0,1):clamp((age-12)/138,0,1),blend=1-f*f*(3-2*f);
  const field=airfieldElevation(anchor.airport);
  return Math.max(field,rawAlt+baro+blend*(field-anchor.alt-baro));
}

function aircraftAt(segment,t,visibleOnly=true){
  if(t<segment.start || t>displayUntil.get(segment))return null;
  const points=segment.points,i=Math.max(0,bracket(points,t)),a=points[i];
  let b=points[i+1]||a, status='tracked', statusNote='', alpha=1;
  const age=Math.max(0,t-a[0]);
  if(t>segment.end){
    const interval=nextDisplayInterval.get(segment);
    if(interval && t<interval.next.start){
      b=interval.next.points[0];status=interval.mode;
      statusNote=status==='parked'?'Parked between matching reports':'Between runway and surface reports';
    } else {
      if(age>=reportHoldSeconds || interval)return null;
      status='lastSeen';statusNote='Last seen '+Math.ceil(age)+' s ago';
      alpha=.78*(1-age/reportHoldSeconds);
    }
  }else if(!connectedStart.has(segment) && segment.start>0){
    alpha=.72+.28*clamp((t-segment.start)/1.5,0,1);
  }
  const f=b[0]===a[0]?0:clamp((t-a[0])/(b[0]-a[0]),0,1);
  const lon=(a[2]+(b[2]-a[2])*f)/10000,lat=(a[1]+(b[1]-a[1])*f)/10000;
  const alt=Number.isFinite(a[3]) ? (status==='handoff' || !Number.isFinite(b[3])?a[3]:a[3]+(b[3]-a[3])*f) : null;
  const remoteGround=segment.supplemental && segment.kind && !recordingAirports.has(segment.airportId);
  const displayAlt=remoteGround ? (followArchive.fieldElevations?.[segment.airportId]??alt??0) : displayTrafficAltitude(segment,status==='tracked'?t:a[0],alt);
  const [x,y]=projectTrack(lon,lat,displayAlt);
  let bearing=a[5];
  if(bearing!=null && b[5]!=null)bearing+=f*((b[5]-a[5]+540)%360-180);
  if(bearing==null && (a[1]!==b[1] || a[2]!==b[2]))bearing=Math.atan2((b[2]-a[2])*Math.cos(lat*radians),b[1]-a[1])/radians;
  const speed=a[4]==null?null:b[4]==null?a[4]:a[4]+(b[4]-a[4])*f;
  const p={segment,i,x,y,lon,lat,bearing,alt,displayAlt,speed,status,statusNote,alpha,lastReport:a[0]};
  return visibleOnly && !trafficFrameContains(p) ? null:p;
}

function trafficFrameContains(p){
  // At apron scale a wing can be visible before the reported centre enters the frame.
  const margin=k<14000?14:Math.max(14,48*k/(111319.49079327358*Math.cos(p.lat*radians)));
  if(!inView(p.x,p.y,margin))return false;
  if(!cam || !Number.isFinite(cam.clipDepth))return true;
  if(!cam.withinDepth(p.lon,p.lat))return false;
  const yaw=cam.yaw*radians;
  const forward=k*(Math.sin(yaw)*(p.lon-centerX)+Math.cos(yaw)*(merc(p.lat)-centerY));
  // A flight leaving the finite horizon slice recedes over a few map pixels.
  p.alpha*=clamp((cam.clipDepth-Math.abs(forward))/Math.min(35,cam.clipDepth*.03),0,1);
  if(p.segment.id===aircraftFollowId() && p.status==='lastSeen')p.alpha=Math.max(p.alpha,.36);
  return p.alpha>.012;
}
function trafficPositionsAt(t,visibleOnly=true,onlyId=''){
  const positions=new Map(),importance=p=>p.status==='tracked'?3:p.status==='lastSeen'?1:2;
  for(const segment of byMinute[clamp(Math.floor(t/60),0,lastMinute)]){
    if(onlyId && segment.id!==onlyId)continue;
    const p=aircraftAt(segment,t,false);
    if(!p)continue;
    const old=positions.get(segment.id);
    if(old){
      const d=importance(p)-importance(old);
      if(d<0 || (d===0 && (Boolean(old.segment.kind)>Boolean(p.segment.kind) || (Boolean(old.segment.kind)===Boolean(p.segment.kind) && old.lastReport>p.lastReport))))continue;
    }
    positions.set(segment.id,p);
  }
  if(visibleOnly)for(const [id,p] of positions)if(!trafficFrameContains(p))positions.delete(id);
  return positions;
}
