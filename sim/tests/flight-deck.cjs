const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');

const probe=`
window.flightDeckTest={
  camera(at=time){
    const point=selectedFlightAt(at,trafficPositionsAt(at,false,selected).get(selected));
    return makeFlightViewCamera(point,'cockpit',W,H,at,false,false,flightLook);
  },
  approach(at){
    const camera=this.camera(at),a=flightApproachAt(camera.target.lon,camera.target.lat,camera.target.alt,camera.course);
    return a && {runway:a.runway.field.id+a.runway.label,nm:a.before/1852,glide:a.glide,across:a.across};
  },
  state:()=>({mode:flightViewMode,panel:flightInstrumentStyle,path:showFlightPath,look:{...flightLook},playing,
    immersive:flightImmersive,renderer:flightSceneryGpu.status}),
  // The rolled display and the level scenery must agree on every point.
  registration(){
    const camera=this.camera(),display=flightDisplayCamera(camera);let worst=0,count=0;
    for(let bearing=-24;bearing<=24;bearing+=8)for(const drop of [200,900,2500]){
      const h=(camera.heading+bearing)*radians,d=7000/flightViewMetresPerDegree;
      const lon=camera.lon+Math.sin(h)*d/Math.cos(camera.lat*radians),lat=camera.lat+Math.cos(h)*d;
      const level=camera.project(lon,lat,camera.alt-drop),seen=display.project(lon,lat,camera.alt-drop);
      if(!level || !seen)continue;
      const back=display.scenePoint(seen.x,seen.y);count++;
      worst=Math.max(worst,Math.hypot(back.x-level.x,back.y-level.y));
    }
    return {roll:camera.roll,worst,count};
  },
  // Every report must still be on the interpolated path.
  smoothing(){
    const points=selectedFlightAt(time,trafficPositionsAt(time,false,selected).get(selected)).segment.points;let worst=0;
    for(let i=1;i+2<points.length;i++){
      const p=flightViewSmoothPosition(points,points[i][0]+1e-4);
      if(p)worst=Math.max(worst,Math.hypot(p.lat-points[i][1]/1e4,p.lon-points[i][2]/1e4)*111320);
    }
    return worst;
  },
  aerial(){
    const read=()=>{draw();return back.getImageData(0,Math.round(base.height*.55),base.width,Math.round(base.height*.2)).data;};
    const on=read();iadImageryOn=false;const off=read();iadImageryOn=true;draw();
    let sum=0;for(let i=0;i<on.length;i+=4)sum+=Math.abs(on[i]-off[i]);
    return sum/(on.length/4);
  },
  baro:()=>flightAirAt({lon:-122.375,lat:37.619},time).baro,
  picture(){flightSceneKey='';draw();const d=back.getImageData(0,0,base.width,base.height).data;
    let sum=0;const seen=new Set();
    for(let i=0;i<d.length;i+=404){seen.add(d[i]>>3<<10|d[i+1]>>3<<5|d[i+2]>>3);sum+=d[i]+d[i+1]+d[i+2];}
    return {colors:seen.size,mean:sum/(d.length/404)/3};}
};
`;

