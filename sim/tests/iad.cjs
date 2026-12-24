const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');

// Isolate the selected vehicle without its ring and label. The first draw
// checks the actual follow camera. A common side projection compares shapes.
const loungeProbe=`
window.iadMakeCamera=make3DView;
window.iadTerrainProfile=()=>{
  const lon=-77.45283,lat=38.95154,scale=500000,w=160,h=100;
  const surface=document.createElement('canvas');surface.width=w;surface.height=h;
  const pen=surface.getContext('2d',{willReadFrequently:true});
  const saved=[centerX,centerY];
  try{
    centerX=lon;centerY=merc(lat);
    const camera=make3DView(w,h,scale,lon,centerY,90,0,landformElevation(lon,lat)/.3048);
    paintLandform(pen,camera,w,h,scale);
    // At 90 degrees, distant terrain can only extend the silhouette upwards
    // from the first visible surface. Space under its near edge stays empty.
    const nearLat=Math.atan(Math.sinh((centerY-camera.clipDepth/scale)*radians))/radians;
    const nearHeight=landformElevation(lon,nearLat)/.3048;
    const [,edgeY]=camera.project(lon,nearLat,nearHeight);
    const pixels=pen.getImageData(w/2,0,1,h).data;
    const rows=Array.from({length:h},(_,i)=>i).filter(i=>pixels[4*i+3]>0);
    return {edgeY,last:rows.at(-1)};
  }finally{
    [centerX,centerY]=saved;baseKey='';draw();
  }
};
window.iadLoungeSample=()=>{
  const vehicle=iadLounges.positions(time).find(p=>p.id===iadSelectedLounge);
  if(!vehicle)return null;
  function measure(width,height,unit,project,scale,scanRow=-1){
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const pen=canvas.getContext('2d');
    paintIadLounge(pen,unit,project,scale,false);
    const pixels=pen.getImageData(0,0,width,height).data;
    let x0=width,y0=height,x1=-1,y1=-1,area=0,spans=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]<128)continue;
      const x=i/4%width,y=Math.floor(i/4/width);
      x0=Math.min(x0,x);x1=Math.max(x1,x);
      y0=Math.min(y0,y);y1=Math.max(y1,y);
      if(y===scanRow && (x===0 || pixels[i-1]<128))spans++;
      area++;
    }
    return {x0,y0,x1,y1,area,spans,width:x1-x0+1,height:y1-y0+1};
  }
  const lonM=111320*Math.cos(vehicle.lat*Math.PI/180);
  const side=(lon,lat,h=0)=>[160+(lon-vehicle.lon)*lonM*12,140-h*12];
  return {
    map:measure(W,H,vehicle,iadMetres,k/iadMetresPerDegree),viewport:[W,H],
    side:measure(320,160,{...vehicle,bodyHeading:90,heading:90},side,12,140-6*12),
    location:[vehicle.lon,vehicle.lat]
  };
};
window.iadCockpitLayers=()=>{
  const toggle=$('iad-buses');
  const snapshot=checked=>{
    toggle.checked=checked;toggle.dispatchEvent(new Event('change'));
    const image=flightInk.getImageData(0,0,flightWorld.width,flightWorld.height);
    return {pixels:new Uint32Array(image.data.buffer),contacts:flightContacts.map(c=>c.point.segment.id)};
  };
  const off=snapshot(false),on=snapshot(true);
  let changed=0;
  for(let i=0;i<on.pixels.length;i++)if(on.pixels[i]!==off.pixels[i])changed++;
  return {mode:flightViewMode,changed,on:on.contacts,off:off.contacts};
};
`;

// Paint a two-tone surface divided by the airport's meridian. Its projected
// color and extent can be checked without depending on the aerial imagery.
function checkElevatedPlane(){
  const canvas=document.createElement('canvas'),w=canvas.width=240,h=canvas.height=150;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const lon=-77.456,lat=38.944,rad=Math.PI/180,fieldFt=313;
  const north=Math.asinh(Math.tan(lat*rad))/rad;
  for(const tilt of [73,85,90])for(const yaw of [0,61]){
    for(const referenceFt of [0,fieldFt])for(const scale of [22000,100000]){
      ctx.clearRect(0,0,w,h);
      const camera=window.iadMakeCamera(w,h,scale,lon,north,tilt,yaw,referenceFt);
      camera.drawPlane(ctx,1,(pen,frame)=>{
        const [meridian]=frame.xy(lon,lat);
        pen.fillStyle='#ff0000';pen.fillRect(0,0,frame.width,frame.height);
        pen.fillStyle='#00ff00';pen.fillRect(meridian,0,frame.width-meridian,frame.height);
      },fieldFt,lat);
      const pixels=ctx.getImageData(0,0,w,h).data;
      if(tilt===90){
        if(pixels.some(Boolean))throw Error('An edge-on apron acquired visible area');
        continue;
      }
      const [cx,cy]=camera.project(lon,lat,fieldFt);
      for(let y=3;y<h;y+=7)for(let x=3;x<w;x+=11){
        const forward=(cy-y-.5)/Math.cos(tilt*rad);
        if(Math.abs(forward)>camera.clipDepth-2/Math.cos(tilt*rad))continue;
        const east=(x+.5-cx)*Math.cos(yaw*rad)+forward*Math.sin(yaw*rad);
        if(Math.abs(east)<8)continue;
        const i=(y*w+x)*4;
        if(pixels[i+3]!==255 || pixels[i+(east>0?1:0)]<245){
          throw Error('Missing or misplaced elevated ground at '+JSON.stringify({x,y,tilt,yaw,referenceFt,scale}));
        }
      }
    }
  }
}

