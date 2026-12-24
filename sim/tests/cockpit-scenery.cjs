const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');

// Capture the actual scenery canvas at a fixed replay time. Omitting one
// model in the second draw isolates the pixels it contributes after occlusion.
const probe=`
let lastCityVersion=-1;
const renderScenery=paintFlightViewScenery;
paintFlightViewScenery=(...args)=>{
  lastCityVersion=cityStructures.version;
  return renderScenery(...args);
};
window.cockpitSceneryTest={
  loaded:()=>({overview:cityStructures.overview.size,tiles:cityStructures.detail.size,
    version:cityStructures.version,painted:lastCityVersion,time}),
  difference(layer){
    const city=collectFlightCityBuildings,bridge=collectFlightBridges,tower=addFlightAirportTower;
    const refresh=()=>{flightSceneKey='';draw();return back.getImageData(0,0,base.width,base.height).data;};
    try{
      // Compare two readback frames. WebKit can rasterize an antialiased
      // edge differently on the first readback following a layer change.
      refresh();
      const full=refresh();
      if(layer==='city')collectFlightCityBuildings=()=>{};
      if(layer==='bridge')collectFlightBridges=()=>{};
      if(layer==='tower')addFlightAirportTower=()=>{};
      const other=refresh();let changed=0;
      for(let i=0;i<other.length;i+=4){
        if(full[i]!==other[i] || full[i+1]!==other[i+1] || full[i+2]!==other[i+2])changed++;
      }
      return changed;
    }finally{
      collectFlightCityBuildings=city;collectFlightBridges=bridge;addFlightAirportTower=tower;flightSceneKey='';draw();
    }
  },
  geometry(){
    const panel=document.createElement('canvas');panel.width=panel.height=100;
    const ctx=panel.getContext('2d'), camera={near:1,focal:50};
    const layer=flightViewLandscape,oldDepth=layer.depth;
    layer.depth=null;
    function quad(z,half){return [[-1,-1],[-1,1],[1,1],[1,-1]].map(([x,y])=>({x:x*half,y:y*half,z}));}
    function rgba(x,y){return Array.from(ctx.getImageData(x,y,1,1).data);}
    try{
      const s=createFlightStructureScene(ctx,camera,100,100);
      s.face(quad(20,18),'#f00');
      s.polygon([quad(10,7),quad(10,2)],'#0f0');
      s.face(quad(-1,10),'#00f');
      s.paint();
      const order=rgba(50,50)[0]===255 && rgba(67,50)[1]===255;
      const holes=!s.occluded(50,50,15) && s.occluded(50,50,30);
      const nearer=!s.occluded(67,50,7) && s.occluded(67,50,15);
      const wall=createFlightStructureScene(ctx,camera,100,100);
      wall.face([{x:0,y:0,z:-2},{x:.5,y:1,z:3},{x:-.5,y:1,z:3}],'#fff');
      wall.paint();
      const clipped=rgba(50,21)[0]===255 && rgba(50,21)[1]===255;
      const drawingWidth=layer.screenWidth,drawingHeight=layer.screenHeight;
      try{
        layer.screenWidth=100;layer.screenHeight=100;
        layer.depth=new Float32Array(layer.width*layer.height);
        for(let y=0;y<layer.height;y++)layer.depth.fill(Infinity,y*layer.width+Math.floor(layer.width/2),(y+1)*layer.width);
        ctx.clearRect(0,0,100,100);
        const ridge=createFlightStructureScene(ctx,camera,100,100);
        ridge.face(quad(500,360),'#fff');ridge.paint();
        const terrain=rgba(30,50)[3]===0 && rgba(70,50)[3]===255;
        return {order,holes,nearer,clipped,terrain};
      }finally{layer.screenWidth=drawingWidth;layer.screenHeight=drawingHeight;}
    }finally{layer.depth=oldDepth;}
  }
};
`;

async function check(engine,width){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:840},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/openflightpath.html*',async route=>{
      const response=await route.fetch(),start='    const query=new URLSearchParams(window.location.search);';
      const html=await response.text();
      assert(html.includes(start));
      await route.fulfill({response,body:html.replace(start,probe+start)});
    });
    const el=id=>page.locator('#bf-'+id);
    async function go(track,t,extra=''){
      await page.goto(process.env.FLIGHTPATH_URL+'?view=surface&airport=SFO&camera=cockpit&speed=1&track='+track+'&t='+t+extra,
        {waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    }
    const difference=layer=>page.evaluate(layer=>window.cockpitSceneryTest.difference(layer),layer);
    await go('a8d8bb',10148);
    const geometry=await page.evaluate(()=>window.cockpitSceneryTest.geometry());
    assert.deepEqual(geometry,{order:true,holes:true,nearer:true,clipped:true,terrain:true});
    assert(await difference('bridge')>40,'Golden Gate in the windshield');
    await el('layer-menu').locator('summary').click();
    await el('bridges').uncheck();
    assert.equal(await difference('bridge'),0);
    await go('a2ca97',6913,'&night=1');
    assert(await difference('bridge')>80,'lit Bay Bridge');
    await go('a3e52b',2961);
    assert(await difference('tower')>50,'SFO tower on taxi');
    await el('camera-mode').selectOption('chase');
    assert(await difference('tower')>25,'tower from chase camera');

    // Hold detail requests so the embedded skyline has to stand on its own.
    // Releasing them while paused must invalidate the perspective scenery.
    let release;
    const gate=new Promise(resolve=>release=resolve);
    await page.route('**/city-buildings/*.js',async route=>{await gate;await route.continue();});
    try{
      await go('a8d252',8190);
      await page.waitForFunction(()=>{
        const s=window.cockpitSceneryTest.loaded();
        return s.overview>0 && s.painted===s.version;
      });
      assert.equal((await page.evaluate(()=>window.cockpitSceneryTest.loaded())).tiles,0);
      assert(await difference('city')>100,'embedded downtown skyline');
      release();
      await page.waitForFunction(()=>{
        const s=window.cockpitSceneryTest.loaded();
        return s.tiles>0 && s.painted===s.version;
      });
      assert.equal((await page.evaluate(()=>window.cockpitSceneryTest.loaded())).time,8190);
      assert(await difference('city')>100,'downtown footprints after tile arrival');
      await el('layer-menu').locator('summary').click();
      await el('buildings').uncheck();
      assert.equal(await difference('city'),0);
    }finally{release();}
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'cockpit and chase landmarks, layer controls, clipping, and paused tile refresh passed');
  }finally{await browser.close();}
}
(async()=>{await check(chromium,1440);await check(webkit,390);})().catch(e=>{console.error(e);process.exitCode=1;});
