/* Airline colors for the aircraft of the 3D page: simplified drawings of each airline's tail, its name, and its paint.
   livery(callsign, address, type) names the airline an aircraft is painted for; atlas() draws them all on one canvas.
   Names and logos belong to the airlines and only identify the recorded flights. */

/* The registration of a US aircraft from its 24-bit address: the FAA hands both out in the same order. */
export function registration(hex) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ', tail = (r) => { if (!r) return ''; r--; const b = r % 25; return A[Math.floor(r / 25)] + (b ? A[b - 1] : ''); };
  let i = parseInt(hex, 16) - 0xa00001, s = 'N';
  if (!(i >= 0 && i < 915399)) return '';
  for (const [size, first] of [[101711, 1], [10111, 0], [951, 0]]) { s += Math.floor(i / size) + first; i %= size; if (i < 601) return s + tail(i); i -= 601; }
  s += Math.floor(i / 35); i %= 35;
  return i < 25 ? s + (i ? A[i - 1] : '') : s + (i - 25);
}
const SAME = { QXE: 'ASA', ENY: 'AAL', JIA: 'AAL', PDT: 'AAL', EDV: 'DAL', GJS: 'UAL', ASH: 'UAL', UCA: 'UAL', JZA: 'ACA' };
export function livery(callsign, hex, type) {
  const code = /^[A-Z]{3}\d/.test(callsign || '') ? callsign.slice(0, 3) : '', reg = registration(hex), n = +(reg.match(/\d+/) || [0])[0];
  if (code === 'ASA' && /HA$/.test(reg)) return 'HAL';                            // Hawaiian's aircraft now fly as Alaska
  // These two fly in their partners' colors. Told from registrations and flight numbers; plain where they leave doubt.
  if (code === 'SKW' && !/SY$/.test(reg)) return +callsign.slice(3) >= 4600 && +callsign.slice(3) < 6100 ? 'UAL' : '';
  if (code === 'SKW') return n < 170 ? 'UAL' : n < 200 || (n >= 400 && n < 440) ? 'ASA' : n >= 240 && n < 330 ? 'DAL' : '';
  if (code === 'RPA') return /JQ$/.test(reg) ? 'DAL' : /HQ$/.test(reg) || (/YX$/.test(reg) && n >= 400 && n < 500) ? 'AAL' : /YX$/.test(reg) && n >= 700 ? 'UAL' : '';
  const id = SAME[code] || code;
  return LOOKS[id] ? id : '';
}

/* Tail drawings work in metres on the aircraft: z runs aft from 9.5 to 19.5, y up from 0.8 to 8.4. The fin leans aft; mid(y)
   is its middle at height y. */
