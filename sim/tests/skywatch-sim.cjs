// Skywatch Sim: three painted views, the forecast controls, the map, and the hand-over to another flight.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1100,height:760}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
    const home=new URL('index.html',process.env.FLIGHTPATH_URL).href;
    await page.goto(home+'?play=0&flight=acfc6b&t=7980');
    await page.waitForSelector('body[data-painted]',{timeout:90000});
    const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    // Pixels near the brand pink in each view: the predicted positions have to be there.
    const pink=id=>page.evaluate(id=>{
      const c=document.getElementById(id),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;
      for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-255)<12 && Math.abs(d[i+1]-138)<16 && Math.abs(d[i+2]-203)<16)n++;
      return n;
    },id);
    for(const id of ['map','cockpit','chase'])assert(await pink(id)>20,id+' shows no predicted position');
    assert.equal(await page.textContent('#callsign'),'SKW6007');
    const scores=await page.$$eval('#scores li',list=>list.map(li=>li.className));
    assert.deepEqual(scores.slice(0,2),['hit','miss']);

    // Playback moves the clock at the chosen speed and stops on pause.
    await page.click('#rate button:nth-child(3)');await page.click('#play');await page.waitForTimeout(2500);await page.click('#play');
    const after=await page.evaluate(()=>skywatch.time);
    assert(after>7985 && after<8060,'clock at '+after);
    await page.click('#back');await settle();
    assert(Math.abs(await page.evaluate(()=>skywatch.time)-after+30)<1);

    // The map becomes the large view, zooms, pans and can be sent back to the flight.
    await page.click('[data-view=map] .name');
    assert.equal(await page.getAttribute('#stage','data-main'),'map');
    const box=await (await page.$('#map')).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.wheel(0,-240);await settle();
    await page.mouse.down();await page.mouse.move(x+90,y+40,{steps:4});await page.mouse.up();await settle();
    assert(await page.isVisible('#recentre'));
    await page.click('#recentre');assert(!await page.isVisible('#recentre'));

    // Any aircraft in the air can be chosen, by menu or on the map.
    const other=await page.$eval('#flight',s=>[...s.options].find(o=>/^[0-9a-f]{6}$/.test(o.value) && o.value!=='acfc6b').value);
    await page.selectOption('#flight',other);await settle();
    assert.equal(await page.evaluate(()=>skywatch.flight),other);
    for(const n of [1,2,3,4]){await page.click(`#ahead button:nth-child(${n})`);await settle();}

    // Comparing adds the older weights' positions to all three views and their results to the strip.
    await page.selectOption('#flight','scene3');await settle();
    const violet=id=>page.evaluate(id=>{
      const c=document.getElementById(id),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;
      for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-164)<12 && Math.abs(d[i+1]-140)<12 && Math.abs(d[i+2]-255)<12)n++;
      return n;
    },id);
    assert.equal(await violet('map'),0);
    await page.click('#compare');await page.waitForSelector('#compare[aria-pressed=true]');await settle();
    for(const id of ['map','cockpit','chase'])assert(await violet(id)>10,id+' shows no step 2,000 position');
    assert.match(await page.textContent('#scores li:first-child small'),/nm/);
    await page.click('#compare');await settle();
    assert.equal(await violet('map'),0);

    // Every starting point has a forecast, and the ends of the recording paint.
    for(let i=0;i<6;i++){
      await page.selectOption('#flight','scene'+i);await settle();
      assert(await pink('map')>20,'scene '+i+' shows no forecast');
    }
    for(const t of [0,10799]){await page.evaluate(t=>skywatch.seek(t),t);await settle();}
    assert.deepEqual(errors,[]);
    console.log('Skywatch Sim passed');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
