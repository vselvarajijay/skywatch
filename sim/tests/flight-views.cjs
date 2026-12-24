const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright-core');

// Only expose paint coordinates for clicking canvas objects. All selection,
// camera changes, seeks and playback use the same controls as the user.
const probe = `
window.flightViewTest = {
  aircraft() {
    const rect=canvas.getBoundingClientRect();
    for(const p of hit){
      if(p.segment.kind || p.x<20 || p.y<35 || p.x>W-20 || p.y>H-35)continue;
      if(document.elementFromPoint(rect.left+p.x,rect.top+p.y)!==canvas)continue;
      const pick=mapTrafficTarget(p.x,p.y,false);
      if(pick?.points.length===1 && pick.points[0].segment.id===p.segment.id)return {x:p.x,y:p.y,id:p.segment.id};
    }
  },
  contacts() {return flightContacts.map(c=>({id:c.point.segment.id,subject:c.subject,box:c.labelBounds}));},
  pose() {return [flightViewMode,selected,aircraftFollow?.fix?.lat,aircraftFollow?.fix?.lon];}
};
`;

async function check(engine, width) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: {width, height:860}, reducedMotion:'reduce' });
    const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/openflightpath.html*', async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace("    $('play').disabled=false;",probe+"    $('play').disabled=false;");
      await route.fulfill({response,body});
    });
    const el=id=>page.locator('#bf-'+id);
    const goto=async query=>{
      await page.goto(process.env.FLIGHTPATH_URL+'?'+query);
      await page.waitForFunction(()=>!document.querySelector('#bf-play').disabled);
    };
    const contacts=()=>page.evaluate(()=>window.flightViewTest.contacts());
    const pose=()=>page.evaluate(()=>window.flightViewTest.pose());
    const seek=async t=>el('time').evaluate((input,t)=>{
      input.value=t;input.dispatchEvent(new Event('input',{bubbles:true}));
    },t);
    const panel=el('cockpit-instruments');
    const reading=async name=>(await el('cockpit-'+name).textContent()).trim();
    const numeric=async name=>{
      const text=(await reading(name)).replaceAll('−','-').replaceAll(',','');
      const match=text.match(/[+-]?\d+(?:\.\d+)?/);
      assert(match,`Expected a numeric ${name} reading, got ${text}`);
      return Number(match[0]);
    };
    async function checkInstrumentLayout(){
      const bounds=await el('flight-world').boundingBox();
      for(const name of ['gs','alt','track','vs','pitch','bank']){
        const value=el('cockpit-'+name),box=await value.boundingBox();
        assert(box && box.width>0 && box.height>0,`${name} is visible at ${width}px`);
        assert(box.x>=bounds.x-1 && box.x+box.width<=bounds.x+bounds.width+1 &&
          box.y>=bounds.y-1 && box.y+box.height<=bounds.y+bounds.height+1,
          `${name} stays within the flight viewport at ${width}px`);
      }
    }
    async function assertClearOfControls(){
      const overlaps=await panel.evaluate(node=>{
        const controls=[...document.querySelectorAll('#bf-camera-mode,#bf-follow-action,#bf-camera-gap')]
          .map(control=>control.getBoundingClientRect()).filter(r=>r.width && r.height);
        return [...node.querySelectorAll('.cockpit-track,.cockpit-tape,.cockpit-dynamics')].some(instrument=>{
          const r=instrument.getBoundingClientRect();
          return r.width && r.height && controls.some(c=>r.left<c.right && c.left<r.right &&
            r.top<c.bottom && c.top<r.bottom);
        });
      });
      assert.equal(overlaps,false,'instruments stay clear of the camera, playback and recording-gap controls');
    }

    await goto('view=airport&airport=SFO&t=2011&dimension=3');
    assert(await el('camera-picker').isHidden());
    const flight=await page.evaluate(()=>window.flightViewTest.aircraft());
    assert(flight,'an aircraft can be selected on the map');
    await el('map').click({position:{x:flight.x,y:flight.y}});
    await el('selected').getByRole('button',{name:'Cockpit view'}).click();
    assert.deepEqual((await pose()).slice(0,2),['cockpit',flight.id]);
    assert(await el('flight-world').isVisible());
    assert(await panel.isVisible());
    assert(!(await contacts()).some(c=>c.subject));
    await el('camera-mode').selectOption('chase');
    assert(await panel.isHidden());
    assert(await el('pilot-speed').isVisible());
    assert((await contacts()).some(c=>c.subject && c.id===flight.id));
    await el('camera-mode').selectOption('map');
    assert(await el('flight-world').isHidden());
    assert(await panel.isHidden());
    assert.equal(await el('time').inputValue(),'2011');

    await goto('view=surface&airport=SFO&track=3c6703&t=2011&speed=5&camera=chase');
    assert.equal(await el('camera-flight').innerText(),'DLH454');
    const start=await pose();
    await el('play').click();
    await page.waitForFunction(lat=>window.flightViewTest.pose()[2]!==lat,start[2]);
    await el('play').click();
    await seek(2011);
    assert.deepEqual(await pose(),start);
    await el('camera-mode').selectOption('cockpit');
    await checkInstrumentLayout();
    await assertClearOfControls();
    assert.match((await panel.innerText()).toLowerCase(),/ground speed/);
    assert.doesNotMatch(await panel.innerText(),/\bIAS\b|indicated airspeed/i);
    // DLH454 reports ~141 kt, 298° and 450–525 ft across this descending interval.
    assert(Math.abs(await numeric('gs')-141)<=1);
    assert(Math.abs(await numeric('track')-298)<=1);
    assert(Math.abs(await numeric('alt')-455)<=3);
    assert(Math.abs(await numeric('vs')+690)<=50,'DLH454 descends about 690 ft/min');
    const contact=(await contacts()).find(c=>c.box);
    assert(contact,'an observed aircraft ahead has a clickable label');
    const [l,t,r,b]=contact.box;
    await el('flight-world').click({position:{x:(l+r)/2,y:(t+b)/2}});
    assert.deepEqual((await pose()).slice(0,2),['cockpit',contact.id]);
    await el('close').click();
    assert(await el('flight-world').isHidden());

    await goto('view=airport&airport=SFO&t=1300&track=~2b0823&camera=chase');
    assert.match(await el('camera-gap').innerText(),/Waiting for report/);
    assert.equal(await el('pilot-speed').innerText(),'—');
    const held=await pose();
    await seek(1320);
    assert.deepEqual(await pose(),held);
    await el('camera-mode').selectOption('cockpit');
    for(const field of ['gs','alt','track','vs','pitch','bank'])assert.equal(await reading(field),'—',field);
    if(width===390){
      await page.setViewportSize({width:320,height:690});
      await assertClearOfControls();
      await page.setViewportSize({width,height:860});
    }
    await el('follow-action').click();
    assert(await el('camera-gap').isHidden());
    assert.equal(await el('camera-mode').inputValue(),'cockpit');
    await goto('view=surface&airport=SFO&t=800&track=0d0b04&camera=cockpit');
    assert(await el('flight-world').isVisible());
    assert.equal(await reading('vs'),'—');
    assert.equal(await reading('bank'),'—');
    await seek(2470);
    assert.equal(await el('camera-name').textContent(),'Cockpit view');
    assert(Math.abs(await numeric('alt')+325)<=5,'reported altitude retains negative airborne observations');
    await seek(2555);
    assert(Math.abs(await numeric('vs')-2330)<=50,'AMX623 climbs about 2,330 ft/min');
    assert(Math.abs(Math.abs(await numeric('bank'))-24)<=1,'AMX623 banks about 24° in the turn');
    await checkInstrumentLayout();
    if(width===390){
      await page.setViewportSize({width:320,height:690});
      await checkInstrumentLayout();
      await assertClearOfControls();
    }
    await el('2d').click();
    assert(await el('flight-world').isHidden());
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'flight cameras, instrument readings, layout, contact picking, gaps, taxi and return passed');
  } finally { await browser.close(); }
}
(async()=>{
  await check(chromium,1440);
  await check(webkit,390);
})().catch(error=>{console.error(error);process.exitCode=1;});
