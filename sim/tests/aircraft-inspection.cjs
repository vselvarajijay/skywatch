const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright-core');

const probe = `
window.inspectionTest = {
  sampleModel() {
    const c=$('aircraft-studio'), pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let sum=0, hits=0;
    for(let i=0;i<pixels.length;i+=4*13){
      if(pixels[i+3])hits++;
      sum=(Math.imul(sum,31)+pixels[i]+pixels[i+1]+pixels[i+3])>>>0;
    }
    return {sum,hits};
  },
  selectedGlyph() {
    const p=hit.find(item=>item.segment.id===selected);
    if(!p)return null;
    let glyph=null;
    const fill=ctx.fill;
    ctx.fill=function(path,...rest){
      const transform=ctx.getTransform();
      if(Math.abs(transform.e/pixelRatio-p.x)<.01 && Math.abs(transform.f/pixelRatio-p.y)<.01){
        if(path===helicopterProfile)glyph='rotor-side';
        if(path===helicopterEndOn)glyph='rotor-end';
        if(path===airlinerProfile || path===airlinerEndOn)glyph='fixed-wing';
      }
      return fill.apply(this,arguments);
    };
    try{draw();}finally{ctx.fill=fill;}
    return glyph;
  },
  wingHit() {
    const point=hit.find(p=>p.segment.id===selected);
    const size=point?.modelHit?.size;
    if(!size)return null;
    for(let y=-size/2;y<size/2;y+=2)for(let x=-size/2;x<size/2;x+=2){
      if(Math.hypot(x,y)<14 || !inView(point.x+x,point.y+y))continue;
      if(!mapAirframeContains(point,point.x+x,point.y+y))continue;
      const result=mapTrafficTarget(point.x+x,point.y+y,false);
      if(result?.points.includes(point))return {id:point.segment.id,size};
    }
    return null;
  }
};
`;

async function check(engine,width){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:850},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/openflightpath.html*',async route=>{
      const response=await route.fetch();
      const ready="    $('play').disabled=false;";
      const body=(await response.text()).replace(ready,probe+ready);
      await route.fulfill({response,body});
    });
    const el=id=>page.locator('#bf-'+id);
    async function go(track,t,more=''){
      await page.goto(process.env.FLIGHTPATH_URL+'?view=surface&airport=SFO&track='+track+'&t='+t+more);
      await page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    }
    async function image(){
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      return page.evaluate(()=>window.inspectionTest.sampleModel());
    }

    await go('3c6703',2011);
    await el('aircraft-inspect').click();
    assert(await el('aircraft-dialog').isVisible());
    assert.match(await el('aircraft-name').innerText(),/A350-900/);
    assert.match(await el('aircraft-identity').innerText(),/D-AIXC/);
    const outside=await image();
    assert(outside.hits>100);
    await el('aircraft-cutaway').click();
    assert.match(await el('aircraft-dialog').innerText(),/3–3–3/);
    const inside=await image();
    assert(inside.hits>100 && inside.sum!==outside.sum);
    await el('aircraft-studio').press('ArrowRight');
    assert.notEqual((await image()).sum,inside.sum);
    await el('aircraft-plus').click();
    assert.notEqual(await el('aircraft-reset').textContent(),'100%');
    await page.keyboard.press('Escape');
    assert(!(await el('aircraft-dialog').isVisible()));
    assert.equal(await el('time').inputValue(),'2011');

    await go('0d0b04',2555,'&inspect=cutaway');
    assert.match(await el('aircraft-identity').textContent(),/XA-MAQ/);
    assert.match(await el('aircraft-engines').textContent(),/LEAP.1B28/);
    assert.match(await el('aircraft-fan').textContent(),/69 in/);
    assert.match(await el('aircraft-engines-label').textContent(),/record/i);
    await go('406b22',8380,'&inspect=exterior');
    assert.match(await el('aircraft-name').textContent(),/A380/);
    assert.match(await el('aircraft-engines').textContent(),/^4/);
    await go('a12b4c',222,'&inspect=exterior');
    assert.match(await el('aircraft-code').textContent(),/B39M/);
    assert.match(await el('aircraft-engines-label').textContent(),/FAA registry/);
    await go('270c47',9698,'&inspect=cutaway');
    assert(await el('aircraft-cutaway').isDisabled());
    assert.equal(await el('aircraft-span').textContent(),'Unknown');

    await go('ae268e',5770,'&inspect=side');
    assert.match(await el('aircraft-name').innerText(),/MH-65 Dolphin/);
    assert.match(await el('aircraft-class').innerText(),/helicopter/i);
    assert.match(await el('detail-name').textContent(),/Coast Guard/i);
    const side=await image();
    assert(side.hits>100);
    await el('aircraft-studio').press('ArrowRight');
    assert.notEqual((await image()).sum,side.sum,'orbit changes the broadside projection');
    await el('aircraft-side').click();
    assert.equal((await image()).sum,side.sum,'the side preset restores the broadside view');
    await go('ae268e',5770,'&dimension=3&pitch=90&yaw=23&follow=1');
    assert.equal(await page.evaluate(()=>window.inspectionTest.selectedGlyph()),'rotor-side');
    await el('yaw').evaluate(el=>{el.value=113;el.dispatchEvent(new Event('input'));});
    assert.equal(await page.evaluate(()=>window.inspectionTest.selectedGlyph()),'rotor-end');

    // The map uses the same physical models at apron scale. A wing outside
    // the old icon's 12-pixel pick radius must select the aircraft as well.
    await go('3c6703',2011,'&dimension=2&zoom=30&follow=1');
    const wing=await page.evaluate(()=>window.inspectionTest.wingHit());
    assert(wing && wing.id==='3c6703' && wing.size>32,'pick the resolved aircraft outline');
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'aircraft inspection, cutaway, record matching, fallback, and map picking passed');
  }finally{await browser.close();}
}
(async()=>{await check(chromium,1440);await check(webkit,390);})().catch(error=>{console.error(error);process.exitCode=1;});
