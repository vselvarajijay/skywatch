const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');

// Sample identical locations on each canvas. Fractional CSS widths may smooth
// the second basemap slightly when its common source is copied at native DPR.
async function sample(panes,layer){
  return panes.locator(layer).evaluateAll(canvases=>canvases.map(canvas=>{
    const {width,height}=canvas,p=canvas.getContext('2d').getImageData(0,0,width,height).data;
    const result=[];
    for(let y=2;y<height;y+=5)for(let x=2;x<width;x+=5){
      const i=(y*width+x)*4;
      result.push(p[i]*.2126+p[i+1]*.7152+p[i+2]*.0722+p[i+3]);
    }
    return result;
  }));
}

function difference(a,b){
  assert.equal(a.length,b.length);
  return a.reduce((sum,value,i)=>sum+Math.abs(value-b[i]),0)/a.length;
}

async function check(engine,width){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const seek=seconds=>page.locator('.fc-seek').evaluate((input,sec)=>{
      input.value=sec;input.dispatchEvent(new Event('input',{bubbles:true}));
    },seconds);
    await page.goto(process.env.FLIGHTPATH_URL+'?recording=fog&compare=clear&airport=SFO&t=2220');
    const panes=page.locator('.fc-pane');
    await page.waitForFunction(()=>document.querySelectorAll('.fc-count').length===2 &&
      [...document.querySelectorAll('.fc-count')].every(el=>el.textContent));
    assert.deepEqual(await panes.locator('.fc-date').allTextContents(),['November 9, 2026','June 23, 2025']);
    assert.deepEqual(await panes.locator('.fc-reading strong').allTextContents(),['<¼ mi','10 mi']);
    const scans=await panes.locator('.fc-scan').allTextContents();
    assert.match(scans[0],/7:28\s*AM PST/i);assert.match(scans[1],/7:28\s*AM PDT/i);
    for(const count of await panes.locator('.fc-count').allTextContents())assert.match(count,/^[1-9]\d* airborne · \d+ on ground/);
    const maps=panes.locator('.fc-map');
    const [left,right]=await maps.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    assert(left.width>100 && Math.abs(left.top-right.top)<1 && left.right<=right.left);
    assert(Math.abs(left.width-right.width)<1 && left.height===right.height && right.right<=width+1);
    const tile=async()=>{const pair=await sample(panes,'.fc-base');assert(difference(...pair)<.5,'both maps share a projection');return pair[0];};
    const initial=await tile();
    await page.getByRole('button',{name:'Zoom in on both maps'}).click();
    const zoomed=await tile();assert(difference(initial,zoomed)>1);
    await maps.last().press('ArrowRight');
    const panned=await tile();assert(difference(zoomed,panned)>1);
    await page.getByRole('button',{name:'Reset view'}).click();assert.deepEqual(await tile(),initial);
    const traffic=await sample(panes,'.fc-traffic');
    assert(difference(...traffic)>.15,'independent recorded flights on the coincident maps');
    const [fog,clear]=await sample(panes,'.fc-cloud');
    assert(difference(fog,clear)>3,'two independent satellite layers');
    const clouds=page.getByRole('checkbox',{name:'Clouds'});
    await clouds.uncheck();assert.equal(await panes.locator('.fc-cloud:visible').count(),0);
    await clouds.check();assert.equal(await panes.locator('.fc-cloud:visible').count(),2);
    await seek(13560);
    assert.deepEqual(await panes.locator('.fc-reading strong').allTextContents(),['½ mi','10 mi']);
    await seek(21360);assert.deepEqual(await panes.locator('.fc-reading strong').allTextContents(),['10 mi','10 mi']);
    assert.match(await page.locator('.fc-clock strong').textContent(),/12:56:00\s*PM/i);
    const moving=await sample(panes,'.fc-traffic');
    assert(moving.every((side,i)=>difference(side,traffic[i])>.15),'aircraft in both recordings respond to the shared timeline');
    await seek(2220);const play=page.locator('.fc-play');
    await play.click();await page.waitForFunction(()=>+document.querySelector('.fc-seek').value>2230);
    await play.click();const paused=await page.locator('.fc-seek').inputValue();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await page.locator('.fc-seek').inputValue(),paused);
    await seek(21599);await play.click();await page.waitForFunction(()=>document.querySelector('.fc-seek').value==='21600' &&
      document.querySelector('.fc-play').getAttribute('aria-pressed')==='false');
    await seek(3360); // 07:56 local on each day
    assert.match(await panes.locator('.fc-low-time').first().textContent(),/79 min/);
    await page.getByRole('combobox',{name:'Fog recording'}).selectOption('dense');
    await page.waitForURL(url=>url.searchParams.get('severity')==='dense');
    await page.waitForFunction(()=>document.querySelector('.fc-runway')?.textContent.includes('600'));
    assert.deepEqual(await panes.locator('.fc-date').allTextContents(),['December 18, 2024','August 20, 2025']);
    assert.match(await page.locator('.fc-window').textContent(),/Wednesday/);
    assert.equal(await page.locator('.fc-seek').inputValue(),'3360');
    assert.deepEqual(await panes.locator('.fc-reading strong').allTextContents(),['<¼ mi','10 mi']);
    assert.match(await panes.locator('.fc-runway').first().textContent(),/600–1,000 ft/);
    assert.match(await panes.locator('.fc-low-time').first().textContent(),/201 min/);
    assert.match(await panes.locator('.fc-scan').first().textContent(),/GOES cloud mask · 7:43\s*AM PST/i);
    assert(difference(...await sample(panes,'.fc-cloud'))>3,'independent Wednesday cloud cover');
    await seek(7200);assert.match(await panes.locator('.fc-scan').first().textContent(),/GOES scan/);
    await page.getByRole('link',{name:/UAL858 cockpit/}).click();
    await page.waitForURL(url=>url.searchParams.get('track')==='a2e014' && url.searchParams.get('severity')==='dense');
    await page.waitForFunction(()=>document.querySelector('#bf-play')?.disabled===false);
    assert.equal(await page.locator('#bf-detail-id').textContent(),'UAL858');
    assert.equal(await page.locator('#bf-camera-mode').inputValue(),'cockpit');
    assert.equal(await page.locator('#bf-time').inputValue(),'3622');
    assert(await page.locator('#bf-flight-world').isVisible());
    assert.equal(await page.locator('#bf-fog-vis').textContent(),'<¼ mi');
    assert.deepEqual(errors,[]);console.log(engine.name(),width,'synchronized fog and clear mornings passed');
  }finally{await browser.close();}
}
(async()=>{await check(chromium,1440);await check(webkit,390);})().catch(e=>{console.error(e);process.exitCode=1;});
