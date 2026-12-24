const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright-core');

// A projected ground texture disappears at exactly 90°. Sample the rendered
// layer itself so runway lines, traffic symbols and the profile grid cannot
// make a flat overlay pass this test.
async function sampleLayer(page) {
  return page.locator('#bf-fog-layer').evaluate(layer => {
    const canvas = document.createElement('canvas');
    const width = canvas.width = layer.clientWidth;
    const height = canvas.height = layer.clientHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(layer, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    let hash = 2166136261, top = height, bottom = -1, count = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 1; x < width; x += 3) {
        const i = (y * width + x) * 4;
        const alpha = rgba[i + 3];
        hash = Math.imul(hash ^ alpha, 16777619);
        if (alpha >= 12) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          count++;
        }
      }
    }
    return { width, height, top, bottom, count, hash: hash >>> 0 };
  });
}

async function check(browserType, width) {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const el = id => page.locator('#bf-' + id);
    const setSlider = (id, n) => el(id).evaluate((slider, value) => {
      slider.value = value;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('keyup', { bubbles: true }));
    }, String(n));
    const ready = () => page.waitForFunction(() => document.querySelector('#bf-play')?.disabled === false);
    const screenshot = async name => {
      if (process.env.FLIGHTPATH_SCREENSHOTS) {
        await el('map').locator('..').screenshot({
          path: path.join(process.env.FLIGHTPATH_SCREENSHOTS, 'sfo-fog-' + name + '-' + width + '.png')
        });
      }
    };
    const url = new URL(process.env.FLIGHTPATH_URL);
    url.search = new URLSearchParams({ recording: 'fog', severity: 'dense', compare: 'clear', airport: 'SFO', t: '3360', speed: '60' });
    await page.goto(url.href);
    await page.locator('.fc-count').first().waitFor();
    // Seek after loading to also exercise the comparison's link update.
    await page.locator('.fc-seek').evaluate(input => {
      input.value = '3500';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('.fc-pane a[href*="fog-profile"]').first().click();
    await ready();
    assert.equal(await el('time').inputValue(), '3500');
    assert.equal(await el('recording').inputValue(), 'dense');
    assert.equal(await el('3d').getAttribute('aria-pressed'), 'true');
    assert.equal(await el('extent').inputValue(), 'fog-profile');
    assert.equal(await el('fog-vis').textContent(), '<¼ mi');
    assert.match(await el('fog-runway').textContent(), /600–1,000 ft/);
    assert(await el('fog-pilot').isHidden(), 'the first pilot top report is still in the future');
    assert(await el('fog-scale').isVisible());
    const oblique = await sampleLayer(page);
    assert(oblique.count > 20, 'fog renders on the oblique map');
    await screenshot('oblique');
    await setSlider('time', 6300);
    assert.match(await el('fog-pilot').innerText(), /500 ft at 8:45 am/i);
    await screenshot('observed-top');
    await setSlider('time', 3500);

    await setSlider('pitch', 90);
    assert.equal(await el('pitch').inputValue(), '90');
    const profile = await sampleLayer(page);
    assert(profile.count > 20, 'visible fog at the exact horizon');
    assert(profile.bottom - profile.top > 2, 'fog occupies a band with visible height');
    assert(profile.top < profile.height * .70 - 2, 'fog rises above the local sea-level axis');
    assert.notEqual(profile.hash, oblique.hash, 'the same weather projects differently when seen from the side');
    await screenshot('horizon');

    await setSlider('time', 17760);
    assert.equal(await el('fog-vis').textContent(), '10 mi');
    assert.notEqual((await sampleLayer(page)).hash, profile.hash, 'the later profile changes as conditions evolve');
    await setSlider('time', 3500);
    assert.equal((await sampleLayer(page)).hash, profile.hash, 'seeking back reproduces the same volume');

    await el('layer-menu').locator('summary').click();
    await el('terrain').uncheck();
    assert.notEqual((await sampleLayer(page)).hash, profile.hash, 'removing relief updates fog occlusion in the paused frame');
    await el('terrain').check();
    assert.equal((await sampleLayer(page)).hash, profile.hash, 'restoring relief reproduces terrain occlusion');
    await el('sat').uncheck();
    assert(await el('fog-layer').isHidden());
    await el('sat').check();
    assert.equal((await sampleLayer(page)).hash, profile.hash, 'switching the weather layer back on restores the profile');
    await el('layer-menu').locator('summary').click();

    await setSlider('yaw', -40);
    const turned = await sampleLayer(page);
    assert(turned.count > 20 && turned.hash !== profile.hash, 'the side profile rotates with the landscape');

    url.search = new URLSearchParams({ recording: 'fog', airport: 'SFO', view: 'fog-profile', t: '2220' });
    await page.goto(url.href);
    await ready();
    assert.equal(await el('recording').inputValue(), 'fog');
    assert.equal(await el('fog-vis').textContent(), '<¼ mi');
    assert((await sampleLayer(page)).count > 20, 'November also has a visible side profile');
    assert.deepEqual(errors, []);
    console.log(browserType.name(), width, 'projected fog, true horizon, time travel, terrain camera and weather toggle passed');
  } finally {
    await browser.close();
  }
}

(async () => {
  await check(chromium, 1440);
  await check(webkit, 390);
})().catch(error => { console.error(error); process.exitCode = 1; });
