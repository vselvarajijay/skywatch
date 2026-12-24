// North-up coordinates and the ground span of each city camera.
const cityViews = new Map([
  ['sf', {name:'San Francisco skyline', area:'Financial District', airport:'SFO', lon:-122.4006,lat:37.7924,span:.024, pitch:67,yaw:-19}],
  ['twin-peaks', {name:'Twin Peaks', area:'San Francisco hills', summit:'Twin Peaks', airport:'SFO',lon:-122.44775,lat:37.75160,span:.038,pitch:67,yaw:36}],
  ['san-bruno-ridge', {name:'San Bruno Mountain', area:'Brisbane and South San Francisco', summit:'San Bruno Mountain',airport:'SFO',lon:-122.43567,lat:37.68741,span:.077,pitch:69,yaw:127}],
  ['oakland', {name:'Downtown Oakland', area:'City Center and Lake Merritt',airport:'OAK',lon:-122.2699,lat:37.8028,span:.040,pitch:58,yaw:22}],
  ['sanjose', {name:'Downtown San José',area:'Santa Clara Street and Plaza de César Chávez',airport:'SJC',lon:-121.8905,lat:37.3348,span:.037,pitch:58,yaw:-32}],
  ['golden-gate',{name:'Golden Gate Bridge',area:'Presidio to Marin Headlands',airport:'SFO',group:'Bridges',lon:-122.47856,lat:37.81976,span:.029,pitch:70,yaw:-56}],
  ['bay-bridge',{name:'Bay Bridge · West spans',area:'San Francisco to Yerba Buena Island',airport:'SFO',group:'Bridges',lon:-122.37656,lat:37.79876,span:.043,pitch:76,yaw:128}],
  ['bay-bridge-east',{name:'Bay Bridge · East span',area:'Yerba Buena Island to Oakland',airport:'OAK',group:'Bridges',lon:-122.3562,lat:37.8158,span:.024,pitch:71,yaw:145}],
  ['peninsula', {name:'SFO and Highway 101',area:'Millbrae and San Bruno',airport:'SFO',lon:-122.3933,lat:37.6132,span:.068,pitch:49,yaw:19}]
]);
if(fogActive){
  cityViews.set('fog-profile',{name:'SFO fog profile',area:'SFO and the western bayshore',airport:'SFO',
    lon:-122.367,lat:37.617,span:.073,pitch:83,yaw:-42});
}
for(const group of ['City views','Bridges']){
  const menu=document.createElement('optgroup');menu.label=group;
  for(const [key,place] of cityViews)if((place.group||'City views')===group)menu.append(new Option(place.name,key));
  $('extent').append(menu);
}
function selectCity(key) {
  cancelAirportFlight();
  const place=cityViews.get(key);
  if(!place)return;
  view=key;airport=airports.get(place.airport);
  $('extent').value=key;airportMenu.value=place.airport;
  if(place.group==='Bridges')$('bridges').checked=showBridges=true;
  if(key==='fog-profile')$('sat').checked=satellite=true;
  selected='';fitGround();
  setDimension(true,false);setOrientation(place.pitch,place.yaw,false);
  draw();
}

function updateSunReadout(light) {
  const direction=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(light.azimuth/22.5)%16];
  $('sun-angle').textContent=Math.round(light.elevation)+'° '+direction;
  $('sun-cloud').textContent=light.daylightLabel;
  $('sun-pointer').style.transform='rotate('+(light.azimuth-(cam?cam.yaw:0))+'deg)';
}

// WGS84 centers and roof heights from the same Overture features as the mesh.
const skylineLandmarks = [
  {name:'Salesforce Tower',lon:-122.396917,lat:37.789775,height:326,side:1},
  {name:'Transamerica Pyramid',lon:-122.402785,lat:37.795167,height:260,side:-1}
];
function paintSkylineNames(context,camera,width,height,scale) {
  if(!showBuildings || scale<10500 || Math.abs(centerX+122.4)>.15)return;
  const occupied=[];
  context.save();
  context.font='550 10px Geist,system-ui,sans-serif';context.textBaseline='middle';
  context.lineJoin='round';context.lineWidth=.8;
  for (const place of skylineLandmarks){
    if(camera && !camera.withinDepth(place.lon,place.lat))continue;
    const elevation=(showTerrain ? landformElevation(place.lon,place.lat)||0 : 0)+place.height;
    const [x,y]=camera?camera.project(place.lon,place.lat,elevation/.3048):flatXY(place.lon,place.lat);
    if(x<6 || y<20 || x>width-6 || y>height-26)continue;
    const w=context.measureText(place.name).width;
    for(const direction of [place.side,-place.side]){
      const end=x+14*direction, start=direction>0?end+3:end-w-3;
      const rect=[start-4,y-23,start+w+4,y-7];
      if(rect[0]<5 || rect[2]>width-5 || (rect[0]<150 && rect[1]<45) ||
        occupied.some(([l,t,r,b])=>rect[0]<r && rect[2]>l && rect[1]<b && rect[3]>t))continue;
      context.strokeStyle='#9eaaa4';context.beginPath();context.moveTo(x,y);context.lineTo(x+8*direction,y-15);context.lineTo(end,y-15);context.stroke();
      context.fillStyle='#acb6b1';context.beginPath();context.arc(x,y,1.5,0,Math.PI*2);context.fill();
      context.fillStyle='#151a19e8';context.beginPath();context.roundRect(rect[0],rect[1],w+8,16,3);context.fill();
      context.textAlign='left';context.fillStyle='#d4ddd8';context.fillText(place.name,start,y-15);
      registerOrbitLabel(rect,place.lon,place.lat,elevation/.3048,'landmark',place.name);
      occupied.push(rect);break;
    }
  }
  context.restore();
}
