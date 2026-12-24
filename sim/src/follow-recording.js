// The regional map and its counts retain their original receiver footprint.
// The selected aircraft can also use fixes from its associated full flight.
const localSegmentsById=new Map(),extraSegmentsById=new Map();
for(const segments of [fleet,...groundByAirport.values()]){
  for(const segment of segments){
    if(segment.kind && segment.kind!=='aircraft')continue;
    let group=localSegmentsById.get(segment.id);
    if(!group)localSegmentsById.set(segment.id,group=[]);
    group.push(segment);
  }
}
function archivedFollowSegments(id){
  if(extraSegmentsById.has(id))return extraSegmentsById.get(id);
  const trace=followArchive.tracks[id];
  if(!trace)return [];
  const segments=trace.segments.filter(row=>row[2].length).map(([mode,airportId,points,episode])=>({
    id,reg:trace.reg,type:trace.type,callsigns:trace.callsigns||[],kind:mode==='ground'?'aircraft':undefined,
    airportId,points,episode,supplemental:true,start:points[0][0],end:points.at(-1)[0]
  })).sort((a,b)=>a.start-b.start);
  for(let i=0;i<segments.length;i++){
    const segment=segments[i],next=segments[i+1];
    displayUntil.set(segment,Math.max(segment.end,Math.min(segment.end+reportHoldSeconds,next?.start??Infinity)));
  }
  extraSegmentsById.set(id,segments);
  return segments;
}
let selectionSourceId='',selectionEpisode=null;
function resetSelectionSource(id){
  selectionSourceId=id;
  selectionEpisode=null;
}
function selectedFlightAt(t,local){
  if(!selected)return null;
  if(selectionSourceId!==selected)resetSelectionSource(selected);
  if(local && local.segment.kind && local.segment.kind!=='aircraft')return local;
  const extra=archivedFollowSegments(selected);
  let best=null;
  for(const segment of extra){
    if(segment.start>t)break;
    if(t>displayUntil.get(segment))continue;
    const item=aircraftAt(segment,t,false);
    if(!item)continue;
    if(!best || (best.status==='lastSeen' && item.status!=='lastSeen') ||
       (best.status===item.status && item.lastReport>best.lastReport))best=item;
  }
  if(local && local.status!=='lastSeen'){
    // A fresh local observation can identify a later flight by the same airframe.
    if(best && best.status!=='lastSeen')selectionEpisode=best.segment.episode;
    return local;
  }
  if(best && selectionEpisode!==null && best.segment.episode!==selectionEpisode)best=null;
  if(best && (best.status!=='lastSeen' || !local || best.lastReport>local.lastReport)){
    selectionEpisode=best.segment.episode;
    return best;
  }
  return local || null;
}

function adjacentFollowReports(id,t){
  let before=null,after=null;
  const candidates=(localSegmentsById.get(id)||[]).concat(archivedFollowSegments(id).filter(s=>selectionEpisode===null || s.episode===selectionEpisode));
  for(const segment of candidates){
    const points=segment.points;
    const index=bracket(points,t);
    const prev=points[index],next=points[index+1];
    if(prev && prev[0]>=0 && prev[0]<=recordingSeconds && (!before || prev[0]>before.at))before={at:prev[0],segment};
    if(next && next[0]>=0 && next[0]<=recordingSeconds && (!after || next[0]<after.at))after={at:next[0],segment};
  }
  return {before,after};
}
function followReportPoint(report){
  return report ? aircraftAt(report.segment,report.at,false) : null;
}
function isBeyondBay(point){
  if(iadActive)return false;
  return Boolean(point && (point.lat<36.85 || point.lat>38.95 || point.lon< -123.65 || point.lon> -121.15));
}
