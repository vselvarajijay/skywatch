/* What a crew does around a runway: gear, flaps, spoilers and lights. The recordings hold position and altitude only, so
   this follows the usual airline steps, timed from the recorded landing or takeoff. Heights are metres above the
   runway, times seconds into the hour. */
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const FT = .3048, GEAR = 2000 * FT;
const APPROACH = [[3000, .15], [2300, .4], [1700, .7], [1300, 1]];     // feet above the runway, flaps from there on

// t: samples on an even grid with sy (metres), ry (as recorded), down (1 on the ground), begin, step, n
// base(i): the height of the aircraft standing on the ground at sample i
export function plan(t, base, fixed) {
  const at = (i) => t.begin + i * t.step, { n, down, ry } = t, lands = [], lifts = [], last = n - 1;
  for (let i = 1; i < n; i++) {
    if (down[i] && !down[i - 1]) {
      let j = i - 1; while (j > 0 && !down[j - 1] && i - j < 4) j--;
      const h = ry[i - 1] - base(i), rate = i - 1 > j ? Math.max(2, (ry[j] - ry[i - 1]) / ((i - 1 - j) * t.step)) : 3.5; lands.push({ t: at(i - 1) + clamp(h / rate, 1, t.step), y: base(i), i });
    } else if (!down[i] && down[i - 1]) {
      let j = i; while (j < last && !down[j + 1] && j - i < 2) j++;
      const h = ry[i] - base(i - 1), rate = j > i ? Math.max(3, (ry[j] - ry[i]) / ((j - i) * t.step)) : 8; lifts.push({ t: at(i) - clamp(h / rate, 1, t.step), y: base(i - 1), i });
    }
  }
  // tracks that begin just after a takeoff or end just before a landing
  const near = (a, b) => (ry[b] - ry[a]) / ((b - a) * t.step);
  if (n > 3 && !down[last]) { const h = ry[last] - base(last), v = -near(last - 3, last); if (h < 460 && v > 1) lands.push({ t: at(last) + h / v, y: base(last), i: n, unseen: 1 }); }
  if (n > 3 && !down[0]) { const h = ry[0] - base(0), v = near(0, 3); if (h < 460 && v > 1.5) lifts.unshift({ t: at(0) - h / v, y: base(0), i: 0, unseen: 1 }); }

  const gear = [], flaps = [], spoilers = [], wait = (i) => (Math.sin(i * 12.9898 + t.begin) * 43758.5453 % 1) * 8;      // crews differ by a few seconds
  let start = down[0] ? 1 : 0, set = 0;
  for (const g of lands) {
    const before = lifts.filter((l) => l.t < g.t).pop(), from = before ? before.t : -Infinity;
    const passing = (h) => { let j = Math.min(last, g.i - 1); while (j >= 0 && at(j) > from && ry[j] - g.y < h) j--; if (j < 0) return null; if (at(j) <= from) return Math.max(from + 70, g.t - 110 * h / GEAR); const a = ry[j] - g.y, b = j < last && j + 1 < g.i ? ry[j + 1] - g.y : 0; return at(j) + t.step * clamp((a - h) / (a - b || 1), 0, 1); };
    const low = passing(GEAR); if (low === null) start = 1; else gear.push([Math.min(low + wait(g.i), g.t - 40), 1, 12]);
    for (const [h, v] of APPROACH) { const s = passing(h * FT); if (s === null) set = Math.max(set, v); else flaps.push([s, v, 9]); }
    flaps.push([g.t + 40, 0, 20]); spoilers.push([g.t + .6, 1, 1], [g.t + 30, 0, 2]);
  }
  for (const l of lifts) {
    const cross = (h) => { let j = l.i; while (j < last && ry[j] - l.y < h) j++; return Math.max(l.t + 12, at(j)); };
    gear.push([l.t + 4 + Math.abs(wait(l.i)) / 4, 0, 10]); if (l.unseen) { start = 1; set = .35; }
    if (!l.unseen && l.t - t.begin < 260) set = Math.max(set, .35); else flaps.push([l.t - 240, .35, 9]);
    flaps.push([cross(1000 * FT), .15, 8], [cross(3000 * FT), 0, 8]);
  }
  for (const k of [gear, flaps, spoilers]) k.sort((a, b) => a[0] - b[0]);
  return { lands, lifts, gear, flaps, spoilers, start, set, fixed };
}
const value = (list, from, s) => { let v = from; for (const [t, to, long] of list) { if (s < t) break; v += (to - v) * ease((s - t) / long); } return v; };

// Is it on the ground at this moment?
export const grounded = (t, p, s) => {
  let on = !!t.down[0], when = -Infinity; for (const g of p.lands) if (g.t <= s && g.t > when) { on = true; when = g.t; } for (const l of p.lifts) if (l.t <= s && l.t > when) { on = false; when = l.t; } return on;
};
// The recorded altitude comes in steps of 100 feet, every 20 s. Close to the runway the height is drawn as a steady
// descent to the touchdown, with a flare, and as a climb away from the liftoff; elsewhere y is returned as it is.
export function height(t, p, s, y, smooth) {
  for (const g of p.lands) if (!g.unseen && s <= g.t && s > g.t - 60) {
    const a = Math.max(g.t - 60, t.begin, ...p.lifts.filter((l) => l.t < g.t).map((l) => l.t + 40)); if (s < a) continue;
    const h = Math.max(0, smooth(a) - g.y), u = (s - a) / (g.t - a || 1); return g.y + h * (1 - u) ** 1.12;
  }
  for (const l of p.lifts) if (!l.unseen && s >= l.t && s < l.t + 40) { const b = Math.min(l.t + 40, t.end); return l.y + Math.max(0, smooth(b) - l.y) * ((s - l.t) / (b - l.t || 1)) ** 1.3; }
  return y;
}
// Everything that moves or shines at time s. above: metres over the ground; nose: how far it points above its path.
export function state(t, p, s, above, quick) {
  const on = grounded(t, p, s), gear = p.fixed ? 1 : value(p.gear, p.start, s), flaps = value(p.flaps, p.set, s);
  const down = p.lands.find((g) => Math.abs(s - g.t) < 60), up = p.lifts.find((l) => Math.abs(s - l.t) < 60);
  let nose = on ? 0 : .035 + .02 * flaps * (gear > .5 ? 1 : 0);
  if (down) nose = s < down.t ? nose + .035 * ease((s - down.t + 5) / 5) : .09 * (1 - ease((s - down.t) / 6));
  if (up) nose = s < up.t ? .1 * ease((s - up.t + 3) / 3) : Math.max(nose, .1 * (1 - ease((s - up.t) / 14)));
  const doors = p.fixed ? 0 : clamp(gear * 5, 0, 1), roll = (down && s > down.t && s < down.t + 35) || (up && s < up.t && s > up.t - 40);
  return { gear, doors, flaps, spoilers: value(p.spoilers, 0, s), nose, on, land: on ? (roll ? 1 : 0) : above < 10000 * FT ? 1 : 0, taxi: gear > .9 && (on ? quick : above < 1200) ? 1 : 0 };
}