async function check(engine,width,options={}){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    if(options.noWebgl)await page.addInitScript(()=>{
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...rest){return kind==='webgl2'?null:original.call(this,kind,...rest);};
    });
    await page.route('**/openflightpath.html*',async route=>{
      const response=await route.fetch(),ready="    $('play').disabled=false;",html=await response.text();
      assert(html.includes(ready));
      await route.fulfill({response,body:html.replace(ready,probe+ready)});
    });
    const go=async query=>{
      await page.goto(process.env.FLIGHTPATH_URL+'?'+query);
      await page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    };
    const call=(name,...args)=>page.evaluate(([name,args])=>window.flightDeckTest[name](...args),[name,args]);

    await go('view=surface&airport=SFO&track=3c6703&t=2011&camera=cockpit&speed=1');
    if(options.noWebgl)assert.notEqual((await call('state')).renderer,'gpu');
    const picture=await call('picture');
    assert(picture.colors>60 && picture.mean>40 && picture.mean<225,'the windshield holds a varied, exposed picture '+JSON.stringify(picture));
    const baro=await call('baro');
    assert(baro>330 && baro<400,'30.32 inHg places aircraft about 370 ft above pressure altitude');
    // An independent check: a stabilized arrival should sit near three degrees.
    for(const at of [1950,1980,2011,2040]){
      const a=await call('approach',at);
      assert.equal(a.runway,'SFO28L');
      assert(Math.abs(a.glide-3)<.4,`${a.glide.toFixed(2)}° at ${a.nm.toFixed(1)} NM`);
      assert(Math.abs(a.across)<120,'aligned with the runway');
    }
    assert(await call('smoothing')<1,'interpolation passes through the reports');

    const world=page.locator('#bf-flight-world'),box=await world.boundingBox();
    const x=box.x+box.width*.5,y=box.y+box.height*.72;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-60,y,{steps:4});await page.mouse.up();
    const looked=await call('state');
    assert(looked.look.yaw>2,'dragging turns the view');
    assert.equal(looked.mode,'cockpit','a drag never selects traffic');
    await page.locator('#bf-tool-center').click();
    assert.equal((await call('state')).look.yaw,0);

    await page.locator('#bf-tool-panel').click();
    assert.equal((await call('state')).panel,'deck');
    await page.locator('#bf-flight-world').hover();
    await page.evaluate(()=>document.activeElement.blur());
    await page.keyboard.press('i');assert.equal((await call('state')).panel,'hud');
    await page.keyboard.press('p');assert.equal((await call('state')).path,false);
    await page.keyboard.press('v');assert.equal((await call('state')).mode,'chase');
    await page.keyboard.press('v');assert.equal((await call('state')).mode,'cockpit');
    await page.keyboard.press(' ');assert.equal((await call('state')).playing,true);
    await page.keyboard.press(' ');assert.equal((await call('state')).playing,false);
    await page.locator('#bf-tool-immersive').click();
    await page.waitForFunction(()=>document.querySelector('.at-stage').getBoundingClientRect().height>=window.innerHeight-1);
    await page.locator('#bf-tool-immersive').click();
    assert.equal((await call('state')).immersive,false);

    await go('view=surface&airport=SFO&t=2555&track=0d0b04&camera=cockpit');
    const banked=await call('registration');
    assert(Math.abs(Math.abs(banked.roll)-24)<=1.5,'the outside view banks with the aircraft');
    assert(banked.count>8 && banked.worst<.01,'traffic and scenery stay registered in a bank');

    await go('recording=fog&severity=dense&airport=SFO&view=surface&track=a2e014&t=3560&camera=cockpit&speed=1');
    assert.equal(await call('baro'),0,'estimated sea-level altitude is not corrected twice');
    const fogged=await call('approach',3560);
    assert.equal(fogged.runway,'SFO28R');
    assert(Math.abs(fogged.glide-3)<.4);

    await go('airport=IAD&view=surface&track=0acaaa&t=2835&camera=cockpit&speed=1');
    assert.equal(await call('baro'),0,'Dulles altitude is already estimated MSL');
    for(const at of [2790,2820]){
      const a=await call('approach',at);
      assert.equal(a.runway,'IAD19C');
      assert(Math.abs(a.glide-3)<.4,`${a.glide.toFixed(2)}° at Dulles`);
    }
    // The survey photograph changes the picture and follows its map control.
    if((await call('state')).renderer==='gpu')assert(await call('aerial')>4,'aerial ground is drawn');
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,options.noWebgl?'without WebGL':'','flight deck, approach geometry, head movement and bank passed');
  }finally{await browser.close();}
}
(async()=>{await Promise.all([check(chromium,1440),check(webkit,1280),check(chromium,1440,{noWebgl:true})]);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
