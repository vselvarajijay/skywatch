/* The aircraft of the 3D page, built from each type's real wingspan, length, cabin width and engines (metres).
   sizeOf(type) is its span over 36 m; build(type) makes its mesh, in units where every span is 36.
   A vertex is position, normal, material, and its place on a reference airliner: the paint is drawn in those terms, so
   an airline's tail, name and windows fit every shape. Then what it turns with: a hinge point, the moving part (-1 none)
   and the hinge's axis, as long as the full turn in radians. x is right, y up, z aft. */
export const PARTS = ['gear', 'doors', 'flaps', 'spoilers', 'ailerons', 'elevator', 'rudder'];

// kind: J jets under the wing, Q four of them, R jets at the back, B business jet, M three jets, H high-wing single,
// L low-wing single, T twin propeller, U high-wing twin propeller, G glider, C helicopter
const SIZES = `J B737 35.8 33.6 3.76|J B738 35.8 39.5 3.76|J B739 35.8 42.1 3.76|J B37M 35.9 35.6 3.76|J B38M 35.9 39.5 3.76|J B39M 35.9 42.2 3.76|J B736 35.8 31.2 3.76|J B733 28.9 33.4 3.76|J B734 28.9 36.4 3.76
J A318 34.1 31.4 3.95|J A319 35.8 33.8 3.95|J A320 35.8 37.6 3.95|J A321 35.8 44.5 3.95|J A19N 35.8 33.8 3.95|J A20N 35.8 37.6 3.95|J A21N 35.8 44.5 3.95|J BCS1 35.1 35 3.5|J BCS3 35.1 38.7 3.5
J E170 26 29.9 3|J E75S 26 31.7 3|J E75L 28.7 31.7 3|J E190 28.7 36.2 3|J E195 28.7 38.7 3|J E290 33.7 36.2 3|J E295 35.1 41.5 3|J B752 38 47.3 3.76|J B753 38 54.4 3.76
J B762 47.6 48.5 5.03|J B763 47.6 54.9 5.03|J B764 51.9 61.4 5.03|J B772 60.9 63.7 6.2|J B77L 64.8 63.7 6.2|J B773 60.9 73.9 6.2|J B77W 64.8 73.9 6.2|J B788 60.1 56.7 5.77|J B789 60.1 62.8 5.77|J B78X 60.1 68.3 5.77
J B779 71.8 76.7 6.2|J A306 44.8 54.1 5.64|J A310 43.9 46.7 5.64|J A332 60.3 58.8 5.64|J A333 60.3 63.7 5.64|J A338 64 58.8 5.64|J A339 64 63.7 5.64|J A359 64.8 66.8 5.96|J A35K 64.8 73.8 5.96
Q B742 59.6 70.7 6.5|Q B744 64.4 70.7 6.5|Q B748 68.4 76.3 6.5|Q A342 60.3 59.4 5.64|Q A343 60.3 63.7 5.64|Q A346 63.5 75.4 5.64|Q A388 79.8 72.7 7.6|Q C17 51.7 53 6.9|Q K35R 39.9 41.5 3.76
M MD11 51.7 61.2 6|M DC10 50.4 55.5 6|M F900 21.4 20.2 2.5|M FA50 18.9 18.5 2.1|M FA7X 26.2 23.4 2.5|M FA8X 26.3 24.5 2.5
R B712 28.4 37.8 3.34|R MD82 32.9 45.1 3.34|R MD83 32.9 45.1 3.34|R MD88 32.9 45.1 3.34|R CRJ1 21.2 26.8 2.7|R CRJ2 21.2 26.8 2.7|R CRJ7 23.2 32.3 2.7|R CRJ9 24.9 36.2 2.7|R CRJX 26.2 39.1 2.7|R E135 20 26.3 2.28|R E145 20 29.9 2.28|R E45X 21 29.9 2.28
B GLF4 23.7 26.9 2.4|B GLF5 28.5 29.4 2.4|B GLF6 30.4 30.4 2.7|B GA5C 26.3 27.8 2.5|B GA6C 28.8 29.3 2.5|B GLEX 28.7 30.3 2.7|B GL5T 28.7 29.5 2.7|B GL7T 31.7 33.9 2.7|B G280 19.2 20.3 2.3|B GALX 17.7 19 2.3
B CL30 19.5 20.9 2.2|B CL35 21 20.9 2.2|B CL60 19.6 20.9 2.7|B C25A 15.1 14.5 1.6|B C25B 16.3 15.6 1.6|B C25C 15.5 16.3 1.6|B C510 13.2 12.4 1.5|B C525 14.3 13 1.6|B C550 15.9 14.4 1.6|B C560 15.9 14.9 1.6|B C56X 17.2 16 1.9|B C680 19.3 19.4 1.9|B C68A 22.1 19 2.1|B C700 21 22.3 2.1|B C750 19.4 22 2
B E50P 12.3 12.8 1.6|B E55P 16.2 15.7 1.7|B E545 21.5 19.7 2.2|B E550 21.5 20.7 2.2|B F2TH 21.4 20.2 2.5|B H25B 16.5 15.6 1.9|B LJ35 12 14.8 1.6|B LJ45 14.6 17.6 1.7|B LJ60 13.4 17.9 1.8|B LJ75 15.5 17.7 1.7|B PC24 17 16.8 1.9|B BE40 13.3 14.8 1.7|B HDJT 12.1 13 1.6
H C150 10.2 7.3 1.1|H C152 10.2 7.3 1.1|H C162 9.1 6.9 1.1|H C172 11 8.3 1.15|H C72R 11 8.3 1.15|H C182 11 8.8 1.2|H C208 15.9 11.5 1.7|H DHC2 14.6 9.2 1.4|H DHC3 17.7 12.8 1.6|H PA18 10.7 6.9 .9|H J3 10.7 6.8 .9
L P28A 10.7 7.3 1.2|L P28R 10.8 7.5 1.2|L SR20 11.7 7.9 1.3|L SR22 11.7 7.9 1.3|L S22T 11.7 7.9 1.3|L DA40 11.9 8.1 1.2|L M20P 11 7.5 1.15|L M20T 11 8.2 1.15|L BE33 10.2 7.8 1.2|L BE35 10.2 8.1 1.2|L BE36 10.2 8.4 1.2|L PC12 16.3 14.4 1.7|L TBM7 12.7 10.6 1.4|L TBM8 12.7 10.7 1.4|L TBM9 12.8 10.7 1.4|L P46T 13.1 9 1.4|L PA46 13.1 8.8 1.4|L EPIC 13.1 10.9 1.5
T C310 11.3 9 1.3|T C340 11.6 10.5 1.4|T C402 13.4 11.1 1.4|T C414 13.4 11.1 1.4|T C421 12.5 11.1 1.4|T BE55 11.5 8.5 1.2|T BE58 11.5 9.1 1.2|T PA34 11.9 8.7 1.2|T PA30 11 7.7 1.2|T PA31 12.4 9.9 1.4|T DA42 13.4 8.6 1.2|T DA62 14.6 9.2 1.3|T BE9L 15.3 10.8 1.5|T BE20 16.6 13.3 1.6|T B350 17.7 14.2 1.6|T B190 17.7 17.6 1.6|T SW4 17.4 18.1 1.7
U C408 22 16.7 2|U P212 11.4 8.7 1.4|U DH8A 25.9 22.3 2.7|U DH8C 27.4 25.7 2.7|U DH8D 28.4 32.8 2.7|U AT43 24.6 22.7 2.9|U AT72 27.1 27.2 2.9|U AT76 27.1 27.2 2.9|U C130 40.4 29.8 4.3|U V22 25.8 17.5 2.4|U DHC6 19.8 15.8 1.8
C R22 7.7 6.5 1.1|C R44 10.1 9 1.3|C R66 10.1 9 1.5|C B06 10.2 9.5 1.3|C B407 10.7 10 1.4|C B429 11 11.7 1.6|C EC30 10.7 10.7 1.9|C EC35 10.2 10.2 1.6|C EC45 11 10.2 1.7|C AS50 10.7 10.9 1.6|C H500 8 7.6 1.3|C H60 16.4 15.3 2.4|C H47 18.3 15.5 3.8|C S76 13.4 13.2 2`;
const TYPES = Object.fromEntries(SIZES.split(/[|\n]/).map((s) => { const [kind, ty, ...n] = s.split(' '), [S, L, W] = n.map(Number); return [ty, { kind, S, L, W }]; }));
// Types without an entry of their own take the closest shape.
const LIKE = [[/^(P8|E737|E3|E6)$/, 'B738'], [/^(C30J|L382)$/, 'C130'], [/^(BE30|P180)$/, 'B350'], [/^(BE99|BE10|AC90|MU2)$/, 'BE9L'], [/^(J328|C240|D328|SB20)$/, 'DH8A'], [/^DC3$/, 'C421'], [/^DH3T$/, 'DHC3'], [/^GL(ST|AS)$/, 'C172'],
  [/^(C82R|T210|C210|P210|C177)$/, 'C72R'], [/^(P32R|PA24)$/, 'P28R'],
  [/^(PA2[58]|BE7[17]|BE2\d|T28|F260)$/, 'P28A'], [/^(C650|G150|C501|C55B)$/, 'C56X'], [/^(H64|UH1Y?|A169|NH90)$/, 'H60'], [/^B505$/, 'B06'],
  [/^(A3|B7|BCS)/, 'B738'], [/^E[12]\d/, 'E75L'], [/^CRJ/, 'CRJ9'], [/^MD[89]/, 'MD88'], [/^A12|^(C5M|C5|A400|A225)$/, 'C17'], [/^(GLID|AS[GHKW2]|DG|LS\d|DISC|VENT|NIMB|JS\d|ARCU|PIPI|DUOD)/, 'GLID'],
  [/^(GL|G[56A])/, 'GLF5'], [/^(CL|FA|F2|H25|C68|C7|E5[45])/, 'CL35'], [/^(C5|C25|LJ|EA5|SF50|PRM|BE4)/, 'C25B'], [/^(H\d|EC|AS\d|R\d\d$|B0|B4\d\d|B[12]\d\d$|UH|A1[0-9]\d|S76|S92|EH|MI)/, 'EC35'],
  [/^(C3|C4|BE[5-9]|PA[234][0134]|P68|AC[569]|DA[46]2|B[E]?1|MU2|SW)/, 'BE58'], [/^(DH8|AT[4-7]|C130|C30J|SF34|C212|C408|DHC6)/, 'DH8A'], [/^(C1|C2|T2|P21|C8|C7[27]|PA1|PA2[02]|J[2-5]|HUSK|M[4-7]$|CC1|BL|GLST|CH7|CH6|CH8|DHC|KIT|S[67]|RANS|TAYL|AERO|L[458]$|ULAC)/, 'C172']];
