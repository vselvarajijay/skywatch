const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ headless: true });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const go = async (t) => {
      await p.goto(
        process.env.FLIGHTPATH_URL +
          "?view=surface&airport=SFO&dimension=3&pitch=55&t=" +
          t +
          "&track=0d0b04",
      );
      await p.waitForFunction(
        () => !document.querySelector("#bf-play").disabled,
      );
      await p.waitForTimeout(100);
    };
    const el = (id) => p.locator("#bf-" + id),
      set = async (v) =>
        el("time").evaluate((e, v) => {
          e.value = v;
          e.dispatchEvent(new Event("input"));
        }, v);
    await go(2455);
    for (let v = 2455; v <= 2468; v++) {
      await set(v);
      assert.equal(
        await el("selected").getAttribute("data-fix"),
        "present",
        String(v),
      );
    }
    console.log(
      "takeoff",
      await el("detail-id").textContent(),
      await el("detail-value").textContent(),
    );
    await go(800);
    assert.equal(await el("selected").getAttribute("data-fix"), "present");
    const trace = await el("selected").innerText();
    assert(trace.toLowerCase().includes("parked"), trace);
    console.log("parked aircraft", trace.slice(0, 155));
    assert.equal(errors.length, 0);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
