const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright-core');

async function cameraState(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('#map-feed');
    const replay = frame.contentWindow.flightpathPromo;
    const map = frame.contentDocument.querySelector('#bf-map');
    const cockpit = document.querySelector('#cockpit-feed');
    const chase = document.querySelector('#chase-feed');
    const stamp = canvas => {
      // Downsample the canvas to check real geometry rather than status text.
      const sample = document.createElement('canvas');
      sample.width = 80;
      sample.height = 44;
      const ink = sample.getContext('2d');
      ink.drawImage(canvas, 0, 0, 80, 44);
      const data = new Uint32Array(ink.getImageData(0, 0, 80, 44).data.buffer);
      let hash = 2166136261;
      for (const color of data) hash = Math.imul(hash ^ color, 16777619);
      return { hash: hash >>> 0, colors: new Set(data).size };
    };
    return {
      time: replay.time, selection: new URL(frame.src).searchParams.get('track'),
      mapTime: Number(map.dataset.time), mapCallsign: map.dataset.callsign,
      seek: Number(document.querySelector('#seek').value),
      map: stamp(map),
      cameras: [cockpit, chase].map(canvas => ({
        ...stamp(canvas), time: Number(canvas.dataset.time), subject: canvas.dataset.callsign
      }))
    };
  });
}

// The STATIONARY airfield frame keeps the ground geography fixed. Fingerprint
// the painted lavender vehicle marks independently of the amber taxi aircraft.
async function airfieldTraffic(page) {
  return page.locator('#map-feed').evaluate(frame => {
    const map=frame.contentDocument.querySelector('#bf-map');
    const data=map.getContext('2d').getImageData(0,0,map.width,map.height).data;
    let vehiclePixels=0, vehicleHash=2166136261;
    for(let i=0;i<data.length;i+=4){
      const r=data[i],g=data[i+1],b=data[i+2];
      if(data[i+3]<128 || r<130 || b<r+30 || b<g+30)continue;
      vehiclePixels++;
      vehicleHash=Math.imul(vehicleHash^(i/4),16777619);
    }
    return {air:Number(map.dataset.airborneCount), taxi:Number(map.dataset.surfaceAircraftCount),
      vehicles:Number(map.dataset.vehicleCount), paths:Number(map.dataset.trailCount), vehicleHash, vehiclePixels};
  });
}

function checkSynchronized(state) {
  assert.equal(state.selection, 'aa6b7e');
  assert(Math.abs(state.time - state.seek) <= 1, 'shared transport matches the selected position');
  assert.equal(state.mapCallsign, 'UAL916');
  assert.equal(state.mapTime, state.time);
  assert(state.map.colors > 2, 'map contains rendered traffic');
  for (const camera of state.cameras) {
    assert.equal(camera.subject, 'UAL916');
    assert(Math.abs(camera.time - state.time) < .001, 'all camera frames use the same timestamp');
    assert(camera.colors > 12, 'camera contains a rendered scene');
  }
  assert.notEqual(state.cameras[0].hash, state.cameras[1].hash, 'cockpit and chase show different views');
}

