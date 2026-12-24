const assert = require("node:assert/strict"),
  { chromium, webkit } = require("playwright-core");
(async () => {
  for (const [engine, width] of [
    [chromium, 1440],
    [webkit, 390],
  ]) {
    const b = await engine.launch({ headless: true });
    try {
      const p = await b.newPage({
          viewport: { width, height: width < 500 ? 844 : 900 },
          reducedMotion: "reduce",
        }),
        faults = [];
      p.on("pageerror", (e) => faults.push(e.message));
      const el = (id) => p.locator("#bf-" + id);
      const go = async (q) => {
        await p.goto(
          process.env.FLIGHTPATH_URL +
            "?view=airport&airport=SFO&dimension=3&pitch=55&speed=1&" +
            q,
        );
        await p.waitForFunction(
          () => !document.querySelector("#bf-play").disabled,
        );
      };
      const seek = (t) =>
        el("time").evaluate((n, t) => {
          n.value = t;
          n.dispatchEvent(new Event("input", { bubbles: true }));
        }, t);
      await go("t=0");
      await el("search-open").click();
      await el("search-query").fill("UAL1116");
      const old = el("search-list")
        .getByRole("option")
        .filter({ hasText: "Recorded flight" })
        .first();
      assert(await old.isVisible());
      assert.match(await old.innerText(), /Jump to/);
      await old.click();
      assert.match(await el("follow-map").innerText(), /Following UAL1116/);
      assert(Number(await el("time").inputValue()) > 0);
      await seek(3600);
      assert.equal(await el("operator-air").innerText(), "10");
      assert.equal(await el("operator-ground").innerText(), "8");
      await seek(10400);
      assert(await el("follow-area").isVisible());
      assert.match(await el("follow-map").innerText(), /Following UAL1116/);
      assert.match(await el("detail-value").innerText(), /ft/);
      await el("follow-action").click();
      await p.waitForFunction(
        () => Number(document.querySelector("#bf-time").value) > 10400,
      );
      await el("play").click();
      await el("follow-map").click();
      assert(await el("flight-route").isVisible());
      await go("t=1300&track=~2b0823&follow=1");
      assert.match(await el("follow-map").innerText(), /Waiting for report/);
      assert.match(await el("follow-action").innerText(), /Next report/);
      await el("follow-action").click();
      assert.equal(await el("follow-map").getAttribute("aria-pressed"), "true");
      assert((await el("follow-map").innerText()).includes("Following"));
      assert(Number(await el("time").inputValue()) > 1700);
      await seek(3000);
      assert.match(await el("follow-map").innerText(), /Track ended/);
      assert.match(await el("follow-action").innerText(), /Last report/);
      await go("t=3000&track=~2b0a43&follow=1");
      assert.match(await el("follow-map").innerText(), /Before first report/);
      await el("follow-action").click();
      assert.match(await el("follow-map").innerText(), /Following/);
      await go("t=3600&track=aa1368");
      assert.equal(await el("follow").getAttribute("aria-pressed"), "false");
      await p.goto(
        process.env.FLIGHTPATH_URL +
          "?view=surface&airport=SFO&t=3600&dimension=3&pitch=55",
      );
      await p.waitForFunction(
        () => !document.querySelector("#bf-play").disabled,
      );
      await el("inspect").selectOption("aa1368");
      assert.match(await el("follow-map").innerText(), /Following UAL755/);
      assert.match(await el("route-from").innerText(), /SFO/);
      assert.match(await el("route-to").innerText(), /IAD/);
      assert.match(await el("wx-time").innerText(), /KSFO/);
      await seek(4371);
      assert.match(await el("detail-kind").innerText(), /airborne/i);
      assert.equal(await el("follow").getAttribute("aria-pressed"), "true");
      assert.deepEqual(faults, []);
      console.log({ engine: engine.name(), width, pass: true });
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