const spec = (type) => { const ty = TYPES[type] ? type : LIKE.find(([r]) => r.test(type || ''))?.[1] || (type ? 'P28A' : 'B738'); return { ty, ...near(ty) }; };
const near = (id) => id === 'GLID' ? { kind: 'G', S: 16, L: 7, W: .8 } : TYPES[id];
export const sizeOf = (ty) => spec(ty).S / 36;
export const shapeOf = (ty) => { const s = spec(ty); return [s.kind, s.S, s.L, s.W, s.ty in EXTRA ? s.ty : ''].join(); };

// What sets a type apart: engine radius, engine places as parts of the half span, no winglets, a tail on top of the fin
const EXTRA = { B772: { er: 1.75, flat: 1 }, B77L: { er: 1.85, flat: 1 }, B773: { er: 1.75, flat: 1 }, B779: { er: 1.95, flat: 1 }, B77W: { er: 1.85, flat: 1 }, B788: { er: 1.7, flat: 1 }, B789: { er: 1.7, flat: 1 }, B78X: { er: 1.7, flat: 1 }, B764: { flat: 1 }, B762: { flat: 1 }, A306: { flat: 1 },
  A359: { er: 1.75 }, A35K: { er: 1.8 }, C17: { high: 1, tee: 1, er: 1.3 }, K35R: { flat: 1 }, A388: { er: 1.65, flat: 1 }, B712: { flat: 1 }, MD82: { flat: 1 }, MD83: { flat: 1 }, MD88: { flat: 1 }, E135: { flat: 1 }, E145: { flat: 1 },
  BE20: { tee: 1 }, B350: { tee: 1 }, B190: { tee: 1 }, SW4: {}, C72R: { up: 1 }, P28R: { up: 1 }, BE33: { up: 1 }, BE35: { up: 1 }, BE36: { up: 1 }, M20P: { up: 1 }, M20T: { up: 1 }, PA46: { up: 1 }, P46T: { up: 1 }, TBM7: { tee: 0, up: 1 }, TBM8: { up: 1 }, TBM9: { up: 1 }, EPIC: { up: 1 }, DHC2: { floats: 1 }, DHC3: { floats: 1 }, DHC6: { stay: 1 }, C408: { stay: 1 }, P212: { stay: 1 }, DH8A: { tee: 1 }, DH8C: { tee: 1 }, DH8D: { tee: 1 }, AT43: { tee: 1 }, AT72: { tee: 1 }, AT76: { tee: 1 }, PC12: { tee: 1, up: 1 }, C130: { four: 1 }, C208: { blades: 3 }, B748: { er: 1.45 }, H60: { wheels: 1, blades: 4 }, H47: { blades: 3 }, EC35: { blades: 4 }, EC45: { blades: 4 }, R22: { blades: 2 }, R44: { blades: 2 }, R66: { blades: 2 }, B06: { blades: 2 } };

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, f) => a + (b - a) * f, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Materials: 0 cabin with windows, 1 wing and engine, 2 black, 3 fin, 4 bright metal, 5 boat, 6 plain paint,
// 8 a propeller turning about its hub, 9 a rotor turning about its mast (the hub is in the last three numbers)
export function maker(k = 1) {
  const m = { v: [], i: [] };
  const still = [0, 0, 0, -1, 0, 0, 0];
  const grid = (rows, mat, flip, ref = rows, act) => {
    const n = rows[0].length, b = m.v.length, nr = rows.map((r) => r.map(() => [0, 0, 0]));
    for (let a = 0; a < rows.length - 1; a++) for (let c = 0; c < n - 1; c++) {
      const p = rows[a][c], q = rows[a + 1][c], r = rows[a][c + 1], s = rows[a + 1][c + 1];
      let f = cross([0, 1, 2].map((i) => s[i] - p[i]), [0, 1, 2].map((i) => r[i] - q[i])); if (flip) f = f.map((x) => -x);
      for (const [y, x] of [[a, c], [a + 1, c], [a, c + 1], [a + 1, c + 1]]) for (let j = 0; j < 3; j++) nr[y][x][j] += f[j];
      const o = b + a * n + c; m.i.push(o, o + n, o + 1, o + 1, o + n, o + n + 1);
    }
    for (const r of nr) if (Math.hypot(...rows[1][0].map((x, j) => x - rows[1][n - 1][j])) < 1e-4) { const s = r[0].map((x, j) => x + r[n - 1][j]); r[0] = s; r[n - 1] = s; }
    rows.forEach((r, a) => r.forEach((p, c) => m.v.push([...p.map((x) => x * k), ...norm(nr[a][c]), mat, ...ref[a][c].map((x) => x * (mat > 7 ? k : 1)), ...((typeof act === 'function' ? act(a, c) : act) || still).map((x, i) => i < 3 ? x * k : x)])));
  };
  // rings [z, radius, height of the middle, squash] along z; ref gives the same rings on the reference airliner
  const ring = ([z, r, y = 0, sq = 1], ox, oy, seg) => Array.from({ length: seg + 1 }, (_, i) => { const a = i / seg * Math.PI * 2; return [ox + Math.cos(a) * r, oy + y + Math.sin(a) * r * sq, z]; });
  const tube = (prof, mat, ox = 0, oy = 0, seg = 32, ref = prof, rx = ox, ry = oy) => grid(prof.map((p) => ring(p, ox, oy, seg)), mat, true, ref.map((p) => ring(p, rx, ry, seg)));
  const foil = [[1, 0], [.75, .035], [.45, .058], [.2, .056], [.06, .034], [0, 0], [.06, -.022], [.2, -.032], [.45, -.03], [.75, -.014], [1, 0]];
  const cut = (secs, ax, mir, shape = foil) => secs.map(([x, y, z, c, t = 1]) => shape.map(([u, h]) => ax === 'y' ? [mir * x, y + h * c * t, z + u * c] : [x + h * c * t, y, z + u * c]));
  // the part of the wing's outline between two places along its chord
  const slice = (lo, hi) => foil.map(([u, h], c) => {
    const v = Math.max(lo, Math.min(hi, u)); if (v === u) return [u, h];
    let i = c; const step = (c < foil.length / 2) === (v < u) ? 1 : -1; while (foil[i + step] && (foil[i + step][0] - v) * (u - v) > 0) i += step;
    const a = foil[i], b = foil[i + step] || a, w = a[0] === b[0] ? 0 : (v - a[0]) / (b[0] - a[0]); return [v, a[1] + (b[1] - a[1]) * w];
  });
  // moves(section) gives [part, turn, hinge]: from the hinge back, those sections carry a control surface of its own
  const wing = (secs, mat, ax, mir, ref = secs, moves = () => null) => {
    const put = (a, b, shape, m, act) => grid(cut(secs.slice(a, b + 1), ax, mir, shape), m, mir < 0, cut(ref.slice(a, b + 1), ax, mir, shape), act);
    for (let a = 0; a < secs.length - 1;) {
      const o = moves(a), on = (r) => !!(moves(r) && moves(r + 1)), now = on(a); let b = a + 1; while (b < secs.length - 1 && on(b) === now) b++;
      if (!now) put(a, b, foil, mat); else {
        const [part, turn, u] = o, line = secs.map(([x, y, z, c]) => ax === 'y' ? [mir * x, y, z + u * c] : [x, y, z + u * c]);
        const d = norm([0, 1, 2].map((i) => line[b][i] - line[a][i])), s = turn * (ax === 'y' ? mir : 1);      // one straight hinge
        put(a, b, slice(0, u), mat); put(a, b, slice(u, u + .03).map(([v, h]) => [v, h * .9]), 2); put(a, b, slice(u + .03, 1), mat, () => [...line[a], part, ...d.map((v) => v * s)]);
      }
      a = b;
    }
  };
  // a round bar between two points, and a tyre with its hub
  const post = (p, q, r, mat, act) => { const d = norm([0, 1, 2].map((i) => q[i] - p[i])), u = norm(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u); grid([p, q].map((e) => Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI * 2; return e.map((x, j) => x + (u[j] * Math.cos(a) + v[j] * Math.sin(a)) * r); })), mat, false, undefined, act); };
  const wheel = ([x, y, z], r, w, act) => { const rim = (list, mat) => grid(list.map(([o, q]) => Array.from({ length: 17 }, (_, i) => { const a = i / 16 * Math.PI * 2; return [x + o * w, y + Math.cos(a) * r * q, z + Math.sin(a) * r * q]; })), mat, false, undefined, act); rim([[-.5, .5], [-.5, .88], [-.3, 1], [.3, 1], [.5, .88], [.5, .5]], 2); rim([[-.46, .02], [-.46, .52]], 4); rim([[.46, .52], [.46, .02]], 4); };
  return { m, grid, tube, wing, post, wheel };
}

