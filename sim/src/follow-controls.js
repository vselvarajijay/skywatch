const followButton=$('follow'),mapFollowButton=$('follow-map');
const followLabel=followButton.querySelector('span'),mapFollowLabel=mapFollowButton.querySelector('span');
let followControlKey='',followDisplayName='',lastFollowedId='';

function selectTraffic(point,follow=true){
  if(iadActive)clearIadLounge();
  resetMapOrbit();
  const id=point?.segment.id || '';
  if(selected!==id)resetSelectionSource(id);
  selected=id;
  if(!follow || !startAircraftFollow(point))stopAircraftFollow();
}

function syncFollowControls(point){
  const following=aircraftFollowId();
  const available=canFollowAircraft(point) || Boolean(selected && !point && localSegmentsById.has(selected));
  const gap=following && aircraftFollowWaiting() ? aircraftFollowGapText() : '';
  if(point && (available || following))followDisplayName=identity(point).label;
  else if(!selected)followDisplayName='';
  const name=followDisplayName || selected.toUpperCase();
  const reports=aircraftFollow?.reports;
  const seekTo=gap ? (reports?.after || reports?.before) : null;
  const beyond=Boolean(following && isBeyondBay(point));
  const key=[selected,available,following,gap,name,playing,flightViewMode,seekTo?.at,beyond?Math.floor(time/5):-1].join('|');
  if(key===followControlKey)return;
  followControlKey=key;
  const active=Boolean(following),show=available || active;
  $('camera-picker').hidden=$('camera-options').hidden=!show;
  followButton.hidden=mapFollowButton.hidden=!show;
  const action=active?'Stop following '+name:'Follow '+name;
  for(const button of [followButton,mapFollowButton]){
    button.setAttribute('aria-pressed',String(active));
    button.setAttribute('aria-label',action);
    button.title=action;
  }
  followLabel.textContent=active?'Stop following':'Follow aircraft';
  mapFollowLabel.textContent=active ? (gap || 'Following '+name) : 'Follow aircraft';
  const actionButton=$('follow-action');
  actionButton.hidden=!active || (!seekTo && playing);
  actionButton.textContent=seekTo ? (reports.after?'Next report':'Last report')+' · '+clock(seekTo.at)+' '+meridiem(seekTo.at) : '▶  Play replay';
  const extra=$('follow-area');extra.hidden=!beyond;
  if(beyond)extra.textContent=(followGeographicContext(point.lon,point.lat) || 'Beyond Bay Area')+
    (flightViewMode==='map'?'':' · Outside regional traffic coverage');
  actionButton.dataset.seek=seekTo ? String(seekTo.at) : '';
  mapFollowButton.classList.toggle('is-waiting',Boolean(gap));
  $('follow-status').textContent=active ? (gap ? name+'. '+gap+'.' : 'Following '+name+'.') : (lastFollowedId?'Aircraft follow stopped.':'');
  lastFollowedId=following;
}
function toggleAircraftFollow(event){
  resetMapOrbit();
  const started=!aircraftFollowId();
  if(started){
    const local=trafficPositionsAt(time,false,selected).get(selected);
    const bounds=!local && selected ? adjacentFollowReports(selected,time) : null;
    const point=selectedFlightAt(time,local) || followReportPoint(bounds?.before || bounds?.after);
    if(!startAircraftFollow(point))return;
  }else stopAircraftFollow();
  lastUiTime=-1;draw();save();
  if(started && event.currentTarget===followButton && matchMedia('(max-width:1049px)').matches){
    canvas.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
}
followButton.addEventListener('click',toggleAircraftFollow);
mapFollowButton.addEventListener('click',toggleAircraftFollow);

$('follow-action').addEventListener('click',()=>{
  const at=$('follow-action').dataset.seek;
  if(at!==''){
    if(!aircraftFollow?.reports?.after)setPlay(false);
    time=clamp(Number(at),0,recordingSeconds);draw();
  }
  else {setPlay(true);draw();}
  save();
});
