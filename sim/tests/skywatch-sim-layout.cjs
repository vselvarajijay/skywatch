// Skywatch Sim: resizing, swapping and rearranging the three views.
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
    await page.goto(home+'?play=0&flight=acfc6b&t=7980&view=map');
    await page.waitForSelector('body[data-painted]',{timeout:90000});
    const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    // The views can be resized, swapped and rearranged; the page remembers it, and one button undoes it.
    const rect=async s=>(await page.$(s)).boundingBox();
    const drag=async(s,dx,dy)=>{const r=await rect(s),x=r.x+r.width/2,y=r.y+r.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:5});await page.mouse.up();await settle();};
    const [map0,small0]=[await rect('#map'),await rect('[data-slot=a]')];
    await drag('#bar-main',-150,0);
    assert(Math.abs((await rect('#map')).width-map0.width+150)<4,'the large view did not follow the bar');
    await drag('#bar-small',0,60);
    assert(Math.abs((await rect('[data-slot=a]')).height-small0.height-60)<4,'the small view did not follow the bar');
    await drag('#bar-height',0,100);
    assert(Math.abs((await rect('#map')).height-map0.height-100)<4,'the views did not get taller');
    const [from,onto]=[await rect('[data-view=cockpit] .name'),await rect('#map')];
    await page.mouse.move(from.x+20,from.y+15);await page.mouse.down();await page.mouse.move(onto.x+200,onto.y+200,{steps:5});await page.mouse.up();await settle();
    assert.equal(await page.getAttribute('#stage','data-main'),'cockpit');
    for(const n of ['right','top','columns']){
      await page.click(`[data-layout=${n}]:is(button)`);await settle();
      const boxes=await Promise.all(['map','cockpit','chase'].map(n=>rect(`[data-view=${n}]`)));
      boxes.forEach((a,i)=>boxes.slice(i+1).forEach(b=>assert(a.x+a.width<=b.x+1||b.x+b.width<=a.x+1||a.y+a.height<=b.y+1||b.y+b.height<=a.y+1,n+': views overlap')));
      const before=(await rect('[data-slot=m]'));
      await drag('#bar-main',n==='top'?0:40,n==='top'?40:0);
      const now=await rect('[data-slot=m]'),grew=n==='top'?now.height-before.height:now.width-before.width;
      assert(Math.abs(grew-(n==='right'?-40:40))<4,n+': the bar moved the large view by '+grew);
    }
    await page.goto(home+'?play=0&flight=acfc6b&t=7980');await page.waitForSelector('body[data-painted]',{timeout:90000});
    assert.equal(await page.getAttribute('#stage','data-layout'),'columns');
    assert.equal(await page.getAttribute('#stage','data-main'),'cockpit');
    await page.click('#reset');await settle();
    assert.equal(await page.getAttribute('#stage','data-main'),'chase');
    assert(!await page.isVisible('#reset'));

    // A view can be hidden and brought back; the rest fill the space, and the last one stays.
    const area=await rect('#stage');
    await page.click('[data-view=chase] .hide');await settle();
    assert.equal(await page.getAttribute('#stage','data-main'),'map');
    const [one,two]=[await rect('[data-view=map]'),await rect('[data-view=cockpit]')];
    assert(Math.abs(one.width+two.width+12-area.width)<3 && Math.abs(two.height-area.height)<3,'two views do not fill the space');
    await drag('#bar-main',-80,0);
    assert(Math.abs((await rect('[data-view=map]')).width-one.width+80)<4,'the bar between two views does not follow');
    await page.click('[data-show=cockpit]');await settle();
    const only=await rect('[data-view=map]');
    assert(Math.abs(only.width-area.width)<3 && Math.abs(only.height-area.height)<3,'one view does not fill the space');
    assert(await page.isDisabled('[data-show=map]'));
    await page.click('[data-show=chase]');await page.click('[data-show=cockpit]');await settle();
    for(const n of ['map','cockpit','chase'])assert(await page.isVisible('#'+n),n+' did not come back');
    assert.deepEqual(errors,[]);
    console.log('Skywatch Sim layout passed');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