const mid = (y) => 13.3 + (y - 1) * .62;
function kit(g) {
  const k = {
    fill: (c) => { g.fillStyle = c; g.fillRect(9, 0, 12, 10); },
    poly: (c, ...p) => { g.fillStyle = c; g.beginPath(); p.forEach(([z, y], i) => (i ? g.lineTo(z, y) : g.moveTo(z, y))); g.closePath(); g.fill(); },
    dot: (c, z, y, r, r2 = r, turn = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(z, y, r, r2, turn, 0, 7); g.fill(); },
    ring: (c, z, y, r, w) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(z, y, r, 0, 7); g.stroke(); },
    line: (c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(...p[0]); for (const q of p.slice(1)) q.length === 2 ? g.lineTo(...q) : g.quadraticCurveTo(...q); g.stroke(); },
    // a band across the fin: heights at its front and back edge, then its thickness
    band: (c, y0, y1, w) => k.poly(c, [9, y0], [20, y1], [20, y1 + w], [9, y0 + w]),
    text: (c, s, z, y, size, font = 'italic 800') => { g.save(); g.translate(z, y); g.scale(1, -1); g.fillStyle = c; g.font = `${font} ${size}px Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore(); },
    star: (c, z, y, r, n = 5, inner = .42, turn = 0) => k.poly(c, ...Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI / 2 + turn + i * Math.PI / n, q = i % 2 ? r * inner : r; return [z + Math.cos(a) * q, y + Math.sin(a) * q]; })),
    petals: (c, z, y, r, n, w, turn = 0) => { for (let i = 0; i < n; i++) { const a = turn + i / n * Math.PI * 2; k.dot(c, z + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, r * .5, r * w, a); } },
    leaf: (c, z, y, r) => { k.poly(c, ...[[0, 1], [.2, .62], [.42, .74], [.32, .22], [.62, .5], [.7, .32], [.98, .36], [.86, .06], [1, -.04], [.44, -.44], [.5, -.62], [.05, -.55], [.05, -1], [-.05, -1], [-.05, -.55], [-.5, -.62], [-.44, -.44], [-1, -.04], [-.86, .06], [-.98, .36], [-.7, .32], [-.62, .5], [-.32, .22], [-.42, .74], [-.2, .62]].map(([a, b]) => [z + a * r, y + b * r])); },
    // a bird in flight: two wings and a body, facing forward
    bird: (c, z, y, r) => { k.poly(c, [z - r, y + r * .15], [z - r * .25, y + r * .2], [z + r * .1, y + r], [z + r * .25, y + r * .1], [z + r, y - r * .1], [z + r * .3, y - r * .2], [z + r * .2, y - r * .85], [z - r * .2, y - r * .15]); },
  };
  return k;
}
/* airline: [name on the side, name's color, body, belly, engines, rear body or null, tail drawing] */
const W = '#f1f2f4';
const LOOKS = {
  '': ['', '#333', W, '#c9ccd2', '#dfe1e5', null, (k) => { k.fill('#e9ebee'); k.band('#7d8ba0', 2.2, 4.6, .5); k.band('#aab4c3', 1.4, 3.8, .4); }],
  ASA: ['Alaska', '#01426a', W, W, '#01426a', '#01426a', (k) => {               // the smiling face in a parka
    k.fill('#01426a'); k.band('#2f7fb5', .2, 1.6, .7); k.band('#8bc53f', -.6, .8, .7);
    k.dot('#dfe9f0', mid(4.9), 4.9, 1.75, 2.1); k.dot('#9fc3d8', mid(4.9), 4.9, 1.45, 1.75); k.dot('#01426a', mid(4.8), 4.8, 1.12, 1.42);
    const z = mid(4.8); k.line('#dfe9f0', .16, [z - .75, 5.3], [z - .45, 5.6, z - .15, 5.3]); k.line('#dfe9f0', .16, [z + .2, 5.3], [z + .5, 5.6, z + .8, 5.3]); k.line('#dfe9f0', .2, [z - .65, 4.3], [z, 3.6, z + .65, 4.3]); k.line('#dfe9f0', .14, [z, 5], [z - .16, 4.6], [z + .1, 4.55]); }],
  HAL: ['HAWAIIAN', '#413691', W, W, W, null, (k) => {                          // Pualani: a face, and a hibiscus in her hair
    k.fill('#413691'); k.poly('#c6168d', [9, 0], [20, 0], [20, 3.6], [15, 3.1], [9, 1.2]); k.poly('#e4559f', [9, 0], [20, 0], [20, 2.4], [9, .4]);
    const z = mid(4.9); k.poly('#1f1747', [z - .6, 6.6], [z + 1.2, 6.5], [z + 1.9, 4.2], [z + 1.7, 2.3], [z + .3, 3.2], [z - .2, 5]); k.dot('#f0c3a4', z - .1, 4.9, .85, 1.15); k.poly('#f0c3a4', [z - .3, 4.2], [z + .6, 4.4], [z + .9, 2.7], [z - .1, 2.9]); k.poly('#1f1747', [z - .7, 5.8], [z + .8, 6.4], [z + .9, 4.4], [z + .3, 5.4]);
    k.petals('#ff5fa8', z + .75, 5.6, .85, 5, .3); k.dot('#ffd84d', z + .75, 5.6, .2); k.line('#7a2f45', .1, [z - .6, 4.95], [z - .3, 4.9]); k.line('#c02a4a', .16, [z - .6, 4.3], [z - .3, 4.25]); }],
  UAL: ['UNITED', '#0033a0', W, '#c3cad6', '#0b3fa8', null, (k) => {            // the globe
    k.fill('#0b3fa8'); k.poly('#1f6fd6', [9, 0], [20, 0], [20, 2.8], [9, 1]); const z = mid(4.6) + 1.1, y = 4.2; k.dot('#2f86e8', z, y, 3); for (const r of [1, 2, 3]) k.ring('#fff', z, y, r, .13); for (const a of [-1.5, -.75, 0, .75, 1.5]) k.line('#fff', .13, [z + a * .6, y - 3.1], [z + a * 2.1, y, z + a * .6, y + 3.1]); for (const b of [-1.4, 0, 1.4]) k.line('#fff', .13, [z - 3, y + b], [z, y + b * 1.35, z + 3, y + b]); }],
  DAL: ['DELTA', '#003268', W, W, '#003268', null, (k) => {                     // the red widget
    k.fill('#003268'); const z = mid(4.4); k.poly('#e01933', [z, 7], [z - 2.1, 2.2], [z, 3.5]); k.poly('#9b1631', [z, 7], [z + 2.1, 2.2], [z, 3.5]); k.poly('#c01933', [z - 2.1, 1.9], [z, 3.2], [z, 1.9]); k.poly('#7c1128', [z + 2.1, 1.9], [z, 3.2], [z, 1.9]); }],
  SWA: ['Southwest', '#fff', '#304cb2', '#d5152e', '#304cb2', null, (k) => {     // blue, red and yellow bands
    k.fill('#304cb2'); k.poly('#c9ccd4', [12.1, 0], [17, 9], [17.4, 9], [12.6, 0]); k.poly('#d5152e', [12.6, 0], [17.4, 9], [18.8, 9], [14.5, 0]); k.poly('#ffbf27', [14.5, 0], [18.8, 9], [21, 9], [16.4, 0]); }],
  AAL: ['American', '#4a5a6a', '#c5cbd1', '#b4bbc3', '#c5cbd1', null, (k) => {  // blue and red flag stripes
    k.fill('#d6dade'); for (let i = 0; i < 9; i++) k.poly(i < 4 ? '#c8102e' : '#0b4a9c', ...[[9, i * .95 - .3], [20, i * .95 + .5], [20, i * .95 + 1.08], [9, i * .95 + .28]]); }],
  JBU: ['jetBlue', '#003876', W, W, '#003876', null, (k) => {                   // squares in blues
    k.fill('#003876'); const c = ['#0f62b0', '#4fa3e3', '#8fcbf2', '#0a4c93', '#003876']; for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) k.poly(c[(i * 7 + j * 3 + (i * j) % 4) % 5], ...[[0, 0], [1.08, 0], [1.08, 1.08], [0, 1.08]].map(([a, b]) => [9.6 + i * 1.18 + a, .4 + j * 1.18 + b])); }],
  FDX: ['FedEx', '#4d148c', W, W, W, '#4d148c', (k) => { k.fill('#4d148c'); k.text('#fff', 'Fed', mid(4.6) - .5, 4.6, 1.15, '800'); k.text('#ff6200', 'Ex', mid(4.6) + 1.12, 4.6, 1.15, '800'); }, 1],
  UPS: ['ups', '#351c15', W, W, W, '#351c15', (k) => { k.fill('#351c15'); const z = mid(5), s = (q) => [[-1.2, 1.5], [0, 1.85], [1.2, 1.5], [1.2, 0], [.8, -1], [0, -1.7], [-.8, -1], [-1.2, 0]].map(([a, b]) => [z + a * q, 5 + b * q]); k.poly('#ffb500', ...s(1.1)); k.poly('#351c15', ...s(.9)); k.text('#ffb500', 'ups', z, 4.8, 1.15, '800'); }, 1],
  DLH: ['Lufthansa', '#05164d', W, W, W, null, (k) => {                          // the crane in its circle
    k.fill('#05164d'); const z = mid(4.7); k.ring('#fff', z, 4.7, 1.75, .2); k.line('#fff', .26, [z - 1.25, 5.3], [z - .4, 5, z + .2, 4.3], [z + 1.2, 3.6]); k.poly('#fff', [z - .1, 4.7], [z + 1.3, 5.9], [z + .5, 4.4]); k.poly('#fff', [z - .2, 4.6], [z + 1.4, 5.1], [z + .5, 4.1]); }],
  FFT: ['FRONTIER', '#006643', W, W, W, null, (k) => {                          // each tail has its own animal; here a fox-like head
    k.fill('#0b7a50'); k.band('#7ac143', .2, 1.8, 1.1); const z = mid(4.8); k.poly('#e7eee9', [z - 1.2, 4.8], [z - .9, 6.6], [z - .2, 5.7], [z + .6, 5.7], [z + 1.3, 6.6], [z + 1.4, 4.6], [z + .3, 2.9], [z - .3, 2.9]); k.dot('#17382b', z - .5, 4.8, .17); k.dot('#17382b', z + .6, 4.8, .17); k.dot('#17382b', z, 3.1, .22); }],
  MXY: ['breeze', '#fff', '#5fb4e5', '#1a3c8c', '#1a3c8c', '#1a3c8c', (k) => { k.fill('#1a3c8c'); const z = mid(4.5); k.line('#8fd3f5', .75, [z - 1.6, 4.7], [z - .5, 3.3], [z + 1.8, 6.1]); }],
  ACA: ['AIR CANADA', '#111', W, '#17181a', '#17181a', null, (k) => { k.fill('#17181a'); const z = mid(4.7); k.ring('#d8292f', z, 4.7, 1.9, .24); k.leaf('#d8292f', z, 4.7, 1.45); }],
  ROU: ['rouge', '#d8292f', W, '#8f1d2c', '#8f1d2c', null, (k) => { k.fill('#8f1d2c'); const z = mid(4.7); k.leaf('#e8464a', z, 4.7, 1.8); }],
  JAL: ['JAPAN AIRLINES', '#111', W, W, W, null, (k) => {                       // the red crane, wings raised in a circle
    k.fill(W); const z = mid(4.7); k.dot('#d7000f', z, 4.7, 1.75); k.dot(W, z, 5.1, .85, 1.1); k.poly('#d7000f', [z - .22, 3.6], [z - .1, 5.4], [z - .5, 5.75], [z + .12, 5.7], [z + .25, 3.6]); for (const a of [.7, 1.1, 1.5, 1.9, 2.3]) k.line(W, .08, [z + Math.cos(a) * 1.35, 4.7 + Math.sin(a) * 1.35], [z + Math.cos(a) * 2, 4.7 + Math.sin(a) * 2]); }],
  ANA: ['ANA', '#13448f', W, W, W, '#13448f', (k) => { k.fill('#13448f'); k.poly('#2b9be0', [9, 0], [20, 0], [20, 4.4], [9, .4]); k.text('#fff', 'ANA', mid(5.4), 5.4, 1.3); }, 1],
  AFR: ['AIRFRANCE', '#002157', W, W, W, null, (k) => { k.fill(W); for (const [z, w, c] of [[11, 1.5, '#002157'], [13.1, 1.15, '#002157'], [14.8, .8, '#002157'], [16.1, .5, '#002157'], [17.3, .55, '#e30613']]) k.poly(c, [z - 1.6, 0], [z - 1.6 + w, 0], [z + 3 + w, 9], [z + 3, 9]); }],
  BAW: ['BRITISH AIRWAYS', '#075aaa', W, '#01295c', '#01295c', null, (k) => { k.fill('#01295c'); k.poly('#fff', [9, 1.2], [20, 5.6], [20, 7.4], [9, 3]); k.poly('#c8102e', [9, 1.7], [20, 6.1], [20, 6.9], [9, 2.5]); k.poly('#fff', [12, 9], [14, 9], [19.5, 1], [17.5, 1]); k.poly('#c8102e', [12.6, 9], [13.4, 9], [18.9, 1], [18.1, 1]); k.poly('#c8102e', [9, 0], [20, 0], [20, 1.7], [9, .6]); }],
  UAE: ['Emirates', '#b8860b', W, W, W, null, (k) => {                          // the flag, waving
    k.fill(W); k.poly('#00732f', [14.6, 9], [20, 9], [20, 5.6], [13.4, 6.4]); k.poly('#fff', [13.4, 6.4], [20, 5.6], [20, 3.8], [12.4, 4.6]); k.poly('#1c1c1c', [12.2, 4.4], [20, 3.4], [20, .4], [11, 1.6]); k.poly('#ef1b24', [9, 0], [12.4, 0], [16, 9], [9, 9]); }],
  EIN: ['Aer Lingus', '#006272', W, '#006272', W, null, (k) => { k.fill('#006272'); const z = mid(4.6); for (const [a, b] of [[0, 1.05], [-1, -.1], [1, -.1]]) { k.dot('#e9f4ee', z + a - .33, 4.7 + b + .25, .62); k.dot('#e9f4ee', z + a + .33, 4.7 + b + .25, .62); k.poly('#e9f4ee', [z + a - .85, 4.7 + b], [z + a + .85, 4.7 + b], [z, 4.4]); } k.line('#e9f4ee', .22, [z, 4.5], [z + .1, 3.4, z + .6, 2.8]); }],
  SAS: ['SAS', '#000f9e', '#e9e8e6', '#c9ccd2', '#d8d9dc', null, (k) => { k.fill('#000f9e'); k.text('#fff', 'SAS', mid(4.6), 4.6, 1.4); }, 1],
  ICE: ['ICELANDAIR', '#0c1d5b', W, W, W, null, (k) => { k.fill('#0c1d5b'); k.poly('#ffc20e', [9, 0], [20, 0], [20, 3], [9, 1]); const z = mid(5); k.line('#fff', .4, [z - 1, 4], [z - .6, 6.1, z + .4, 5.6], [z + 1.2, 5.2, z + .9, 4]); }],
  WJA: ['WESTJET', '#00263e', W, W, W, null, (k) => { k.fill('#00263e'); k.poly('#00aaa8', [9, 0], [13.2, 0], [18.4, 9], [9, 9]); const z = mid(4.5); k.leaf('#fff', z, 4.6, .9); }],
  KAL: ['KOREAN', '#0b2f7a', '#7cc4e8', '#dfe5ea', '#dfe5ea', null, (k) => { k.fill('#7cc4e8'); const z = mid(4.8); k.ring('#0b2f7a', z, 4.8, 1.55, .3); k.line('#0b2f7a', .5, [z - 1.4, 4.7], [z - .7, 6, z, 4.8], [z + .7, 3.6, z + 1.4, 4.9]); }],
  SIA: ['SINGAPORE AIRLINES', '#1b2d63', W, W, W, null, (k) => { k.fill('#13225c'); k.bird('#e5a823', mid(4.8), 4.8, 1.9); k.band('#e5a823', .4, 1.6, .3); }],
  KLM: ['KLM', '#fff', '#00a1de', W, W, null, (k) => {                          // the crown
    k.fill(W); const z = mid(5), c = '#00a1de'; k.dot(c, z, 6.2, .42); k.poly(c, [z - .13, 6.2], [z + .13, 6.2], [z + .13, 7], [z - .13, 7]); k.poly(c, [z - .3, 6.75], [z + .3, 6.75], [z + .3, 6.55], [z - .3, 6.55]); for (const q of [-1, -.34, .34, 1]) k.dot(c, z + q, 5.45, .27); k.poly(c, [z - 1.3, 4.95], [z + 1.3, 4.95], [z + 1.3, 4.65], [z - 1.3, 4.65]); k.text(c, 'KLM', z - .1, 3.6, 1.5, '800'); }, 1],
  AMX: ['AEROMEXICO', '#0b2343', W, W, '#0b2343', null, (k) => { k.fill('#0b2343'); const z = mid(4.8); k.dot('#fff', z + .2, 4.9, 1.45, 1.5); k.poly('#fff', [z - .9, 5.5], [z - 1.9, 4.6], [z - .8, 4.4]); k.dot('#0b2343', z - .3, 5.3, .22); for (const q of [0, 1, 2]) k.poly('#0b2343', [z + .4, 5.9 - q * .8], [z + 1.8, 6.1 - q * .8], [z + .7, 5.6 - q * .8]); k.band('#e4002b', .2, 1.3, .35); }],
  QTR: ['QATAR', '#5c0632', '#dcdde0', '#dcdde0', '#dcdde0', null, (k) => {     // the oryx
    k.fill('#dcdde0'); const z = mid(4.6), c = '#5c0632'; k.dot(c, z + .6, 4, 1.9); k.dot('#dcdde0', z + .8, 3.8, 1.45); k.poly(c, [z - 1.5, 4.1], [z - .2, 5.3], [z + .5, 4.8], [z + .3, 2.6], [z - .4, 3.8]); k.line(c, .22, [z - .1, 5.2], [z + .8, 7, z + 2, 7]); k.line(c, .22, [z + .2, 5.1], [z + 1.2, 6.4, z + 2.2, 6.2]); }],
  ETD: ['ETIHAD', '#8a6a2f', '#e8e2d6', '#e8e2d6', '#d8cdb8', null, (k) => { k.fill('#c9b27c'); const c = ['#a98a4a', '#e0cfa2', '#8a6a2f', '#d5bf8a', '#f0e6cb', '#b79a5b']; for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) for (const d of [0, 1]) { const z = 9.4 + i * 1.8, y = j * 1.8; k.poly(c[(i * 5 + j * 3 + d * 2) % 6], [z, y], [z + 1.8, y + 1.8], d ? [z + 1.8, y] : [z, y + 1.8]); } }],
  TAP: ['TAP AIR PORTUGAL', '#46a040', W, W, W, null, (k) => { k.fill('#e4002b'); k.poly('#46a040', [9, 0], [12.6, 0], [16.6, 9], [9, 9]); k.text('#fff', 'TAP', mid(4.4) + .2, 4.4, 1.35); }, 1],
  ITY: ['ITA AIRWAYS', '#fff', '#0a5fb4', '#0a5fb4', '#0a5fb4', null, (k) => { k.fill('#0a5fb4'); k.poly('#009246', [12.6, 0], [17.4, 9], [18.2, 9], [13.6, 0]); k.poly('#fff', [13.6, 0], [18.2, 9], [19, 9], [14.6, 0]); k.poly('#ce2b37', [14.6, 0], [19, 9], [20.2, 9], [15.7, 0]); }],
  SWR: ['SWISS', '#e30613', W, W, W, null, (k) => { k.fill('#e30613'); const z = mid(4.6); k.poly('#fff', [z - .45, 2.9], [z + .45, 2.9], [z + .45, 6.3], [z - .45, 6.3]); k.poly('#fff', [z - 1.7, 4.15], [z + 1.7, 4.15], [z + 1.7, 5.05], [z - 1.7, 5.05]); }],
  AIC: ['AIR INDIA', '#c8102e', W, '#c8102e', '#5b1f69', null, (k) => { k.fill('#c8102e'); k.poly('#5b1f69', [9, 0], [12.4, 0], [17, 9], [9, 9]); k.poly('#e0a526', [12.4, 0], [13.3, 0], [17.9, 9], [17, 9]); k.poly('#e0a526', [14.9, 0], [15.4, 0], [19.8, 9], [19.3, 9]); }],
  HVN: ['Vietnam Airlines', '#e8c268', '#00617c', W, '#00617c', null, (k) => { k.fill('#00617c'); const z = mid(4.3); for (const a of [-1.15, -.6, 0, .6, 1.15]) k.dot('#e8c268', z + Math.sin(a) * 1.05, 3.7 + Math.cos(a) * 1.25, .32, 1.2, -a); }],
  CPA: ['CATHAY PACIFIC', '#006564', W, '#d5dad9', W, null, (k) => { k.fill('#006564'); const z = mid(4.6); k.line('#fff', .62, [z - 1.8, 3.2], [z - .4, 5.2, z + 2, 6.4]); k.poly('#fff', [z - .4, 4.6], [z + 2.2, 4.8], [z + .7, 3.4]); k.poly('#fff', [z - 1.8, 3.4], [z - .3, 4.6], [z + .3, 2.8]); }],
  CCA: ['AIR CHINA', '#111', W, W, W, null, (k) => { k.fill(W); const z = mid(4.6), c = '#d7000f'; k.line(c, .5, [z - 1.3, 5.9], [z - 1.2, 3.2, z + .4, 3.3], [z + 1.8, 3.4, z + 1.2, 5]); k.line(c, .4, [z - .4, 5], [z + .2, 6.4, z + 1.9, 6.4]); k.line(c, .36, [z - .1, 4.3], [z + .8, 5.5, z + 1.9, 5.6]); }],
  CES: ['CHINA EASTERN', '#13407f', W, W, W, null, (k) => { k.fill(W); const z = mid(4.6); k.poly('#e60012', [z - 1.9, 4.8], [z - .2, 5.9], [z + 2, 6.6], [z + .4, 4.8]); k.poly('#13407f', [z - 1.9, 4.5], [z + .3, 4.5], [z + 1.7, 2.6], [z - .4, 3.2]); }],
  EVA: ['EVA AIR', '#006b38', W, '#006b38', W, null, (k) => { k.fill('#006b38'); const z = mid(4.7); k.dot('#f08300', z, 4.7, 1.75); k.dot('#006b38', z, 4.7, 1.3); k.star('#f08300', z, 4.7, 1.55, 4, .3, .78); }],
  QFA: ['QANTAS', '#111', W, W, W, '#e40000', (k) => {                          // the kangaroo
    k.fill('#e40000'); const z = mid(4.5); k.poly('#fff', [z - 2.2, 5], [z - 1.5, 5.6], [z - .7, 5.1], [z + .6, 5.4], [z + 1.6, 4.7], [z + 3, 2.6], [z + 1, 4], [z + .2, 3.9], [z + .9, 2.7], [z - .3, 2.5], [z + .1, 3], [z - .6, 3.9], [z - 1.5, 4.7]); k.poly('#fff', [z - .7, 4.5], [z - 1.4, 3.8], [z - .9, 3.8]); }],
  SJX: ['STARLUX', '#6b5b4b', W, W, '#b9a184', null, (k) => { k.fill('#4a4340'); k.star('#d9b98c', mid(4.7), 4.7, 1.9, 4, .22); k.band('#b08d5f', .3, 1.7, .5); }],
  TAI: ['avianca', '#e3001b', W, W, W, null, (k) => { k.fill('#e3001b'); const z = mid(4.6); k.line('#fff', .55, [z - 1.8, 3.6], [z - .3, 6.6, z + .3, 4.4], [z + .9, 3.2, z + 1.9, 5.4]); }],
  FJI: ['FIJI AIRWAYS', '#5a3a22', W, W, W, null, (k) => {                      // masi cloth
    k.fill('#5a3a22'); for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) { const z = 10 + i * 1.7, y = .9 + j * 1.7; (i + j) % 2 ? k.star('#ead9bd', z, y, .8, 4, .35) : (k.ring('#ead9bd', z, y, .55, .16), k.dot('#ead9bd', z, y, .2)); } }],
  VOI: ['volaris', '#a3228e', W, W, '#1c1c1c', null, (k) => { k.fill('#1c1c1c'); const c = ['#a3228e', '#e5007e', '#6cbe45', '#fff200', '#00aeef'], z = mid(4.7); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Math.abs(i) + Math.abs(j) < 3) k.poly(c[(i * 2 + j + 10) % 5], ...[[0, 0], [.6, 0], [.6, .6], [0, .6]].map(([a, b]) => [z - .3 + i * .72 + a, 4.4 + j * .72 + b])); }],
  POE: ['porter', '#12284b', W, W, '#12284b', '#12284b', (k) => { k.fill('#12284b'); k.text('#fff', 'porter', mid(4.6), 4.6, 1.15, '700'); }, 1],
  GTI: ['ATLAS AIR', '#13294b', W, W, W, null, (k) => { k.fill('#13294b'); const z = mid(4.6); k.dot('#d6a72b', z, 5.5, 1.05); k.line('#d6a72b', .34, [z - 1, 2.6], [z - .3, 3.6], [z - .8, 4.4]); k.line('#d6a72b', .4, [z + .9, 2.6], [z, 3.6], [z + .3, 4.6]); }],
  VJT: ['', '#fff', '#c7cad0', '#b4b8bf', '#c7cad0', null, (k) => { k.fill('#c7cad0'); k.band('#d5001c', 2.4, 3.6, .9); }],
  RCH: ['U.S. AIR FORCE', '#33383d', '#8a9197', '#8a9197', '#8a9197', null, (k) => { k.fill('#8a9197'); }],
};

export const COLUMNS = 8, ROWS = 6;                          // cells of 256: the fin above, a strip for the name at the foot
export function atlas() {
  const c = document.createElement('canvas'); c.width = COLUMNS * 256; c.height = ROWS * 256;
  const g = c.getContext('2d'), paint = {}, rgb = (h) => [1, 3, 5].map((i) => (h.length === 4 ? parseInt(h[(i + 1) / 2].repeat(2), 16) : parseInt(h.slice(i, i + 2), 16)) / 255).map((v) => v ** 2.2);
  Object.entries(LOOKS).forEach(([id, [name, ink, body, belly, engine, rear, draw, letters]], i) => {
    const x = i % COLUMNS * 256, y = Math.floor(i / COLUMNS) * 256;
    g.save(); g.beginPath(); g.rect(x, y, 256, 208); g.clip(); g.translate(x, y); g.scale(25.6, -208 / 7.6); g.translate(-9.5, -8.4); draw(kit(g)); g.restore();
    g.save(); g.beginPath(); g.rect(x, y + 208, 256, 48); g.clip(); g.fillStyle = body; g.fillRect(x, y + 208, 256, 48); g.fillStyle = ink; g.font = '800 34px Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, x + 128, y + 233, 244); g.restore();
    paint[id] = { cell: [i % COLUMNS / COLUMNS, Math.floor(i / COLUMNS) / ROWS], body: rgb(body), belly: rgb(belly), engine: rgb(engine), rear: rear ? [...rgb(rear), 1] : [0, 0, 0, 0], flip: letters ? 1 : 0, name: name ? 1 : 0 };
  });
  return { canvas: c, paint };
}