async function check(engine,width){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/openflightpath.html*',async route=>{
      const response=await route.fetch(),entry="    $('play').disabled=false;";
      const html=await response.text();
      assert(html.includes(entry));
      await route.fulfill({response,body:html.replace(entry,loungeProbe+entry)});
    });
    const el=id=>page.locator('#bf-'+id);
    const url=process.env.FLIGHTPATH_URL;
    const ready=()=>page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    await page.goto(url+'?airport=IAD&view=surface&t=2510');await ready();
    await page.evaluate(checkElevatedPlane);
    const profile=await page.evaluate(()=>window.iadTerrainProfile());
    assert(profile.edgeY>10 && profile.edgeY<85,'near terrain edge is in frame');
    assert(Math.abs(profile.last-profile.edgeY)<3,'terrain ends at the surveyed near edge in profile');
    assert.equal(await el('field-id').textContent(),'IAD');
    assert.match(await el('clock-zone').textContent(),/EST/);
    assert.match(await el('wx-time').textContent(),/KIAD.*EST/);
    assert.match(await el('surface-summary').textContent(),/6 identified vehicles/);
    assert.equal(await el('iad-services').locator('button').count(),2);
    await el('extent').selectOption('iad-terminal');
    await el('iad-services').locator('button').first().click();
    assert(await el('iad-lounge-detail').isVisible());
    const status=()=>el('iad-lounge-state').textContent();
    const before=await status();
    await page.waitForTimeout(200);
    assert.equal(await status(),before);
    const seek=val=>el('time').evaluate((r,v)=>{r.value=String(v);r.dispatchEvent(new Event('input'));},val);
    let changed=false;
    for(const t of [2550,2600,2680,2800,3000]){
      await seek(t);
      if(await status()!==before){changed=true;break;}
    }
    assert(changed,'seeking moves the selected mobile lounge on its schedule');
    await el('layer-menu').locator('summary').click();
    await el('iad-buses').uncheck();
    assert(!(await el('iad-lounge-detail').isVisible()));
    await el('iad-buses').check();await el('layer-menu').locator('summary').click();
    await el('2d').click();assert.equal(await el('2d').getAttribute('aria-pressed'),'true');
    await el('3d').click();assert.equal(await el('3d').getAttribute('aria-pressed'),'true');
    const sample=()=>page.evaluate(()=>window.iadLoungeSample());
    async function openVehicle(id){
      await page.goto(url+'?airport=IAD&view=surface&t=2510&lounge='+id);await ready();
      assert(await el('iad-lounge-detail').isVisible());
      const result=await sample();
      assert(result,'deep link selects '+id);
      const {map,viewport}=result;
      assert(map.width>=Math.min(155,viewport[0]*.32) && map.height>24,
        id+' is large enough to inspect');
      assert(map.x0>=0 && map.x1<viewport[0] && map.y0>=0 && map.y1<viewport[1],
        'entire selected vehicle fits the camera');
      return result;
    }
    const lounge=await openVehicle('lounge-1');
    assert.equal(await el('iad-services').locator('button[aria-pressed="true"]').count(),1);
    assert.equal(await el('iad-planemate').getAttribute('aria-pressed'),'false');
    await el('iad-planemate').click();
    assert.match(await el('iad-lounge-name').textContent(),/plane.mate/i);
    assert.equal(await el('iad-planemate').getAttribute('aria-pressed'),'true');
    assert.equal(await el('iad-services').locator('button[aria-pressed="true"]').count(),0);
    const mate=await openVehicle('plane-mate');
    assert(mate.side.area && lounge.side.area);
    assert.equal(lounge.side.spans,0,'original lounge has a low, uninterrupted roof');
    assert.equal(mate.side.spans,2,'two separate Plane-Mate lift housings rise above the cabin');
    await seek(7000);
    assert.deepEqual((await sample()).location,mate.location,'parked Plane-Mate stays in place');
    await page.goto(url+'?airport=IAD&view=surface&track=a12735&t=9742&camera=cockpit');await ready();
    const cockpit=await page.evaluate(()=>window.iadCockpitLayers());
    assert.equal(cockpit.mode,'cockpit');
    assert(cockpit.changed>200,'a mobile lounge is visible from UAL1567 on the apron');
    assert.deepEqual(cockpit.on,cockpit.off,'simulated ground scenery leaves recorded aircraft contacts intact');
    await page.goto(url+'?airport=IAD&view=surface&t=2510&track=a2c643');await ready();
    assert.match(await el('detail-kind').innerText(),/vehicle/i);
    assert.match(await el('detail-id').innerText(),/Y270/);
    assert(!(await el('camera-options').isVisible()));
    await el('airport').selectOption('SFO');await page.waitForURL(/airport=SFO/);await ready();
    assert.match(await el('clock-zone').textContent(),/PST/);
    assert(!(await el('iad-transit').isVisible()));
    assert.deepEqual(errors,[]);console.log(engine.name(),width,'Dulles ground coverage, terrain profile, vehicles and airport switching passed');
  }finally{await browser.close();}
}
(async()=>{await check(chromium,1440);await check(webkit,390);})().catch(e=>{console.error(e);process.exitCode=1;});
