const { chromium, webkit } = require("playwright-core"),
  assert = require("node:assert/strict");
const engines = process.argv.includes("chromium")
  ? [chromium]
  : process.argv.includes("webkit")
    ? [webkit]
    : [chromium, webkit];
const base = process.env.FLIGHTPATH_URL + "?",
  leaks = [];
const probe = `
window.orbitQA={
 project(a){return projectTrack(...a)},status(){return {yaw,pitch,zoom,follow:aircraftFollowId(),selected,time,W,H}},
 feasible(x,y){const b=canvas.getBoundingClientRect();return Number.isFinite(x)&&Number.isFinite(y)&&x>16&&x<W-16&&y>24&&y<H-24&&document.elementFromPoint(b.x+x,b.y+y)===canvas},
 pick(which){
  const feasible=window.orbitQA.feasible, dst=(x,y)=>Math.hypot(x-W/2,y-H/2);
  if(which==='blank'){
   for(let x=40;x<W-20;x+=26)for(let y=50;y<H-20;y+=35){
     if(!feasible(x,y))continue;
     const w=resolveOrbitHit(x,y);
     if(w?.kind==='ground'||w?.kind==='terrain')return {id:'blank',a:[w.lon,w.lat,w.alt],at:[x,y],screen:[x,y]};
   }
   throw Error('No visible blank ground');
  }
  if(which==='terrain'||which==='water'){
   const positions=[[-122.3625,37.6385,0],[-122.347,37.628,0],[-122.357,37.635,0],[-122.365,37.641,0],[-122.344,37.647,0],[-122.33,37.648,0],[-122.33,37.62,0],[-122.348,37.614,0]];
   for(const a of positions){const screen=projectTrack(...a);if(feasible(...screen)&&resolveOrbitHit(...screen)?.kind==='ground')return {id:'bay water',a,screen,at:screen}}
   throw Error('could not see water');
  }
  if(which==='tower'){
    const a=[data.sfoTower.lon,data.sfoTower.lat,airfieldElevation('SFO')+data.sfoTower.heightFt];
    if(!towerLabelBox)throw Error('tower label hidden');
    const [l,t,r,b]=towerLabelBox,at=[(l+r)/2,(t+b)/2];
    return {id:'SFO tower',a,screen:projectTrack(...a),at};
  }
  let candidates=[];
  if(which==='label')for(const {point:p,bounds} of trafficPickBoxes){
    if(!p||p.segment.kind||p.displayAlt<500)continue;const a=[p.lon,p.lat,p.displayAlt];
    const [l,t,r,b]=bounds,at=[r-6,(b+t)/2];if(feasible(...at)&&mapTrafficTarget(...at,false)?.points[0]?.segment.id===p.segment.id)candidates.push({id:p.segment.id,screen:projectTrack(...a),a,at});
  }else for(const p of hit){
    const c=mapTrafficTarget(p.x,p.y,false);
    if(which==='self' ? p.segment.id!==selected : (p.segment.id===selected||p.segment.kind||p.displayAlt<600))continue;
    if(!feasible(p.x,p.y)||c?.points[0]?.segment.id!==p.segment.id)continue;
    if(which!=='self' && dst(p.x,p.y)<25)continue;
    if(which!=='self' && hit.some(q=>q!==p && Math.hypot(q.x-p.x,q.y-p.y)<9))continue;
    candidates.push({id:p.segment.id,screen:[p.x,p.y],a:[p.lon,p.lat,p.displayAlt],at:[p.x,p.y]});
  }
  const item=candidates.sort((a,b)=>b.a[2]-a.a[2])[0];
  if(!item)throw Error('No usable '+which+' targets in view '+W+'×'+H+' at pitch '+pitch+' ('+hit.length+' visible)');
  return item
 },
 track(id){const p=hit.find(p=>p.segment.id===id);return p?[p.x,p.y]:null}
};
`;
async function run(engine) {
  const type = engine.name(),
    b = await engine.launch({ headless: true });
  try {
    const p = await b.newPage({
      viewport: process.argv.includes("mobile")
        ? { width: 390, height: 844 }
        : { width: 1360, height: 900 },
      reducedMotion: "reduce",
    });
    const errors = [],
      out = [];
    p.on("pageerror", (e) => errors.push(e.stack));
    await p.route("**/openflightpath.html*", async (route) => {
      const res = await route.fetch(),
        html = await res.text(),
        marker = "    $('play').disabled=false;";
      assert(html.includes(marker));
      await route.fulfill({
        response: res,
        body: html.replace(marker, probe + marker),
      });
    });
    const go = async (params) => {
      await p.goto(base + params);
      await p.waitForFunction(
        () => window.orbitQA && !document.querySelector("#bf-play").disabled,
      );
    };
    const get = (which) => p.evaluate((v) => window.orbitQA.pick(v), which);
    const st = () => p.evaluate(() => window.orbitQA.status());
    const check = async (
      id,
      target,
      { limit = 0.6, position, old, sign, keepFollow } = {},
    ) => {
      const point = await p.evaluate(
        (a) => window.orbitQA.project(a),
        target.a,
      );
      const want = position || target.screen,
        drift = Math.hypot(point[0] - want[0], point[1] - want[1]),
        now = await st();
      const result = {
        engine: type,
        id,
        target: target.id,
        pitch: now.pitch,
        yaw: Math.round(now.yaw * 10) / 10,
        drift: +drift.toFixed(3),
        follow: now.follow,
      };
      out.push(result);
      console.log(JSON.stringify(result));
      assert(Number.isFinite(drift));
      assert(drift <= limit, "orbit drift " + JSON.stringify(result));
      if (old) assert(Math.abs(now.yaw - old.yaw) > 1, "turn missing " + id);
      if (sign !== undefined) assert.equal(Math.sign(now.yaw - old.yaw), sign);
      if (keepFollow !== undefined) assert.equal(now.follow, keepFollow);
    };
    async function native(which, deg, scale = 1, offset = [0, 0], doc = false) {
      const target = await get(which),
        old = await st();
      await p.evaluate(
        ({ at, deg, scale, offset, doc }) => {
          const map = document.querySelector("#bf-map"),
            r = map.getBoundingClientRect(),
            surface = doc ? document : map;
          const send = (name, rotation, scale, x, y) => {
            const e = new Event(name, { bubbles: true, cancelable: true });
            Object.assign(e, {
              clientX: r.left + x,
              clientY: r.top + y,
              rotation,
              scale,
            });
            surface.dispatchEvent(e);
            if (!e.defaultPrevented) throw Error(name + " ignored");
          };
          send("gesturestart", 0, 1, ...at);
          for (let i = 1; i <= 4; i++) {
            const f = i / 4;
            send(
              "gesturechange",
              deg * f,
              1 + (scale - 1) * f,
              at[0] + offset[0] * f,
              at[1] + offset[1] * f,
            );
          }
          send("gestureend", deg, scale, at[0] + offset[0], at[1] + offset[1]);
        },
        { at: target.at, deg, scale, offset, doc },
      );
      return { target, old };
    }
    async function wheel(which) {
      const target = await get(which),
        old = await st();
      await p.evaluate((at) => {
        const m = document.querySelector("#bf-map"),
          r = m.getBoundingClientRect();
        m.dispatchEvent(
          new WheelEvent("wheel", {
            deltaX: 94,
            clientX: r.x + at[0],
            clientY: r.y + at[1],
            bubbles: true,
            cancelable: true,
          }),
        );
      }, target.at);
      await p.waitForTimeout(70);
      return { target, old };
    }
    async function drag(which) {
      const target = await get(which),
        old = await st(),
        map = await p.locator("#bf-map").boundingBox();
      const sx = map.x + target.at[0],
        sy = map.y + target.at[1],
        dx = target.at[0] > old.W / 2 ? -62 : 62;
      await p.mouse.move(sx, sy);
      await p.keyboard.down("Shift");
      await p.mouse.down();
      await p.mouse.move(sx + dx, sy - 14, { steps: 5 });
      await p.mouse.up();
      await p.keyboard.up("Shift");
      return { target, old };
    }
    async function touch(which, shift = 0) {
      const target = await get(which),
        old = await st();
      await p.evaluate(
        async ({ at, shift }) => {
          const map = document.querySelector("#bf-map"),
            r = map.getBoundingClientRect(),
            [x, y] = at,
            D = 27;
          const send = (name, id, rad, spread) => {
            const side = id === 61 ? -1 : 1,
              e = new PointerEvent(name, {
                pointerType: "touch",
                isPrimary: id === 61,
                pointerId: id,
                button: 0,
                buttons: name === "pointerup" ? 0 : 1,
                clientX:
                  r.x +
                  x +
                  shift * (rad / 0.44) +
                  side * spread * Math.cos(rad),
                clientY: r.y + y + side * spread * Math.sin(rad),
                bubbles: true,
                cancelable: true,
              });
            map.dispatchEvent(e);
          };
          for (const id of [61, 62]) send("pointerdown", id, 0, D);
          for (let i = 1; i <= 4; i++) {
            for (const id of [61, 62])
              send("pointermove", id, i * 0.11, D + i * 2);
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
          }
          for (const id of [61, 62]) send("pointerup", id, 0.44, D + 8);
        },
        { at: target.at, shift },
      );
      return { target, old };
    }
    const regional = (pitch, other = "") =>
      "view=airport&airport=SFO&t=3600&dimension=3&pitch=" +
      pitch +
      "&yaw=28" +
      other;
    await go(regional(55));
    let v = await native("air", 38, 1.19, [0, 0], true);
    await check("native airborne twist + pinch", v.target, {
      old: v.old,
      sign: -1,
    });
    await go(regional(55));
    v = await wheel("label");
    await check("off-center callsign hover wheel", v.target, { old: v.old });
    await go(regional(83));
    v = await drag("air");
    await check("shift-drag airborne oblique tilt+orbit", v.target, {
      old: v.old,
      limit: 1.6,
    });
    await go(regional(90));
    v = await native("air", -41, 1.17);
    await check("horizon turn and zoom", v.target, { old: v.old, limit: 1.6 });
    await go(regional(55));
    v = await touch("air");
    await check("touch twist+pinch off-center airborne", v.target, {
      old: v.old,
      limit: 1.8,
    });
    await go(
      "view=surface&airport=SFO&t=3600&dimension=3&pitch=55&yaw=26&landmark=tower",
    );
    v = await native("tower", 25, 1.11);
    await check("SFO tower label", v.target, { old: v.old, limit: 1 });
    await go(regional(55));
    v = await native("water", -27, 1.06);
    await check("bay water under oblique camera", v.target, {
      old: v.old,
      limit: 1,
    });
    await go("view=surface&airport=SFO&t=3600&dimension=2&yaw=28");
    v = await native("water", 27, 1.08);
    await check("rotated planar water", v.target, { old: v.old });
    await go(regional(55, "&track=a12429&follow=1"));
    v = await native("self", 25, 1.2);
    await check("own aircraft follow preserved", v.target, {
      old: v.old,
      keepFollow: "a12429",
    });
    await go(regional(55, "&track=a12429&follow=1"));
    v = await native("air", -26);
    await check("other aircraft takes pivot", v.target, {
      old: v.old,
      keepFollow: "",
    });
    const current = await st();
    assert.equal(current.selected, "a12429");
    await go(regional(60));
    const hovered = await get("air"),
      prior = await st(),
      r = await p.locator("#bf-map").boundingBox();
    await p.mouse.move(r.x + hovered.at[0], r.y + hovered.at[1]);
    await p.evaluate(() => {
      for (const [type, rotation] of [
        ["gesturestart", 0],
        ["gesturechange", 34],
        ["gestureend", 34],
      ]) {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(e, { clientX: 0, clientY: 0, rotation, scale: 1 });
        document.dispatchEvent(e);
        assertHandled(e);
        function assertHandled(ev) {
          if (!ev.defaultPrevented) throw Error("Unclaimed " + type);
        }
      }
    });
    await check("native document twist from hovering pointer", hovered, {
      old: prior,
      limit: 1.6,
    });
    await go(regional(60));
    const watched = await get("air"),
      angleBefore = await st(),
      bounds = await p.locator("#bf-map").boundingBox();
    await p.mouse.move(bounds.x + watched.at[0], bounds.y + watched.at[1]);
    await p.locator("#bf-yaw").evaluate((node) => {
      node.value = "70";
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await check("camera angle control keeps hovered aircraft", watched, {
      old: angleBefore,
      limit: 1.6,
    });
    await go(regional(55, "&speed=10"));
    const moving = await get("air");
    const live = await p.evaluate(async ({ at, id, screen }) => {
      const map = document.querySelector("#bf-map"),
        r = map.getBoundingClientRect();
      const send = (type, rotation) => {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(e, {
          rotation,
          scale: 1,
          clientX: r.left + at[0],
          clientY: r.top + at[1],
        });
        map.dispatchEvent(e);
      };
      const play = document.querySelector("#bf-play"),
        t0 = window.orbitQA.status().time;
      send("gesturestart", 0);
      play.click();
      const errors = [];
      for (let i = 1; i <= 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 65));
        send("gesturechange", i * 6);
        const place = window.orbitQA.track(id);
        if (!place) throw Error("Live aircraft lost");
        errors.push(Math.hypot(place[0] - screen[0], place[1] - screen[1]));
      }
      send("gestureend", 36);
      play.click();
      return { errors, elapsed: window.orbitQA.status().time - t0 };
    }, moving);
    const drift = Math.max(...live.errors);
    console.log(
      JSON.stringify({
        engine: type,
        id: "tracking moving aircraft during native gesture",
        drift: +drift.toFixed(3),
        elapsed: live.elapsed,
      }),
    );
    assert(live.elapsed > 1, "time did not advance");
    assert(drift < 1.5, "live aircraft drift " + JSON.stringify(live));
    await go(regional(55, "&track=a12429&follow=1"));
    const self = await get("self");
    v = await native("blank", 25, 1.12);
    await check("following own aircraft while twisting blank terrain", self, {
      old: v.old,
      keepFollow: "a12429",
    });
    await go(regional(55));
    v = await touch("air", 24);
    await check(
      "two touch contacts twist and translate the aircraft with their midpoint",
      v.target,
      {
        old: v.old,
        position: [v.target.screen[0] + 24, v.target.screen[1]],
        limit: 1.8,
      },
    );
    assert.deepEqual(errors, []);
    return out;
  } finally {
    await b.close();
  }
}
(async () => {
  for (const e of engines) {
    try {
      await run(e);
    } catch (err) {
      console.error(err);
      leaks.push(err);
    }
  }
  if (leaks.length) process.exitCode = 1;
})();
