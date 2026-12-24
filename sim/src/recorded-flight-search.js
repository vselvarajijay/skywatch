// Index actual report times per transmitted callsign. One airframe can fly
// multiple services in an afternoon, and each service should find its own leg.
const observedServices=new Map();
for(const [id,segments] of localSegmentsById){
  for(const s of segments){
    for(const report of s.points){
      const at=report[0];
      if(at<0 || at>recordingSeconds)continue;
      const call=s.callsigns[bracket(s.callsigns,at)]?.[1] || '';
      const label=call || s.reg || id.toUpperCase(), key=id+'|'+label;
      let service=observedServices.get(key);
      if(!service){
        const profile=getAircraftProfile(s,at);
        const model=profile.aircraftClass && profile.known ? profile.name : '';
        const operator=flightOperatorAt(s,at)?.name;
        const aliases=[id,label,s.reg,s.type,operator,profile.operatorCode,profile.aircraftClass,
          profile.aircraftClass?'rotorcraft':'',model,model.replaceAll('-','')].filter(Boolean).join(' ').toLowerCase();
        service={id,label,reg:s.reg,model,aircraftClass:profile.aircraftClass,operator,aliases,fixes:[]};
        observedServices.set(key,service);
      }
      service.fixes.push([at,s]);
    }
  }
}
for(const service of observedServices.values())service.fixes.sort((a,b)=>a[0]-b[0]);
function recordedFlightResults(query,liveKeys,seconds){
  const words=query.toLowerCase().split(/\s+/);
  const results=[];
  for(const [key,service] of observedServices){
    if(liveKeys.has(key))continue;
    const {id,label,reg,model,aircraftClass,operator,aliases,fixes}=service;
    if(!words.every(word=>aliases.includes(word)))continue;
    const i=bracket(fixes,seconds),before=fixes[i],after=fixes[i+1];
    const sample=!before?after:!after?before:(seconds-before[0]<=after[0]-seconds?before:after);
    const [at,s]=sample;
    results.push({title:label,kind:aircraftClass?'Recorded '+aircraftClass.toLowerCase():'Recorded flight',trackId:id,recordedAt:at,recordedSegment:s,
      detail:[operator || reg,model,'Jump to '+clock(at)+' '+meridiem(at)].filter(Boolean).join(' · '),
      key:label.toLowerCase(),words:aliases,priority:7});
  }
  return results;
}
