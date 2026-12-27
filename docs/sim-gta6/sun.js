/* Where the sun stands, from the date, time and place: the low-precision formulas of the Astronomical Almanac, good to
   about 0.01 degrees, with the lift the air gives near the horizon. Angles are radians, az clockwise from true north. */
const D = Math.PI / 180;
export function sunAt(unix, lat, lon) {
  const n = unix / 86400 - 10957.5, g = (357.528 + .9856003 * n) * D, L = 280.46 + .9856474 * n;
  const l = (L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D, e = (23.439 - 4e-7 * n) * D;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const h = (280.46062 + 360.98564737 * n + lon) * D - ra, p = lat * D;
  const el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(p) - Math.cos(dec) * Math.sin(p) * Math.cos(h));
  const deg = el / D, lift = deg > -1 ? 1.02 / Math.tan((deg + 10.3 / (deg + 5.11)) * D) / 60 : 0;
  return { az: (az + 2 * Math.PI) % (2 * Math.PI), el: el + lift * D };
}
// The moment on the same local day when the sun is highest, or, in the afternoon, comes down to an elevation.
export function noon(unix, lat, lon) {
  const day = Math.floor((unix + lon * 240) / 86400) * 86400 - lon * 240; let best = day;
  for (let s = 10 * 3600; s <= 14 * 3600; s += 60) if (sunAt(day + s, lat, lon).el > sunAt(best, lat, lon).el) best = day + s;
  return best;
}
export function falls(unix, lat, lon, el) {
  let a = noon(unix, lat, lon), b = a + 10 * 3600; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (sunAt(m, lat, lon).el > el) a = m; else b = m; } return a;
}
