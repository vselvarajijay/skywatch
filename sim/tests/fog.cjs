const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright-core');

async function check(engine,width){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const el=id=>page.locator('#bf-'+id);
    const ready=()=>page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    const seek=seconds=>el('time').evaluate((input,value)=>{
      input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
    },seconds);
    const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    async function mapPixels(){
      await settled();
      return el('basemap').evaluate(base=>{
        // Sample the map and its weather layers without moving aircraft.
        const {width,height}=base,canvas=document.createElement('canvas');
        canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        for(let layer=base;layer && layer.id!=='bf-map';layer=layer.nextElementSibling){
          if(!(layer instanceof HTMLCanvasElement))continue;
          const style=getComputedStyle(layer);
          if(style.display==='none' || style.visibility==='hidden')continue;
          ctx.globalAlpha=Number(style.opacity);
          ctx.drawImage(layer,0,0,width,height);
        }
        const pixels=ctx.getImageData(0,0,width,height).data;
        const colors=[];
        for(let y=8;y<height-8;y+=12)for(let x=8;x<width-8;x+=12){
          const i=(y*width+x)*4;
          colors.push(pixels[i]*65536+pixels[i+1]*256+pixels[i+2]);
        }
        return colors;
      });
    }
    function meanDifference(a,b){
      assert.equal(a.length,b.length);
      let total=0;
      for(let i=0;i<a.length;i++){
        for(const bits of [0,8,16])total+=Math.abs((a[i]>>bits&255)-(b[i]>>bits&255));
      }
      return total/(3*a.length);
    }
    async function screenshot(stage){
      if(!process.env.FLIGHTPATH_SCREENSHOTS)return;
      await page.evaluate(()=>scrollTo(0,0));await settled();
      await page.screenshot({path:path.join(process.env.FLIGHTPATH_SCREENSHOTS,'flightpath-fog-'+stage+'-'+width+'.png')});
    }

    const fogUrl=process.env.FLIGHTPATH_URL+'?recording=fog&airport=SFO&view=airport&dimension=2&t=2220';
    await page.goto(fogUrl);
    await ready();
    assert.equal(await el('recording').inputValue(),'fog');
    assert.equal(await el('airport').inputValue(),'SFO');
    assert.equal(await el('time').getAttribute('max'),'21600');
    assert.match(await el('local-window').textContent(),/7 am.*1 pm PST/i);
    assert.deepEqual(await page.locator('.at-ticks span').allTextContents(),['7 am','8 am','9 am','10 am','11 am','12 pm','1 pm']);
    assert.equal(await el('time').getAttribute('aria-valuetext'),'7:37:00 AM PST');
    // KSFO 091537Z used M1/4SM. The 07:37 observation supersedes the
    // 07:18 report of exactly a quarter mile.
    assert.equal(await el('fog-vis').textContent(),'<¼ mi');
    assert.equal(await el('fog-condition').textContent(),'Fog reported');
    assert.match(await el('wx-time').textContent(),/KSFO.*7:37\s*AM.*PST/i);
    assert.match(await el('fog-scan').textContent(),/GOES-18.*7:28\s*AM PST/i);
    await screenshot('dense');

    const cloudy=await mapPixels();
    await el('layer-menu').locator('summary').click();
    await el('sat').uncheck();
    assert.match(await el('fog-scan').textContent(),/hidden/i);
    const clear=await mapPixels();
    assert.equal(cloudy.length,clear.length);
    assert(cloudy.filter((color,i)=>color!==clear[i]).length>clear.length*.02,'satellite clouds change the underlying map');
    await el('sat').check();
    assert.match(await el('scan').textContent(),/7:28\s*AM PST/i);
    await el('layer-menu').locator('summary').click();

    // Two times in the same solar minute share all non-weather scenery.
    // Seeking must render an intermediate fog state even while paused.
    await seek(1924);const early=await mapPixels();
    await seek(1978);const later=await mapPixels();
    const between=meanDifference(early,later);
    assert(between>.12,'fog changes between satellite scans: '+between);
    assert.deepEqual(await mapPixels(),later,'paused weather holds its position');
    await seek(1924);assert.deepEqual(await mapPixels(),early,'backward seek reproduces the same fog');

    // The observation label advances at 15:28:56Z. The rendered fog crosses
    // that scan time continuously rather than replacing the entire picture.
    await seek(1735);assert.match(await el('fog-scan').textContent(),/7:13\s*AM PST/i);
    const beforeScan=await mapPixels();
    await seek(1737);assert.match(await el('fog-scan').textContent(),/7:28\s*AM PST/i);
    const crossing=meanDifference(beforeScan,await mapPixels());
    assert(crossing<between*.5,'smooth scan boundary: '+JSON.stringify({between,crossing}));
    await seek(2219);assert.equal(await el('fog-vis').textContent(),'¼ mi');

    await el('fog-jumps').getByRole('button',{name:/10 mi/}).click();
    assert.equal(await el('time').inputValue(),'21360');
    assert.equal(await el('time').getAttribute('aria-valuetext'),'12:56:00 PM PST');
    assert.equal(await el('fog-vis').textContent(),'10 mi');
    assert.match(await el('wx-time').textContent(),/KSFO.*12:56\s*PM.*PST/i);
    assert.match(await el('fog-scan').textContent(),/GOES-18.*12:4[34]\s*PM PST/i);
    await screenshot('cleared');
    await seek(21548);const lastScan=await mapPixels();
    await seek(21596);assert.deepEqual(await mapPixels(),lastScan,'hold the final satellite observation');

    // XA-VUM's return leg transmits VOI1821 at 11:48:21 PST. A three-hour
    // activity or search index would incorrectly turn this into an archive jump.
    await seek(17301);
    await el('search-open').click();
    await el('search-query').fill('VOI1821');
    const result=el('search-list').getByRole('option').filter({hasText:'VOI1821'}).first();
    assert.match(await result.innerText(),/Airborne aircraft/);
    await result.click();
    assert.equal(await el('detail-id').textContent(),'VOI1821');
    assert.match(await el('detail-name').textContent(),/XA-VUM/);
    assert.match(await el('detail-value').textContent(),/1,672 ft/);
    await el('3d').click();assert.equal(await el('3d').getAttribute('aria-pressed'),'true');

    await seek(21599);await el('speed').selectOption('120');await el('play').click();
    await page.waitForFunction(()=>document.querySelector('#bf-time').value==='21600' &&
      document.querySelector('#bf-play').getAttribute('aria-pressed')==='false');
    assert.equal(await el('time').getAttribute('aria-valuetext'),'1:00:00 PM PST');
    await el('recording').selectOption('bay');
    await page.waitForURL(url=>!url.searchParams.has('recording'));await ready();
    assert.equal(await el('recording').inputValue(),'bay');
    assert.equal(await el('time').getAttribute('max'),'10800');
    assert.equal(await el('clock-zone').textContent(),'PM PST');
    assert(await el('fog-panel').isHidden());

    // Removing the optional motion field still allows a continuous replay
    // from the actual satellite images, including its final observation.
    await page.route('**/openflightpath.html?recording=fog*',async route=>{
      const response=await route.fetch(),html=await response.text();
      const entry="const data = JSON.parse($('payload').textContent);";
      assert(html.includes(entry));
      const probe=`
        delete data.fog.motion;
        window.sampleSfoFog=at=>flightFogAt({...airports.get('SFO'),alt:100},at);
      `;
      await route.fulfill({response,body:html.replace(entry,entry+probe)});
    });
    await page.goto(fogUrl);await ready();
    await seek(1924);const fallback=await mapPixels();
    assert(meanDifference(early,fallback)>.08,'estimated cloud motion moves the texture between scans');
    await seek(1978);assert(meanDifference(fallback,await mapPixels())>.12,'motion-free scan blending');
    await seek(1924);assert.deepEqual(await mapPixels(),fallback,'motion-free backward seek');
    await seek(21596);assert.deepEqual(await mapPixels(),lastScan,'both paths reproduce the last scan');
    const [middle,before,observed,cleared]=await page.evaluate(()=>
      [930,1079.9,1080,21360].map(window.sampleSfoFog));
    assert.equal(middle.report.visibilityMi,.5);
    assert(middle.visibility>.25*1609.344 && middle.visibility<.5*1609.344,'cockpit contrast evolves between reports');
    assert.equal(observed.report.visibilityMi,.25);
    assert(Math.abs(before.visibility-observed.visibility)<1,'continuous visibility across a METAR time');
    assert.equal(cleared,null);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'SFO fog motion, scan blending, observed weather, flights and six-hour playback passed');
  }finally{await browser.close();}
}
(async()=>{await check(chromium,1440);await check(webkit,390);})().catch(error=>{console.error(error);process.exitCode=1;});
