/* The runways of the 3D page: smooth ground under them, and their lights.
   A runway is [x0, z0, x1, z1], the middle of its two ends in scene metres. */

// One straight slope for each runway. The survey heights are coarse, and some predate the runway, so the line follows
// most of its samples and ignores the rest; where two runways cross, they are pulled to the same height.
// known: the heights of both ends where the survey is older than the runway, by the runway's place in the list.
export function slopes(runways, height, known = {}) {
  const lines = runways.map(([x0, z0, x1, z1]) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(8, Math.round(L / 40));
    return { a: [x0, z0], d: [(x1 - x0) / L, (z1 - z0) / L], L, y: 0, k: 0, h: Array.from({ length: n + 1 }, (_, i) => { const s = i / n * L; return [s, height(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)]; }) };
  });
  const cross = [];
  lines.forEach((p, i) => lines.slice(i + 1).forEach((q) => {
    const det = p.d[0] * q.d[1] - p.d[1] * q.d[0]; if (Math.abs(det) < .1) return;
    const x = q.a[0] - p.a[0], z = q.a[1] - p.a[1], s = (x * q.d[1] - z * q.d[0]) / det, t = (x * p.d[1] - z * p.d[0]) / det;
    if (s > -80 && s < p.L + 80 && t > -80 && t < q.L + 80) cross.push([p, s, q, t]);
  }));
  for (let turn = 0; turn < 60; turn++) for (const r of lines) {
    let w = 0, s1 = 0, s2 = 0, y1 = 0, y2 = 0;
    const add = (s, y, m) => { w += m; s1 += m * s; s2 += m * s * s; y1 += m * y; y2 += m * y * s; };
    for (const [s, y] of r.h) add(s, y, turn ? 1 / Math.max(.3, Math.abs(y - r.y - r.k * s)) : 1);
    for (const [p, s, q, t] of cross) { if (p === r) add(s, q.y + q.k * t, r.h.length); if (q === r) add(t, p.y + p.k * s, r.h.length); }
    const det = w * s2 - s1 * s1; r.k = Math.max(-.02, Math.min(.02, (w * y2 - s1 * y1) / det)); r.y = (y1 - r.k * s1) / w;
  }
  for (const i in known) { const r = lines[i], [a, b] = known[i]; r.y = a; r.k = (b - a) / r.L; }
  return lines;
}
const place = (r, x, z) => { const u = x - r.a[0], v = z - r.a[1]; return [u * r.d[0] + v * r.d[1], u * r.d[1] - v * r.d[0]]; };     // along, and to the side

// Lays the ground of a square height map flat across every runway, easing back to the surveyed ground beyond it.
export function level(map, lines) {
  const { n, height, box: [bx, bz, side] } = map, cell = side / n, flat = 60 + cell * 1.5, ease = 260;
  const near = new Map();
  for (const r of lines) {
    const ends = [0, r.L].map((s) => [r.a[0] + r.d[0] * s, r.a[1] + r.d[1] * s]), pad = flat + ease;
    const lo = (k, b) => Math.max(0, Math.floor((Math.min(ends[0][k], ends[1][k]) - pad - b) / cell)), hi = (k, b) => Math.min(n - 1, Math.ceil((Math.max(ends[0][k], ends[1][k]) + pad - b) / cell));
    for (let j = lo(1, bz); j <= hi(1, bz); j++) for (let i = lo(0, bx); i <= hi(0, bx); i++) {
      const [s, x] = place(r, bx + (i + .5) * cell, bz + (j + .5) * cell), out = Math.hypot(Math.max(0, Math.abs(x) - flat), Math.max(0, -s - flat, s - r.L - flat));
      if (out >= ease) continue;
      const w = 1 - out / ease, o = j * n + i, e = near.get(o) || [0, 0, 0], m = w ** 6 + 1e-6; e[0] += m; e[1] += m * (r.y + r.k * Math.max(-flat, Math.min(r.L + flat, s))); e[2] = Math.max(e[2], w); near.set(o, e);
    }
  }
  for (const [o, [m, y, w]] of near) { if (height[o] < 0 && w < 1) continue; const k = w * w * (3 - 2 * w); height[o] += (y / m - height[o]) * k; map.lake[o] = w > .9 ? 0 : map.lake[o]; }
}

/* The lights, four numbers each: x, y, z and a code. The whole part of the code is the kind, the fraction the direction
   of landing they are made for, as a part of a full turn; many show a different color from each side. See LAMPV.
     20 white edge     21 edge: amber when landing this way, in the last 600 m     22 end bar: green ahead, red behind
     23 white middle   24 middle: red when landing this way, near the end          25 touchdown zone, white
     26 approach light 30-34 flashes that run toward the runway                    40-43 glide path, inner to outer */
export function lights(lines) {
  const out = [];
  for (const r of lines) {
    const big = r.L > 2100, mid = r.L > 1500, half = big ? 25 : 24;
    const put = (s, x, up, code) => out.push(r.a[0] + r.d[0] * s + r.d[1] * x, r.y + r.k * Math.max(-100, Math.min(r.L + 100, s)) + up, r.a[1] + r.d[1] * s - r.d[0] * x, code);
    const turn = (way) => { const a = Math.atan2(r.d[0] * way, -r.d[1] * way) / (Math.PI * 2); return Math.min(.998, a - Math.floor(a)); }, there = turn(1), back = turn(-1), amber = Math.min(600, r.L / 2);
    for (let i = 0, n = Math.round(r.L / 60); i <= n; i++) { const s = i / n * r.L; for (const x of [-half, half]) put(s, x, .5, s > r.L - amber ? 21 + there : s < amber ? 21 + back : 20); }
    for (const [way, dir] of [[1, there], [-1, back]]) {
      const from = (s) => way > 0 ? s : r.L - s;             // metres past this end's threshold; the pilot's left is on the side of way
      for (let x = -half + 2; x <= half - 2; x += 3.5) put(from(-3), x, .4, 22 + dir);
      if (mid) for (let i = 0; i < 4; i++) put(from(310), way * (half + 14 + i * 8), .9, 40 + i + dir);
      if (!big) continue;
      for (let s = 30; s <= 900; s += 30) for (const x of [-11, 11]) for (const o of [-1.5, 0, 1.5]) put(from(s), x + o, .15, 25 + dir);
      for (let i = 1; i <= 7; i++) for (let o = -2; o <= 2; o++) put(from(-61 * i), o * 1.1, 1, 26 + dir);
      for (let o = 5; o <= 15; o += 2) for (const q of [-1, 1]) put(from(-305), q * o, 1, 26 + dir);
      for (let i = 0; i < 5; i++) put(from(-61 * (8 + i)), 0, 1.2, 30 + i + dir);
    }
    if (big) for (let s = 30; s < r.L; s += 30) {            // the middle: red and white in turn from 900 m, all red from 300 m
      const red = (left) => left < 300 || (left < 900 && Math.round(s / 30) % 2 === 0);
      put(s, 0, .1, red(r.L - s) ? 24 + there : red(s) ? 24 + back : 23);
    }
  }
  return out;
}