// The reference airliner, a 38 m twin of 36 m span.
const BODY = [[-19, .02, -.45], [-18.8, .4, -.43], [-18.3, .82, -.36], [-17.4, 1.3, -.22], [-16, 1.72, -.08], [-14, 1.97, 0], [-11, 2.02, 0], [0, 2.02, 0], [8, 2.02, 0], [11, 1.86, .14], [14, 1.4, .5], [17, .75, .95], [18.8, .3, 1.2], [19.2, .05, 1.25]];
const WING = [[1.2, -1, -6.6, 8.4], [2.2, -.95, -5.6, 7.5], [6.2, -.55, -2.7, 4.7], [12, 0, .9, 3], [16.9, .5, 3.95, 1.75], [17.5, .7, 4.4, 1.5], [17.85, 1.2, 4.9, 1.25], [18.15, 2.7, 6, .6]];
const PLAIN = [[1.2, -1, -6.6, 8.4], [2.2, -.95, -5.6, 7.5], [6.2, -.55, -2.7, 4.7], [12, 0, .9, 3], [16.9, .5, 3.95, 1.75], [17.5, .55, 4.45, 1.45], [17.85, .58, 4.9, 1.1], [18.15, .6, 5.5, .5]];
const FIN = [[0, 1, 10, 6.6], [0, 2.2, 11.7, 5.2], [0, 5, 14, 3.7], [0, 7.8, 16.3, 2.3], [0, 8, 16.8, 1.6]];
const TAIL = [[.5, 1, 13.2, 4], [1.2, 1.05, 13.7, 3.6], [6.6, 1.5, 16.9, 1.5], [6.7, 1.5, 17.3, .8]];
const POD = { ring: [[-7.3, .98], [-7.45, 1.08], [-7.3, 1.2]], cowl: [[-7.3, 1.2], [-6.2, 1.28], [-4.6, 1.2], [-3.2, .95]], pipe: [[-3.2, .95], [-3.3, .6], [-2.2, .3]], fan: [[-7.3, .98], [-6.6, .95], [-6.5, .05]] };

