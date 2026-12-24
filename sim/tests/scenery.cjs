const { chromium, webkit } = require("playwright-core");
const assert = require("node:assert/strict");
const probe = `
window.checkScenery=function(mode){
  const list=[],result={mode,k,pitch,batches:[orbitAirportBatch.length,orbitCityBatch.length,orbitBridgeBatch.length]};
  function tryHit(x,y,want,id,minAlt=-Infinity,maxError=.01){
    if(x<2 || x>W-2 || y<2 || y>H-2)return false;
    const a=resolveOrbitHit(x,y);
    if(!a || a.kind!==want || id && a.id!==id || a.alt<minAlt)return false;
    const p=projectTrack(a.lon,a.lat,a.alt),e=Math.hypot(p[0]-x,p[1]-y);
    if(e>maxError)return false;
    list.push([want,a.id,Math.round(a.alt),e.toFixed(4)]);
    return true;
  }
  if(mode==='field'){
    for(const t of orbitAirportBatch){
      if(!t.building)continue;
      const p=projectTrack(t.building.cx,t.building.cy,t.upper);
      if(tryHit(...p,'building',null,0))break;
    }
    for(const t of orbitTowerFaces.slice(-100).reverse()){
      const a=t.face.center,p=projectTrack(a[0],a[1],a[2]+airfieldElevation('SFO'));
      if(tryHit(...p,'landmark','tower',2))break;
    }
    for(const [kind,source] of Object.entries(airportDetailCache.get('SFO').groups)){
      if(kind!=='runway')continue;
      for(const s of source){
        const [l,t,r,b]=s.bounds,field=airports.get('SFO'),lon=field.lon+(r+l)/2,lat=Math.atan(Math.sinh((merc(field.lat)-(t+b)/2)*radians))/radians;
        const p=projectTrack(lon,lat,airfieldElevation(field.id));
        if(tryHit(...p,'airport',field.id,1))break;
      }
    }
  }
  if(mode==='rwy'){
    const field=airport;
    for(const shape of airportDetailCache.get(field.id).groups.runway){
      const [l,t,r,b]=shape.bounds,lon=field.lon+(r+l)/2,lat=Math.atan(Math.sinh((merc(field.lat)-(t+b)/2)*radians))/radians;
      const p=projectTrack(lon,lat,airfieldElevation(field.id));
      if(tryHit(...p,'airport',field.id,1)){result.fieldAlt=airfieldElevation(field.id);break;}
    }
  }
  if(mode==='bridge'){
    for(const t of orbitBridgeBatch.slice().reverse()){
      if(t.item.type!=='face'||t.item.kind!=='road'&&t.item.kind!=='deck')continue;
      const points=t.points, x=points.reduce((s,p)=>s+p.x,0)/points.length, y=points.reduce((s,p)=>s+p.y,0)/points.length;
      if(tryHit(x,y,'bridge',null,1,3))break;
    }
  }
  if(mode==='city'){
    for(const t of orbitCityBatch.slice().reverse()){
      if(t.b.h<16)continue;
      if(tryHit(t.x,t.y-t.z*.7,'building',null,12))break;
    }
  }
  if(mode==='codes'){
    
    for(const {field,offsets:[l,t,r,b]} of orbitBaseMarks){
      if(r-l<20)continue;
      for(const side of [.5,.7,.3,.85,.15]){
      const lon=field.lon+(l+(r-l)*side)/k,lat=Math.atan(Math.sinh((merc(field.lat)-(t+b)/(2*k))*radians))/radians,p=projectTrack(lon,lat,0);
      if(p[0]<1||p[0]>=W||p[1]<1||p[1]>=H)continue;
      const a=resolveOrbitHit(...p);
      if(a?.kind==='airport' && a.id===field.id && a.lon===field.lon && a.lat===field.lat){list.push(['airport label',a.id]);break;}
      }
      if(list.length)break;
    }
  }
  if(mode==='terrain'){
    const {width,height}=landformCanvas;
    for(let i=0;i<landformDepth.length;i+=67){
      if(!Number.isFinite(landformDepth[i]))continue;
      const x=(i%width+.45)*W/width,y=(Math.floor(i/width)+.45)*H/height;
      if(tryHit(x,y,'terrain',null,35))break;
    }
  }
  if(mode==='hill'){
    const place=cityViews.get('twin-peaks');
    const metres=landformElevation(place.lon,place.lat);
    const [x,y]=projectTrack(place.lon,place.lat,metres/.3048);
    const mask=projectLandMask(-122.53,merc(37.85),1000,1000,320,240);
    const onLand=(lon,lat)=>orbitPathContext.isPointInPath(mask,(lon+122.53)*1000,(merc(37.85)-merc(lat))*1000,'evenodd');
    const centered=Math.hypot(x-W/2,y-H/2)<1;
    if(metres>250 && centered && !onLand(-122.2588,37.8031) && !onLand(-122.2778,37.7927)
      && onLand(-122.2728,37.8052) && onLand(-122.364,37.8105))list.push(['hill camera and shoreline',metres]);
  }
  return {...result,hits:list};
};
`;
(async () => {
  const engine = process.argv.includes("webkit") ? webkit : chromium;
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 950 },
    });
    await page.route("**/openflightpath.html*", async (route) => {
      const res = await route.fetch(),
        html = await res.text(),
        mark = "    $('play').disabled=false;";
      await route.fulfill({
        response: res,
        body: html.replace(mark, probe + mark),
      });
    });
    for (const [mode, query] of [
      ["field", "view=surface&airport=SFO&dimension=3&landmark=tower&t=3600"],
      ["rwy", "view=surface&airport=LVK&dimension=3&pitch=55&t=3600"],
      ["bridge", "view=bay-bridge&t=4000"],
      ["city", "view=sf&t=3500"],
      ["codes", "view=region&airport=SFO&dimension=3&pitch=55&yaw=40&t=3500"],
      ["terrain", "view=airport&airport=SFO&dimension=3&pitch=65&t=3651"],
      ["hill", "view=twin-peaks"],
    ]) {
      await page.goto(process.env.FLIGHTPATH_URL + "?" + query);
      await page.waitForFunction(() => window.checkScenery);
      await page.waitForFunction(
        (mode) =>
          window.checkScenery(mode).hits.length > (mode === "field" ? 1 : 0),
        mode,
      );
      const o = await page.evaluate((mode) => window.checkScenery(mode), mode);
      console.log(JSON.stringify(o));
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
