const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium, webkit } = require('playwright-core');

const ready = "    $('play').disabled=false;";
const probe = `
const realTerrainRender = flightTerrainWasm.render.bind(flightTerrainWasm);
let allowTerrainWasm = true, usedTerrainWasm = false;
window.terrainElevations = () => {
  const edge=cityElevationGrid.east;
  return {
    metres:[[-122.44775,37.75160],[-122.596902,37.92404],[-121.914053,37.881651],
      [-122.373,37.621],[-122.33,37.72],[-122.633405,38.669183]]
      .map(([lon,lat])=>Math.round(landformElevation(lon,lat))),
    edgeDifference:Math.abs(landformElevation(edge-1e-8,37.5)-landformElevation(edge+1e-8,37.5))
  };
};
window.renderReservoir = () => {
  const oldX=centerX,oldY=centerY,lon=-122.419,lat=37.589;
  const canvas=document.createElement('canvas'),w=160,h=120,k=42000;
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const rgb=()=>Array.from(ctx.getImageData(w/2,h/2,1,1).data);
  try {
    centerX=lon;centerY=merc(lat);
    const metres=landformElevation(lon,lat);
    const angle=make3DView(w,h,k,lon,centerY,55,0,metres/.3048);
    paintLandform(ctx,angle,w,h,k);
    const orbit=rgb();
    ctx.fillStyle='#112c3f';ctx.fillRect(0,0,w,h);
    paintCityHillshade(ctx,w,h,(lng,latitude)=>[w/2+(lng-lon)*k,h/2+(centerY-merc(latitude))*k],k);
    const plan=rgb();
    paintFlightTerrain(ctx,{lon,lat,alt:(metres+80)/.3048,pitch:-55,heading:0,focal:85,near:1.5},w,h);
    return {orbit,plan,flight:rgb(),metres};
  } finally {centerX=oldX;centerY=oldY;flightSceneKey='';draw();}
};
flightTerrainWasm.render = (...args) => usedTerrainWasm = allowTerrainWasm && realTerrainRender(...args);
window.terrainSized = () => {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  return width <= window.innerWidth && W === width && H === height &&
    flightWorld.width === Math.round(width * pixelRatio) &&
    flightWorld.height === Math.round(height * pixelRatio) &&
    flightViewLandscape.screenWidth === width && flightViewLandscape.screenHeight === height;
};
window.terrainSnapshot = async allow => {
  allowTerrainWasm = allow;
  usedTerrainWasm = false;
  flightSceneKey = '';
  draw();
  const {image, depth, width, height, screenWidth, screenHeight} = flightViewLandscape;
  const used = usedTerrainWasm;
  const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2,'0')).join('');
  let ground = 0, sky = 0, valid = true, landPixel = -1, skyPixel = -1;
  for (let i = 0; i < depth.length; i++) {
    const alpha = image.data[i * 4 + 3];
    if (depth[i] === Infinity) {
      sky++; skyPixel = i;
      valid &&= alpha === 0;
    } else {
      ground++; landPixel = i;
      valid &&= alpha === 255 && Number.isFinite(depth[i]) && depth[i] > 0;
    }
  }
  function occluded(pixel, distance) {
    const x = (pixel % width + .5) * screenWidth / width;
    const y = (Math.floor(pixel / width) + .5) * screenHeight / height;
    return flightViewTerrainOccluded(x,y,distance);
  }
  valid &&= ground > 0 && sky > 0 && !occluded(skyPixel, 200000) &&
    !occluded(landPixel,depth[landPixel]) && occluded(landPixel,depth[landPixel] * 2 + 200);
  const fix=aircraftFollow.fix;
  const [pixels, distances] = await Promise.all([digest(image.data), digest(depth)]);
  return {used, valid, ground, sky, width, regional:withinDetailedGeography(fix.lon,fix.lat), pixels, distances};
};
`;

