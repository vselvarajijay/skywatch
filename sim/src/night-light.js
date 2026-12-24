// Sensor pixels are centered in a north-up Web Mercator raster.
const nightPixels=Uint8Array.from(atob(data.nightRadiance.values),c=>c.charCodeAt(0));
const nightGrid=(()=>{
  const {width,height,bounds:[west,south,east,north]}=data.nightRadiance;
  return {width,height,west,top:merc(north),cols:width/(east-west),rows:height/(merc(north)-merc(south))};
})();
function nightRadiance(lon,lat) {
  const g=nightGrid,u=(lon-g.west)*g.cols-.5,v=(g.top-merc(lat))*g.rows-.5;
  if(u<-.5||u>=g.width-.5||v<-.5||v>=g.height-.5)return 0;
  const x=clamp(u,0,g.width-1),y=clamp(v,0,g.height-1);
  const i=Math.floor(x),j=Math.floor(y),ix=Math.min(i+1,g.width-1),jy=Math.min(j+1,g.height-1);
  const fx=x-i,fy=y-j;
  const top=nightPixels[j*g.width+i]*(1-fx)+nightPixels[j*g.width+ix]*fx;
  const bottom=nightPixels[jy*g.width+i]*(1-fx)+nightPixels[jy*g.width+ix]*fx;
  return ((1-fy)*top+fy*bottom)/255;
}
function syncNightControls() {
  $('night').checked=nightLights;
  $('night-intensity').value=Math.round(nightIntensity*100);
  $('night-level').textContent=Math.round(nightIntensity*100)+'%';
  $('night-options').hidden=!nightLights;
  $('night-credit').hidden=!nightLights;
  $('lighting').setAttribute('aria-pressed',String(nightLights));
  $('lighting').setAttribute('aria-label',nightLights?'Return to recorded daylight':'Preview city night lights');
  $('lighting').title=nightLights?'Return to recorded daylight':'Preview city night lights';
  root.dataset.light=nightLights?'night':'day';
}
function setNightLights(enabled) {
  nightLights=enabled;syncNightControls();draw();save();
}
$('night').addEventListener('change',()=>setNightLights($('night').checked));
$('lighting').addEventListener('click',()=>setNightLights(!nightLights));
$('night-intensity').addEventListener('input',()=>{
  nightIntensity=clamp(Number($('night-intensity').value)/100,0,1);syncNightControls();draw();
});
$('night-intensity').addEventListener('change',save);
$('night-notice').textContent=data.nightRadiance.notice;