export function build(ty) {
  const s = spec(ty), { kind, S, L, W } = s, x = EXTRA[s.ty] || {}, R = W / 2, k = 36 / S, { m, grid, tube, wing, post, wheel } = maker(k), out = { land: [], fixed: true };
  const jet = 'JQRMB'.includes(kind), f0 = S / 36;
  const spin = (hub, r, n, mat, w) => {                     // thin blades about a hub: a propeller, or a rotor when mat is 9
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), p = (u, v) => mat === 9 ? [hub[0] + c * u - q * v, hub[1], hub[2] + q * u + c * v] : [hub[0] + c * u - q * v, hub[1] + q * u + c * v, hub[2]];
      const rows = [[p(r * .06, -w), p(r * .06, w)], [p(r * .6, -w), p(r * .6, w)], [p(r, -w * .6), p(r, w * .6)]]; grid(rows, mat, false, rows.map((e) => e.map(() => hub))); }
  };

  if (kind === 'C') {                                       // helicopter: cabin, boom, mast, skids
    const N = -L * .42, T = L * .58, H = R * 1.15;
    tube([[N, .02, -.2 * R], [N + L * .03, R * .5, -.15 * R, 1.05], [N + L * .1, R * .88, 0, 1.12], [N + L * .22, R, .08 * R, 1.15], [N + L * .36, R * .92, .15 * R, 1.1], [N + L * .48, R * .5, .45 * R], [N + L * .56, R * .24, .6 * R], [T - L * .03, R * .13, .75 * R], [T, .02, .75 * R]], 6);
    tube([[N + L * .015, R * .3, .1 * R], [N + L * .06, R * .74, .22 * R], [N + L * .13, R * .95, .22 * R], [N + L * .2, R * 1.02, .2 * R], [N + L * .24, R * .8, .2 * R]], 2);
    tube([[N + L * .2, .05, H], [N + L * .26, R * .42, H], [N + L * .42, R * .4, H], [N + L * .52, .05, H * .9]], 6);
    const mast = [0, H + R * .75, N + L * .33]; tube([[mast[2] - .12, .02], [mast[2] - .1, .14], [mast[2] + .1, .14], [mast[2] + .12, .02]], 2, 0, mast[1] - .05, 10); grid([[[-.08, H, mast[2]], [.08, H, mast[2]]], [[-.08, mast[1], mast[2]], [.08, mast[1], mast[2]]]], 2);
    spin(mast, S / 2, x.blades || 3, 9, S * .013);
    if (s.ty === 'H47') spin([0, mast[1] + .9, T - L * .08], S / 2, 3, 9, S * .013);
    else { wing([[0, .5 * R, T - L * .12, L * .09], [0, R * 1.9, T - L * .02, L * .06]], 3, 'x', 1, [FIN[0], FIN[3]]); const hub = [R * .22, R * 1.35, T - L * .02]; for (let i = 0; i < 2; i++) { const a = i * Math.PI, r = S * .085; grid([[[hub[0], hub[1] - Math.cos(a) * .02, hub[2] - .06], [hub[0], hub[1], hub[2] + .06]], [[hub[0], hub[1] + Math.cos(a) * r, hub[2] - .06], [hub[0], hub[1] + Math.cos(a) * r, hub[2] + .06]]], 2); } }
    for (const q of [1, -1]) { wing([[0, .6 * R, T - L * .22, L * .05], [L * .11, .6 * R, T - L * .21, L * .035]], 6, 'y', q);
      if (x.wheels) { wheel([q * R * 1.05, -R * 1.45, N + L * .2], .33, .25); post([q * R * .7, -R * .6, N + L * .24], [q * R, -R * 1.45, N + L * .2], .07, 2); } else { tube([[N + L * .06, .04, .1], [N + L * .1, .05], [N + L * .46, .05], [N + L * .47, .02]], 2, q * R * .95, -R * 1.75, 8); for (const z of [.16, .36]) grid([[[q * R * .5, -R * .9, N + L * z - .05], [q * R * .5, -R * .9, N + L * z + .05]], [[q * R * .95, -R * 1.75, N + L * z - .05], [q * R * .95, -R * 1.75, N + L * z + .05]]], 2); } }
    Object.assign(out, { tip: [R, 0, 0], top: [0, R * 1.9, T], lamp: null, land: [[0, -R * .85, N + L * .08]], low: -R * 1.78 });
  } else {
    /* fuselage */
    const nose = -L / 2, end = L / 2, fit = Math.min(1, L * .86 / (9.5 * R)), u = R / 2.02 * fit;
    const zOf = (z) => z < -11 ? nose + (z + 19) * u : z > 8 ? end - (19.2 - z) * u : mix(nose + 8 * u, end - 11.2 * u, (z + 11) / 19);
    if (jet || kind === 'U' || 'BE20B350B190SW4'.includes(s.ty)) {
      tube(BODY.map(([z, r, y]) => [zOf(z), r * R / 2.02, y * R / 2.02, s.ty === 'A388' ? 1.16 : 1]), 0, 0, 0, 44, BODY);
      if (s.ty.startsWith('B74')) tube([[-17.6, .1, .55], [-16.6, .85, .95], [-15, 1.25, 1.12], [-10, 1.3, 1.16], [-6, 1.2, 1.05], [-3, .6, .95]].map(([z, r, y]) => [zOf(z), r * R / 2.02, y * R / 2.02]), 6);     // the upper deck
    } else {
      const H = kind === 'G' ? 1 : 1.12, b = [[-.5, .16, -.08], [-.485, .42, -.08], [-.45, .62, -.08], [-.3, .84, -.04, H], [-.18, 1, .04, H], [0, 1, .04, H], [.12, .82, .1, H], [.3, .46, .2], [.46, .2, .3], [.5, .04, .34]];
      tube(b.map(([z, r, y, q]) => [z * L, r * R, y * R, q]), 6);
      const c = kind === 'H' ? [[-.27, .3, .5], [-.17, .86, .52], [0, .9, .54], [.1, .7, .5], [.17, .2, .5]] : [[-.24, .1, .7], [-.13, .74, .62], [0, .78, .62], [.1, .5, .62], [.17, .1, .6]];
      tube(c.map(([z, r, y]) => [z * L, r * R, y * R, kind === 'H' ? .95 : 1]), 2);
    }
    /* wings */
    const high = kind === 'H' || kind === 'U' || x.high, yr = high ? R * (kind === 'H' ? 1.28 : .86) : -R * .5, ref = x.flat || !jet ? PLAIN : WING, x0 = high ? 0 : R * .55;
    const half = (S / 2 - x0) / (18.15 - 1.2), aft = { R: .1, B: .09, M: .03 }[kind] || 0, front = jet ? nose + L * (.326 + aft) : kind === 'U' ? nose + L * .36 : nose + L * ({ H: .24, L: .29, T: .3, G: .33 }[kind]);
    const chordAt = (i) => secs[i][3];
    const slim = kind === 'B' ? .82 : kind === 'R' ? .9 : 1, chord = { H: S * .145, L: S * .15, T: S * .13, U: S * .105, G: S * .055 }[kind], rise = { H: .015, L: .09, T: .09, U: .02, G: .05 }[kind];
    const secs = ref.map(([a, y, z, c], i) => { const w = x0 + (a - 1.2) * half, v = (a - 1.2) / 16.95;
      if (jet) return [w, yr + (y + 1) * f0 * (high ? -.4 : 1), front + (z + 6.6) * f0 * (kind === 'B' ? .8 : 1), c * f0 * slim];
      const q = chord * (v < .5 ? 1 : mix(1, kind === 'H' ? .68 : .55, (v - .5) * 2)) * (i === 7 ? .7 : 1); return [w, yr + rise * (w - x0), front + (chord - q) * .4, q, 1.35]; });
    for (const q of [1, -1]) wing(secs, 1, 'y', q, ref, (r) => (r === 3 || r === 4) && [4, -.5 * q, .7]);
    if (high) wing([[0, yr, secs[0][2], secs[0][3], secs[0][4] || 1], secs[0]].map((e, i) => i ? e : [-.01, ...e.slice(1)]), 1, 'y', 1, [ref[0], ref[0]]);
    if (kind === 'H' && S < 15) for (const q of [1, -1]) wing([[R * .8, -R * .62, front + chord * .3, .16, 2], [S * .27, yr, front + chord * .32, .16, 2]], 6, 'y', q);      // the struts
    let low = -R;
    const under = (w) => { let i = 1; while (i < secs.length - 1 && secs[i][0] < w) i++; const a = secs[i - 1], b = secs[i], v = clamp((w - a[0]) / (b[0] - a[0]), 0, 1); return [0, 1, 2, 3].map((j) => mix(a[j], b[j], v)); };
    // flaps that slide out under the back of the wing, and spoilers that lift from its top
    const at = (w, u, h) => { const [a, y, z, c] = under(w); return [a, y + h * c * (jet ? 1 : 1.35), z + u * c]; };
    const panel = (w0, w1, shape, part, hinge, turn) => { for (const q of [1, -1]) {
      const side = (p) => [q * p[0], p[1], p[2]], a = side(at(w0, ...hinge)), b = side(at(w1, ...hinge)), d = norm([0, 1, 2].map((i) => (b[i] - a[i]) * q));
      const w = [w0, w1], cw = (v) => 1.2 + (v - x0) / half, rf = (v) => { const [y, z, c] = canon(cw(v)); return shape.map(([u, h]) => [q * cw(v), y + h * c, z + u * c]); };
      grid(w.map((v) => shape.map((e) => side(at(v, ...e)))), 1, q < 0, w.map(rf), () => [...a, part, ...d.map((v) => v * turn)]); } };
    const canon = (w) => { let i = 1; while (i < 7 && ref[i][0] < w) i++; const a = ref[i - 1], b = ref[i], v = clamp((w - a[0]) / (b[0] - a[0]), 0, 1); return [1, 2, 3].map((j) => mix(a[j], b[j], v)); };
    if (kind !== 'G') {
      const blade = [[.7, -.012], [.7, .03], [.995, 0], [.7, -.012]], hinge = [.76, -.16], X = (v) => x0 + (v - 1.2) * half;
      const spans = jet ? [[Math.max(X(1.6), R * 1.02), X(6)], [X(6.3), X(11.6)]] : [[Math.max(X(1.5), R * 1.05), X(10.5)]];
      for (const [a, b] of spans) panel(a, b, blade, 2, hinge, jet ? .66 : .55);
      if (jet) for (const [a, b] of [[X(3.4), X(6)], [X(6.4), X(11.4)]]) panel(a, b, [[.58, .041], [.73, .0335], [.73, .028], [.58, .036], [.58, .041]], 3, [.58, .04], -.85);
    }
    /* tail: a fin that carries the airline's drawing, and tailplanes at its foot or on top of it */
    const tee = x.tee || kind === 'R' || kind === 'B' || kind === 'G', h = jet ? f0 * (kind === 'R' ? 1.12 : kind === 'B' ? 1.08 : kind === 'M' && S < 30 ? 1.1 : S > 55 ? .94 : 1) : kind === 'U' ? f0 * 1.05 : kind === 'G' ? .17 : { H: .235, L: .22, T: .27 }[kind] * (S > 14 ? S / 13.5 : 1) * (tee ? 1.1 : 1);
    const foot = jet || kind === 'U' ? R * .5 : R * .22, back = end + (jet || kind === 'U' ? 0 : .12), tall = tee ? .8 : 1, fin = FIN.map(([, y, z, c], i) => [0, foot + (y - 1) * h * tall, back - (19.2 - z) * h - (tee ? [0, .2, .9, 1.7, 1.9][i] * h : 0), (tee ? [6.6, 5.7, 4.7, 3.9, 3.5][i] : c) * h]);
    wing(fin, 3, 'x', 1, FIN, (r) => r < 4 && [6, .6, .66]);
    const tip = fin[4], tp = TAIL.map(([a, y, z, c]) => tee ? [(a - .5) * h * .86, tip[1] - .05 * h + (y - 1) * h * .1, tip[2] - .5 * h + (z - 13.2) * h * .72, c * h * .86] : [(jet ? R * .25 : 0) + (a - .5) * h, foot + (y - 1) * h, back - (19.2 - z) * h, c * h]);
    for (const q of [1, -1]) wing(tp, 1, 'y', q, TAIL, (r) => r < 3 && [5, -.56, .64]);
    /* engines */
    const pod = (ex, ey, front, r, side, q = side || 1) => { const g = r / 1.28, put = (p, mat) => tube(p.map(([z, a]) => [front + (z + 7.45) * g, a * g]), mat, ex, ey, 32, p, q * 5.6, -2.15); put(POD.ring, 4); put(POD.cowl, 1); put(POD.pipe, 2); put(POD.fan, 2); };
    const er = x.er || (kind === 'B' ? R * .5 : kind === 'R' ? R * .52 : kind === 'M' ? S > 30 ? 1.45 : R * .42 : kind === 'Q' ? 1.35 : S > 40 ? 1.45 : S > 34 ? 1.2 : 1), long = 5.25 * er / 1.28;
    if ('JQ'.includes(kind) || (kind === 'M' && S > 30)) for (const w of (kind === 'Q' ? [.36, .66] : [S > 40 ? .32 : .31]).map((v) => v * S / 2)) for (const q of [1, -1]) {
      const [, y, z, c] = under(w), ey = y - er * 1.12, fr = z - long * .72; pod(q * w, ey, fr, er, q); low = Math.min(low, ey - er);
      grid([[[q * w, ey + er * .8, fr + long * .2], [q * w, y + .1, z + c * .12]], [[q * w, ey + er * .7, fr + long * .85], [q * w, y, z + c * .55]]], 1);
    }
    if ('RB'.includes(kind) || (kind === 'M' && S < 30)) for (const q of [1, -1]) {
      const fr = end - (kind === 'R' ? 4.3 : 4.9) * R - long * (kind === 'R' ? .75 : .7), ex = R * .92 + er * 1.05, ey = R * .4; pod(q * ex, ey, fr, er, q); wing([[R * .5, ey - .05, fr + long * .25, long * .6], [ex - er * .7, ey, fr + long * .28, long * .52]], 1, 'y', q);
    }
    if (kind === 'M') { const g = er * (S < 30 ? .95 : 1), y = R * (S < 30 ? .95 : 1.02) + g * .9; tube([[fin[0][2] - g * 1.2, g * .85], [fin[0][2] - g * 1.4, g * .95], [fin[0][2], g], [end - g * 1.5, g * .8], [end, g * .55]], S < 30 ? 6 : 1, 0, y, 28); tube([[fin[0][2] - g * 1.2, g * .85], [fin[0][2] - g * .5, .05]], 2, 0, y, 28); }
    const turn = (hx, hy, hz, r, n = 3) => { tube([[hz - r * .24, .01], [hz - r * .16, r * .09], [hz + .03, r * .14]], 4, hx, hy, 14); spin([hx, hy, hz], r, n, 8, r * .07); };
    if (kind === 'H' || kind === 'L') turn(0, -.08 * R, nose - .02, clamp(S * .088, .85, 1.35), x.blades || (S > 12 ? 4 : S > 11.5 ? 3 : 2));
    if (kind === 'T' || kind === 'U') for (const v of x.four ? [.25, .5] : [s.ty === 'V22' ? .92 : kind === 'U' ? .3 : .3]) for (const q of [1, -1]) {
      const w = v * S / 2, [, y, z, c] = under(w), r = kind === 'U' && S > 20 ? S * .036 / 2 + .2 : R * .5, e = c * .75 + r; tube([[z - e, r * .45], [z - e + r * .4, r * .85], [z - e * .4, r, 0, 1.1], [z + c * .4, r * .85, 0, 1.1], [z + c * (kind === 'U' ? 1.1 : .85), r * .2, .1]], 1, q * w, y - r * (high ? .5 : -.1), 22, undefined, q * w, y); turn(q * w, y - r * (high ? .5 : -.1), z - e - .02, x.four ? 2.05 : kind === 'U' && S > 20 ? 2 : S > 15 ? 1.2 : .98, S > 20 ? 6 : S > 15 ? 4 : 3);
    }
    /* landing gear, drawn down; part 0 folds it away. Floats for the seaplanes. */
    const light = !jet && kind !== 'U', bottom = (z) => { const p = BODY.map(([a, r, y]) => [zOf(a), (y - r) * R / 2.02]); let i = 1; while (i < p.length - 1 && p[i][0] < z) i++; const v = clamp((z - p[i - 1][0]) / (p[i][0] - p[i - 1][0]), 0, 1); return mix(p[i - 1][1], p[i][1], v); };
    const prop = kind === 'H' || kind === 'L' ? -.08 * R - clamp(S * .088, .85, 1.35) - .22 : 0;
    const floor = kind === 'G' ? -R - .12 : light ? Math.min(-R - .5, prop) : 'JQM'.includes(kind) && S > 30 && !x.high ? Math.min(-R - Math.max(.85, S * .027), low - .5) : -R - (kind === 'U' ? s.ty.startsWith('DH8') ? 1.25 : .9 : clamp(R * .6, .45, .95));
    out.fixed = 'HG'.includes(kind) && !x.up || (kind === 'L' && !x.up) || !!x.stay;
    if (x.floats) { for (const q of [1, -1]) { tube([[-L * .46, .03, .2], [-L * .42, .25, .08], [-L * .25, .4], [L * .05, .4], [L * .3, .2, .12], [L * .34, .02, .2]], 6, q * R * 1.25, floor - .1, 16); for (const z of [-.2, .05]) post([q * R * .7, -R * .7, L * z], [q * R * 1.25, floor + .2, L * z], .05, 6); } }
    else if (kind === 'G') wheel([0, floor + .17, -L * .02], .17, .12);
    else {
      const r = light ? S > 15 ? .3 : .21 : clamp(S * .0155, .28, .66), root = front + chordAt(0) * (jet ? kind === 'R' || kind === 'B' ? .72 : .64 : .66), fold = (h, a) => out.fixed ? undefined : [...h, 0, ...a];
      const leg = (px, top, z, rows, turn, wide) => {        // a strut with one to three axles of two wheels
        const act = fold([px, top, z], turn), foot = [px, floor + r, z]; post([px, top + .05, z], foot, r * .24, 4, act); post([px, top, z - r * 1.6], [px, mix(top, foot[1], .55), z], r * .11, 4, act);
        for (let i = 0; i < rows; i++) { const o = (i - (rows - 1) / 2) * r * 2.25; for (const q of wide ? [-1, 1] : [0]) wheel([px + q * wide, floor + r, z + o], r, r * .68, act); if (wide) post([px - wide, floor + r, z + o], [px + wide, floor + r, z + o], r * .14, 4, act); }
        if (rows > 1) post([px, floor + r, z - (rows - 1) * r * 1.12], [px, floor + r, z + (rows - 1) * r * 1.12], r * .2, 4, act);
      };
      const rows = !jet ? 1 : /^(B77|A35K)/.test(s.ty) ? 3 : S > 40 || s.ty.startsWith('B75') ? 2 : 1, wide = light ? 0 : r * .78;
      for (const q of [1, -1]) {
        if (kind === 'U' && s.ty.startsWith('DH8')) { const w = .3 * S / 2, [, y, z, c] = under(w); leg(q * w, y - .6, z + c * .45, 1, [-1.5, 0, 0], wide); }
        else if (kind === 'U' || x.high) leg(q * R * .92, -R * .55, S > 45 ? 1.5 : root, S > 35 ? 2 : 1, [0, 0, -q * 1.35], out.fixed && S < 25 ? 0 : wide);
        else if (kind === 'T') leg(q * .3 * S / 2, under(.3 * S / 2)[1] - .05, root, 1, [1.45, 0, 0], 0);
        else if (light) leg(q * S * (kind === 'H' ? .11 : .13), kind === 'H' ? -R * .85 : under(S * .13)[1], root, 1, [0, 0, -q * 1.45], 0);
        else { leg(q * S * .08, yr + (jet ? .04 : 0) * S / 36, root, rows, [0, 0, -q * 1.5], wide); if (/^(B74|A38)/.test(s.ty)) leg(q * S * .03, -R * .72, root + r * 5, s.ty === 'A388' ? 3 : 2, [1.5, 0, 0], wide); }
        if (kind === 'H') post([q * R * .5, -R * .8, root], [q * S * .11, floor + r, root], .05, 6);
      }
      const zn = nose + (light ? L * .13 : clamp(L * .125, 1.6, 7.4)), belly = light ? -R * .7 : bottom(zn), top = belly + r * (light ? .3 : 1.5), n = r * (light ? .85 : .8);
      { const act = fold([0, top, zn], [1.75, 0, 0]), y = floor + n; post([0, top, zn], [0, y, zn], n * .24, 4, act); post([0, top, zn + n * 2], [0, mix(top, y, .5), zn], n * .12, 4, act); for (const q of light ? [0] : [-1, 1]) wheel([q * n * .55, y, zn], n, n * .55, act); }
      if (!out.fixed && !light) for (const q of [1, -1]) grid([[[q * n * 1.1, belly + .03, zn - n * 5], [q * n * 1.1, belly + .03, zn + n]], [[0, belly + .03, zn - n * 5], [0, belly + .03, zn + n]]], 6, q < 0, undefined, [q * n * 1.1, belly + .03, zn, 1, 0, 0, q * 1.5]);
      if (jet || kind === 'U') out.taxi = [0, mix(top, floor, .45), zn - n * .7];
    }
    out.low = floor; { const w = jet ? R * 1.3 : S * .2, [a, y, z] = under(w); out.land = [[a, y, z - .05], [-a, y, z - .05]]; }
    const last = secs[7]; Object.assign(out, { tip: [last[0], last[1], last[2]], top: [0, tip[1] + .1, tip[2] + tip[3]], lamp: jet || kind === 'U' ? [tp[2][0] * .65, tp[2][1] + .2 * h, tp[2][2]] : null });
  }
  const units = (p) => p && p.map((v) => v * k);
  return { v: m.v, i: m.i, tip: units(out.tip), top: units(out.top), lamp: units(out.lamp), land: out.land.map(units), taxi: units(out.taxi), low: out.low * k, fixed: out.fixed, kind };
}
const made = new Map();
export const model = (ty) => { const key = shapeOf(ty); let b = made.get(key); if (!b) made.set(key, b = build(ty)); return b; };     // made when first asked for