async function check(engine) {
  const browser = await engine.launch();
  try {
    const source = readFileSync(resolve(__dirname, '../openflightpath.html'), 'utf8');
    assert(source.includes(ready));
    const html = source.replace(ready, probe + ready);
    const approach = 'view=surface&airport=SFO&track=3c6703&t=2011&camera=cockpit&buildings=0';
    for (const availability of ['available', 'missing', 'blocked']) {
      const page = await browser.newPage({viewport:{width:1024,height:800}, reducedMotion:'reduce'});
      try {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(mode => {
          if (mode === 'missing') window.WebAssembly = undefined;
          if (mode === 'blocked') {
            window.blockedCompiles = 0;
            WebAssembly.instantiate = () => {
              window.blockedCompiles++;
              return Promise.reject(new WebAssembly.CompileError('Blocked by test policy'));
            };
          }
        }, availability);
        // Fulfill just the generated HTML. Any dependency on an external module fails.
        await page.route('**/*', route => route.request().isNavigationRequest()
          ? route.fulfill({contentType:'text/html',body:html}) : route.abort());
        const open = async query => {
          await page.goto('http://localhost/openflightpath.html?' + query);
          await page.waitForFunction(() => window.terrainSnapshot && !document.querySelector('#bf-play').disabled);
        };
        const compare = async label => {
          await page.waitForFunction(() => window.terrainSized());
          // Draw both versions in one browser task so a resize callback cannot
          // run between them. Web Crypto copies each buffer when digest is called.
          const [reference, candidate] = await page.evaluate(() =>
            Promise.all([window.terrainSnapshot(false),window.terrainSnapshot(true)]));
          const {used: js, valid, ...expected} = reference;
          assert(!js && valid, label + ' JS ground, sky and occlusion');
          const {used, valid: validActual, ...actual} = candidate;
          assert.equal(used, availability === 'available',label + ' renderer');
          assert(validActual, label + ' ground, sky and occlusion');
          assert.deepEqual(actual,expected,label + ' pixels and depth');
          return actual;
        };
        await open(approach);
        if (availability === 'available') {
          const field=await page.evaluate(()=>window.terrainElevations());
          // Rounded source pixels interpolated at Twin Peaks, Tamalpais, Diablo,
          // SFO, open water, and Saint Helena (outside the finer city inset).
          assert.deepEqual(field.metres,[274,786,1162,2,0,1196]);
          assert(field.edgeDifference<1,'the two grids meet on the same slope');
          const lake=await page.evaluate(()=>window.renderReservoir());
          assert(lake.metres>100,'San Andreas Lake occupies an elevated surface');
          assert(lake.orbit[2]>lake.orbit[0]+20 && lake.orbit[3]===255,'opaque water at reservoir elevation');
          assert.deepEqual(lake.plan,[17,44,63,255],'hillshade leaves the surveyed lake clear');
          assert(lake.flight[2]>lake.flight[0]+35,'flight renderer sees open water over the reservoir');
          await page.waitForFunction(async () => (await window.terrainSnapshot(true)).used);
        }
        const day = await compare('SFO approach ' + availability);
        if (availability === 'blocked') assert.equal(await page.evaluate(() => window.blockedCompiles),1);
        if (availability === 'available') {
          await page.locator('#bf-layer-menu summary').click();
          await page.locator('#bf-night').check();
          await page.locator('#bf-layer-menu summary').click();
          const night = await compare('SFO night');
          assert.notEqual(night.pixels,day.pixels);
          assert.equal(night.distances,day.distances);
          await page.locator('#bf-camera-mode').selectOption('chase');
          await page.setViewportSize({width:430,height:740});
          await page.waitForFunction(() => window.innerWidth === 430 && window.terrainSized());
          await compare('resized chase camera');
          await open('view=surface&airport=SFO&track=0d0b04&t=800&camera=cockpit&roads=0&terrain=0&buildings=0');
          await page.waitForFunction(async () => (await window.terrainSnapshot(true)).used);
          await compare('ground without roads or relief');
          await open('view=region&airport=SFO&track=782078&t=5306&camera=cockpit&buildings=0');
          await page.waitForFunction(async () => (await window.terrainSnapshot(true)).used);
          const offshore = await compare('distant flight');
          assert.equal(offshore.regional,false);
          const seek = t => page.locator('#bf-time').evaluate((input,time) => {
            input.value=time; input.dispatchEvent(new Event('input',{bubbles:true}));
          },t);
          await seek(2600);
          assert.equal((await compare('back over the Bay')).regional,true);
          await seek(5306);
          assert.deepEqual(await compare('return offshore'),offshore);
        }
        assert.deepEqual(errors,[]);
      } finally { await page.close(); }
    }
    console.log(engine.name(), 'terrain color, depth, occlusion and offline fallback passed');
  } finally { await browser.close(); }
}
(async () => {
  await check(chromium);
  await check(webkit);
})().catch(error => {console.error(error); process.exitCode=1;});