async function check(engine, width) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({viewport:{width,height:width>=1000?900:844}, reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const url = new URL('ual916.html', process.env.FLIGHTPATH_URL);
    await page.goto(url.href);
    await page.waitForFunction(() => document.body.dataset.ready === 'true', null, {timeout:45000});
    const el = id => page.locator('#' + id);
    const seek = seconds => el('seek').evaluate((control, v) => {
      control.value = v;
      control.dispatchEvent(new Event('input', { bubbles:true }));
    }, String(seconds));
    const screenshot = async label => {
      if (process.env.FLIGHTPATH_SCREENSHOTS) await page.screenshot({
        path:path.join(process.env.FLIGHTPATH_SCREENSHOTS, 'ual916-' + width + '-' + label + '.png'),
        fullPage:true
      });
    };
    if ((await el('play').getAttribute('aria-pressed')) === 'true') await el('play').click();
    const start = Number(await el('seek').getAttribute('min'));
    const end = Number(await el('seek').getAttribute('max'));
    assert.equal(start, 2030);
    assert.equal(end, 2330);
    assert.match(await page.title(), /OpenFlightPath/);
    assert.equal(await page.locator('.mast .brand').innerText(), 'OpenFlightPath');
    const before = await cameraState(page);
    checkSynchronized(before);
    await screenshot('opening');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),
      'all camera panes fit the viewport horizontally');

    const sample = Math.floor(start + (end-start)*.6);
    await seek(sample);
    await page.waitForFunction(t => document.querySelector('#map-feed').contentWindow.flightpathPromo.time === t, sample);
    const after = await cameraState(page);
    checkSynchronized(after);
    assert.equal(after.time, sample);
    for (const [i,cam] of after.cameras.entries())
      assert.notEqual(cam.hash, before.cameras[i].hash, 'aircraft camera moves to the later flight position');

    const mode=el('map-mode');
    const follow=await mode.inputValue();
    const field=await mode.locator('option').filter({hasText:/airport|airfield|surface/i}).getAttribute('value');
    await mode.selectOption(field);
    await seek(2210);
    await page.waitForFunction(() => Number(document.querySelector('#map-feed').contentDocument.querySelector('#bf-map').dataset.vehicleCount)>0);
    const fieldA=await airfieldTraffic(page);
    assert(fieldA.taxi>0 && fieldA.vehicles===4 && fieldA.vehiclePixels>0, 'the four observed vehicles and taxi aircraft are painted separately');
    for(const feed of ['cockpit-feed','chase-feed']){
      const counts=await el(feed).evaluate(c=>({contacts:Number(c.dataset.contactCount),vehicles:Number(c.dataset.vehicleCount)}));
      assert(counts.contacts>counts.vehicles && counts.vehicles>0, 'visible aircraft and vehicles appear in '+feed);
    }
    await seek(2220);
    const fieldB=await airfieldTraffic(page);
    assert(fieldB.vehiclePixels>0 && fieldA.vehicleHash!==fieldB.vehicleHash, 'identified ground vehicles move across the airfield');
    await screenshot('airfield');
    await mode.selectOption(follow);
    await seek(sample);
    const vicinity=await airfieldTraffic(page);
    assert(vicinity.air>=2 && vicinity.paths>1, 'nearby traffic and its track history render alongside UAL916');
    checkSynchronized(await cameraState(page));
    await el('rate').selectOption('2');
    await el('play').click();
    await page.waitForFunction(t => document.querySelector('#map-feed').contentWindow.flightpathPromo.time > t+.2, sample);
    await el('play').click();
    const paused = await cameraState(page);
    checkSynchronized(paused);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal((await cameraState(page)).time, paused.time, 'paused cameras stay on one frame');

    const threshold = page.getByRole('button', { name:/runway threshold/i });
    await threshold.click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#map-feed').contentWindow.flightpathPromo.time - 2310.4) < .01);
    checkSynchronized(await cameraState(page));
    await el('restart').click();
    if ((await el('play').getAttribute('aria-pressed')) === 'true') await el('play').click();
    assert((await cameraState(page)).time - start < 2, 'restart returns all cameras to the beginning');
    for (const name of ['cockpit', 'chase', 'map']) {
      const feature = page.locator('[data-feature="'+name+'"]');
      await feature.click();
      assert.equal(await feature.getAttribute('aria-pressed'), 'true');
      for (const camera of ['map','cockpit','chase'])
        assert(await page.locator('[data-camera="'+camera+'"]').isVisible());
      checkSynchronized(await cameraState(page));
    }

    await el('present').click();
    assert(await el('seek').isHidden(), 'clean capture hides the transport');
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#restore')).opacity) < .01);
    assert(await page.locator('.capture-brand').isVisible());
    assert.equal(await page.locator('.capture-brand').innerText(), 'OpenFlightPath');
    const header = await page.locator('.flight-title, .telemetry').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    assert(header.every(box => box.left >= 0 && box.right <= width), 'capture header fits the viewport');
    assert(header[0].right <= header[1].left + 1 || header[0].bottom <= header[1].top + 1,
      'capture branding and flight telemetry have separate space');
    await screenshot('clean');
    await page.keyboard.press('Escape');
    assert(await el('seek').isVisible(), 'Escape restores editing controls');
    if (await page.evaluate(() => document.fullscreenEnabled) && await el('fullscreen').isEnabled()) {
      await el('fullscreen').click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement));
      await page.evaluate(() => document.exitFullscreen());
    }
    url.search = new URLSearchParams({t:String(end-.2), speed:'10', feature:'cockpit', clean:'1'});
    await page.goto(url.href);
    await page.waitForFunction(() => document.body.dataset.ready === 'true');
    const linked = await cameraState(page);
    checkSynchronized(linked);
    assert.equal(linked.time, end-.2);
    assert.equal(await page.locator('[data-feature="cockpit"]').getAttribute('aria-pressed'), 'true');
    assert(await el('seek').isHidden());
    await page.keyboard.press('Escape');
    await el('play').click();
    await page.waitForFunction(() => document.querySelector('#play').getAttribute('aria-pressed') === 'false');
    assert.equal((await cameraState(page)).time, end, 'the three cameras stop on the clip endpoint');
    assert.deepEqual(errors, []);
    console.log(engine.name(), width, 'UAL916 synchronized cameras, playback, capture and resizing passed');
  } finally {
    await browser.close();
  }
}

(async () => {
  await check(chromium, 1440);
  await check(webkit, 390);
})().catch(error => { console.error(error); process.exitCode=1; });
