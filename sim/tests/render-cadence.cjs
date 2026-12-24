const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright-core');

async function check(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      deviceScaleFactor: 2, viewport: { width: 900, height: 720 },
    });
    await page.goto(process.env.FLIGHTPATH_URL + '?view=airport&airport=SFO&dimension=3&t=3600');
    await page.waitForFunction(() => !document.querySelector('#bf-play').disabled);
    await page.waitForFunction(() => document.querySelector('#bf-basemap').width === document.querySelector('#bf-map').width);

    // Deliver four display refreshes in one task. Counting paints here keeps
    // the assertion independent of machine load and the host monitor's Hz.
    const painted = await page.evaluate(() => {
      const map = document.querySelector('#bf-map');
      const button = document.querySelector('#bf-play');
      const context = map.getContext('2d');
      const request = window.requestAnimationFrame;
      const clear = context.clearRect;
      let next, paints = 0;
      window.requestAnimationFrame = callback => { next = callback; return 0; };
      context.clearRect = function (...args) { paints++; return clear.apply(this, args); };
      try {
        button.click();
        const start = performance.now();
        for (let n = 1; n <= 4; n++) next(start + n * 1000 / 120);
        return paints;
      } finally {
        button.click();
        context.clearRect = clear;
        window.requestAnimationFrame = request;
      }
    });
    assert.equal(painted, 4);

    // The camera control repaints synchronously. Stop between ticks to verify
    // that only the background drops resolution and that it recovers on idle.
    const ratios = await page.evaluate(() => {
      const yaw = document.querySelector('#bf-yaw');
      const map = document.querySelector('#bf-map');
      const base = document.querySelector('#bf-basemap');
      yaw.value = '25';
      yaw.dispatchEvent(new Event('input', { bubbles: true }));
      yaw.dispatchEvent(new Event('keyup', { bubbles: true }));
      return [map.width / map.clientWidth, base.width / map.clientWidth];
    });
    assert.deepEqual(ratios, [2, 1]);
    await page.waitForFunction(() => document.querySelector('#bf-basemap').width === document.querySelector('#bf-map').width);
    console.log(engine.name(), 'playback cadence and idle scenery resolution passed');
  } finally {
    await browser.close();
  }
}

(async () => {
  for (const engine of [chromium, webkit]) await check(engine);
})().catch(error => { console.error(error); process.exitCode = 1; });
