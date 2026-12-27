import { LOGOS } from './logos.js';
/* Airline colors for the aircraft of the 3D page: each airline's tail, its name, and its paint. Tails are drawn after
   photographs of the real ones; the shapes in logos.js are the airlines' own, from Simple Icons (CC0).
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
const SAME = { QXE: 'ASA', ENY: 'AAL', JIA: 'AAL', PDT: 'AAL', EDV: 'DAL', GJS: 'UAL', ASH: 'UAL', UCA: 'UAL', JZA: 'ACA', WEN: 'WJA' };
export function livery(callsign, hex, type) {
  const code = /^[A-Z]{3}\d/.test(callsign || '') ? callsign.slice(0, 3) : '', reg = registration(hex), n = +(reg.match(/\d+/) || [0])[0];
  if (code === 'ASA' && /HA$/.test(reg)) return 'HAL';                            // Hawaiian's aircraft now fly as Alaska
  // These two fly in their partners' colors. Told from registrations, else from flight numbers; plain where both leave doubt.
  const flight = +callsign?.slice(3) || 0, within = (a, b) => flight >= a && flight < b;
  if (code === 'SKW') {
    if (/SY$/.test(reg)) for (const [a, b, id] of [[100, 170, 'UAL'], [170, 200, 'ASA'], [240, 330, 'DAL'], [400, 440, 'ASA'], [500, 530, 'AAL']]) if (n >= a && n < b) return id;
    return within(3500, 4460) ? 'DAL' : within(4600, 6100) ? 'UAL' : '';
  }
  if (code === 'RPA') return /JQ$/.test(reg) ? 'DAL' : /HQ$/.test(reg) || (/YX$/.test(reg) && n >= 400 && n < 500) ? 'AAL' : /YX$/.test(reg) && n >= 700 ? 'UAL' : within(4300, 4900) ? 'AAL' : within(5590, 6000) ? 'DAL' : '';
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
    // the same with rounded sides; the first point stays a corner, and so does one given twice
    soft: (c, ...p) => { g.fillStyle = c; g.beginPath(); g.moveTo(...p[0]); for (let i = 1; i < p.length - 1; i++) { const [a, b] = [p[i], p[i + 1]]; g.quadraticCurveTo(...a, ...(i === p.length - 2 ? b : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])); } g.closePath(); g.fill(); },
    dot: (c, z, y, r, r2 = r, turn = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(z, y, r, r2, turn, 0, 7); g.fill(); },
    ring: (c, z, y, r, w) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(z, y, r, 0, 7); g.stroke(); },
    line: (c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(...p[0]); for (const q of p.slice(1)) q.length === 2 ? g.lineTo(...q) : g.quadraticCurveTo(...q); g.stroke(); },
    // a band across the fin: heights at its front and back edge, then its thickness
    band: (c, y0, y1, w) => k.poly(c, [9, y0], [20, y1], [20, y1 + w], [9, y0 + w]),
    text: (c, s, z, y, size, font = 'italic 800') => { g.save(); g.translate(z, y); g.scale(1, -1); g.fillStyle = c; g.font = `${font} ${size}px Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore(); },
    star: (c, z, y, r, n = 5, inner = .42, turn = 0) => k.poly(c, ...Array.from({ length: n * 2 }, (_, i) => { const a = Math.PI / 2 + turn + i * Math.PI / n, q = i % 2 ? r * inner : r; return [z + Math.cos(a) * q, y + Math.sin(a) * q]; })),
    petals: (c, z, y, r, n, w, turn = 0) => { for (let i = 0; i < n; i++) { const a = turn + i / n * Math.PI * 2; k.dot(c, z + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, r * .5, r * w, a); } },
    leaf: (c, z, y, r) => { k.poly(c, ...[[0, 1], [.2, .62], [.42, .74], [.32, .22], [.62, .5], [.7, .32], [.98, .36], [.86, .06], [1, -.04], [.44, -.44], [.5, -.62], [.05, -.55], [.05, -1], [-.05, -1], [-.05, -.55], [-.5, -.62], [-.44, -.44], [-1, -.04], [-.86, .06], [-.98, .36], [-.7, .32], [-.62, .5], [-.32, .22], [-.42, .74], [-.2, .62]].map(([a, b]) => [z + a * r, y + b * r])); },
    arc: (c, z, y, r, w, a, b) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'butt'; g.beginPath(); g.arc(z, y, r, a, b); g.stroke(); },
    // an airline's own logo, s metres wide, its middle at z, y
    logo: (c, id, z, y, s) => { g.save(); g.translate(z - s / 2, y + s / 2); g.scale(s / 24, -s / 24); g.fillStyle = c; g.fill(new Path2D(LOGOS[id])); g.restore(); },
    part: (z, y, w, h, draw) => { g.save(); g.beginPath(); g.rect(z, y, w, h); g.clip(); draw(); g.restore(); },
    // shapes read off a photograph: its top and bottom of the fin, and there the front and back edge, in pixels
    photo: (top, foot, front, back, draw = k.poly) => (c, ...p) => draw(c, ...p.map(([x, y]) => { const v = (y - top) / (foot - top), a = front[0] + (front[1] - front[0]) * v, b = back[0] + (back[1] - back[0]) * v; return [16.4 - 5.7 * v + (x - a) / (b - a) * (2.25 + 3.65 * v), 8 - 7 * v]; })),
    // the same for one part of the fin, shown in its true proportions: where the photograph's corner lies, and metres per pixel
    trace: (z, y, m) => (c, ...p) => k.poly(c, ...p.map(([a, b]) => [z + a * m, y - b * Math.abs(m)])),
    // a bird in flight: two wings and a body, facing forward
    bird: (c, z, y, r) => { k.poly(c, [z - r, y + r * .15], [z - r * .25, y + r * .2], [z + r * .1, y + r], [z + r * .25, y + r * .1], [z + r, y - r * .1], [z + r * .3, y - r * .2], [z + r * .2, y - r * .85], [z - r * .2, y - r * .15]); },
  };
  return k;
}
/* airline: [name on the side, name's color, body, belly, engines, rear body or null, tail drawing] */
const W = '#f1f2f4';
const LOOKS = {
  '': ['', '#333', W, '#c9ccd2', '#dfe1e5', null, (k) => { k.fill('#e9ebee'); k.band('#7d8ba0', 2.2, 4.6, .5); k.band('#aab4c3', 1.4, 3.8, .4); }],
  ASA: ['Alaska', '#14305f', W, W, '#14305f', '#14305f', (k) => {               // the smiling face in a parka
    k.fill('#14305f'); const a = k.photo(45, 445, [165, 500], [80, 198]), t = k.trace(17.3, 5.6, -.00434), w = '#eef1f4', n = '#14305f';
    a('#7fb0dd', [106, 172], [228, 118], [190, 145], [150, 162], [118, 196]); a('#b4dc50', [104, 154], [220, 102], [230, 121], [108, 176]);
    a('#7fb0dd', [412, 330], [432, 334], [350, 458], [330, 458]); a('#b4dc50', [430, 335], [425, 376], [370, 440], [336, 459], [394, 394]);
    t(w, [60, 300], [50, 230], [70, 150], [118, 112], [122, 170], [180, 140], [212, 92], [230, 125], [290, 55], [340, 45], [440, 75], [530, 130], [595, 205], [580, 225], [460, 220], [445, 270], [410, 235], [330, 222], [240, 228], [150, 270], [90, 310]);
    t(w, [105, 405], [170, 375], [200, 320], [270, 325], [272, 342], [215, 342], [180, 385], [130, 410]); t(w, [55, 365], [118, 370], [110, 385], [60, 378]); t(w, [500, 330], [560, 312], [622, 330], [620, 355], [560, 342]);
    t(w, [25, 460], [90, 430], [70, 465], [130, 455], [200, 402], [310, 405], [370, 370], [425, 308], [445, 330], [460, 385], [520, 385], [605, 415], [640, 440], [680, 418], [715, 470], [728, 580], [712, 580], [680, 545], [668, 650], [672, 760], [640, 835], [560, 900], [508, 955], [480, 920], [445, 870], [460, 855], [560, 850], [612, 820], [600, 740], [620, 725], [640, 735], [632, 625], [580, 590], [560, 520], [535, 490], [530, 540], [490, 548], [430, 532], [345, 558], [335, 515], [300, 590], [245, 610], [235, 740], [250, 760], [250, 715], [500, 710], [535, 735], [480, 752], [380, 762], [365, 820], [260, 860], [228, 845], [222, 805], [150, 800], [95, 745], [85, 600], [70, 540]);
    t(w, [250, 650], [270, 620], [330, 608], [400, 622], [475, 680], [350, 690], [260, 685]); t(w, [560, 615], [612, 650], [612, 680], [565, 650]);
    t(n, [205, 425], [315, 430], [315, 450], [230, 452]); t(n, [505, 418], [608, 435], [600, 452], [530, 445]); t(n, [198, 630], [210, 630], [212, 755], [190, 755]); }],
  HAL: ['HAWAIIAN', '#2b1a63', W, W, W, '#4a1f9e', (k) => {                     // Pualani, a hibiscus in her hair
    k.fill('#b5004f'); k.poly('#7f0037', [17, 9], [20, 9], [20, 5], [17.2, 5.6]); k.poly('#4a1f9e', [9, 0], [9, 3.4], [12, 4.1], [14, 3.6], [16.5, 0]);
    const t = k.trace(13.2, 6.5, .0056), n = '#1f0a52', f = '#ff3d2e';
    t(n, [200, 110], [230, 50], [320, 25], [480, 20], [600, 60], [760, 300], [1000, 400], [1000, 1100], [290, 1100], [395, 700], [400, 380], [350, 150]);
    t('#efe6da', [180, 140], [240, 118], [310, 120], [355, 150], [385, 330], [385, 380], [345, 480], [395, 455], [395, 560], [355, 740], [305, 990], [265, 990], [240, 870], [228, 715], [290, 680], [325, 630], [250, 650], [170, 658], [90, 650], [45, 625], [45, 590], [60, 550], [52, 525], [75, 505], [60, 490], [65, 455], [35, 420], [40, 400], [95, 350], [120, 310], [108, 270], [135, 210]);
    t(n, [135, 265], [160, 235], [215, 228], [215, 238], [165, 252], [150, 275]); t(n, [155, 272], [215, 280], [180, 320], [165, 310]); t(n, [60, 482], [100, 488], [145, 498], [145, 510], [90, 502]); t(n, [55, 430], [105, 440], [100, 450]);
    for (const [a, b, q] of [[430, 190, 88], [560, 95, 88], [695, 180, 90], [640, 320, 95], [480, 345, 86], [560, 215, 90]]) k.dot(f, 13.2 + a * .0056, 6.5 - b * .0056, q * .0056);
    t(n, [480, 190], [560, 200], [580, 165], [600, 185], [635, 165], [605, 230], [530, 280], [490, 275], [530, 235]); }],
  UAL: ['UNITED', '#0b2f8a', W, '#c3cad6', '#0b3a8f', null, (k) => {            // the globe, rising from the front edge
    const n = '#0b3a8f', l = '#7cc0ee'; k.fill(n); k.poly(l, [9, 0], [17.78, 0], [17.78, 6.34], [9, 6.34]); for (const y of [.9, 2.1]) k.poly(n, [9, y], [12.4, y + .3], [12.4, y + .9], [9, y + .5]);
    k.logo(n, 'unitedairlines', 15.06, 3.64, 5.52); k.poly(n, [9, 0], [20, 0], [20, .9], [9, .9]); }],
  DAL: ['DELTA', '#0b2a63', W, W, '#0b2a63', null, (k) => {                     // the widget, across the whole fin
    k.fill('#0d2f6e'); const a = k.photo(57, 385, [332, 115], [415, 328]);
    a('#e51937', [283, 147], [400, 150], [386, 208], [305, 268], [222, 201]); a('#8f1236', [222, 201], [305, 268], [285, 335], [250, 398], [222, 308], [190, 239]); a('#c4122f', [386, 236], [325, 281], [302, 400], [345, 400]); a('#e51937', [386, 236], [325, 281], [368, 306]); }],
  SWA: ['Southwest', '#fff', '#304cb2', '#d5152e', '#304cb2', null, (k) => {    // yellow in front, then red, blue at the foot
    k.fill('#f9b612'); const a = k.photo(37, 262, [432, 255], [483, 440]);
    a('#f4f4f4', [460, 20], [520, 20], [520, 285], [265, 285]); a('#dc2f22', [474, 20], [520, 20], [520, 285], [282, 285]); a('#f4f4f4', [478, 180], [520, 180], [520, 285], [382, 285]); a('#304cb2', [488, 184], [520, 184], [520, 285], [402, 285]); }],
  AAL: ['American', '#4a5a6a', '#c5cbd1', '#b4bbc3', '#c5cbd1', null, (k) => {  // the flag: blue in front, red behind
    k.fill('#d3d7db'); const a = k.photo(72, 472, [157, 481], [43, 133]), d = (y) => 100 + (y - 75) * .484;
    for (let i = 0; i < 4; i++) { const y = 60 + i * 95, z = y + 52; a('#c01f2e', [0, y], [d(y), y], [d(z), z], [0, z]); }
    for (let i = 0; i < 7; i++) { const y = 70 + i * 46.5, z = y + 37; a('#17456f', [d(y), y], [620, y], [620, z], [d(z), z]); }
    a('#c01f2e', [0, 432], [620, 432], [620, 490], [0, 490]); }],
  JBU: ['jetBlue', '#003876', W, W, '#0f3f8c', null, (k) => {                   // circles in blues, two orange arcs, the name
    k.fill('#3b9fee'); const l = '#8fd0fa';
    k.dot('#1a56ac', 17.2, 7.7, 1.75); k.dot('#3b9fee', 18.6, 6.4, 1.2); k.arc(l, 18.6, 6.4, 1.2, .13, 0, 6.3); k.dot('#2f86dc', 15.2, 5.9, 1.85); k.arc(l, 15.2, 5.9, 1.85, .14, 0, 6.3); k.dot('#2277cf', 13.2, 3.2, 1.9); k.dot('#1a56ac', 17.7, 3.6, 1.6); k.arc(l, 17.7, 3.6, 1.6, .13, 0, 6.3); k.dot('#2f8ae0', 15.5, 3, 1.5);
    k.dot('#184f9f', 14.6, .4, 1.9); k.arc(l, 14.6, .4, 1.9, .14, 0, 6.3); k.arc('#f07a3c', 14.6, .4, 1.7, .2, .5, 1.6); k.arc('#f07a3c', 15.6, 6.9, 1.5, .2, -.4, .8); k.text('#fff', 'jetBlue', mid(3) + .1, 3, 1.15, '700'); }, 1],
  FDX: ['FedEx', '#4d148c', W, W, W, '#4d148c', (k) => { k.fill('#4d148c'); k.text('#fff', 'Fed', mid(4.6) - .53, 4.6, 1.2, '800'); k.text('#ff6200', 'Ex', mid(4.6) + 1.12, 4.6, 1.2, '800'); }, 1],
  UPS: ['ups', '#351c15', W, W, W, '#351c15', (k) => { k.fill('#351c15'); k.logo('#ffb500', 'ups', mid(4.4) + .3, 4.4, 3.1); }, 1],
  DLH: ['Lufthansa', '#05164d', W, W, W, '#05164d', (k) => { k.fill('#05164d'); k.logo('#fff', 'lufthansa', mid(4.4) + .3, 4.4, 3.05); }],
  FFT: ['FRONTIER', '#006643', W, W, W, null, (k) => {                          // each tail has its own animal; here the wolf
    k.fill('#3f57c9'); const a = k.photo(130, 395, [208, 455], [132, 155]), d = '#54565e', w = '#e9ecf3', o = (c, x, y, r) => a(c, ...Array.from({ length: 10 }, (_, i) => [x + Math.cos(i * .628) * r, y + Math.sin(i * .628) * r]));
    a(d, [152, 270], [160, 240], [160, 200], [171, 182], [190, 200], [225, 195], [262, 180], [280, 205], [286, 250], [283, 295], [300, 335], [325, 410], [140, 410], [146, 300]); a(w, [165, 236], [164, 204], [172, 192], [186, 212], [180, 238]); a('#8d9099', [186, 212], [225, 204], [262, 212], [272, 245], [262, 290], [230, 270], [205, 262], [180, 240]);
    a(w, [150, 300], [160, 262], [186, 248], [206, 272], [216, 300], [236, 292], [258, 262], [272, 270], [266, 310], [248, 345], [226, 375], [200, 410], [160, 410], [148, 340]); o('#1d1e22', 195, 263, 7); o('#1d1e22', 246, 250, 7); o('#d8b65a', 195, 263, 3.4); o('#d8b65a', 246, 250, 3.4); o('#1d1e22', 221, 318, 13); a('#1d1e22', [204, 337], [222, 341], [240, 333], [224, 347]); }],
  MXY: ['breeze', '#d9edfb', '#5b9be8', '#1b2470', '#1b2470', '#1b2470', (k) => {   // the check mark, sweeping up the fin
    k.fill('#1b2470'); const a = k.photo(35, 380, [345, 110], [410, 315]); a('#b9dcf5', [358, 170], [320, 178], [285, 193], [258, 212], [235, 240], [170, 330], [100, 425], [195, 425], [262, 292], [300, 240]); }],
  ACA: ['AIR CANADA', '#111', W, '#17181a', '#17181a', '#17181a', (k) => { k.fill('#17181a'); k.logo('#d8292f', 'aircanada', mid(4.4) + .3, 4.4, 3.05); }],
  ROU: ['rouge', '#d8292f', W, '#8f1d2c', '#8f1d2c', null, (k) => { k.fill('#8f1d2c'); k.logo('#e8464a', 'aircanada', mid(4.4) + .3, 4.4, 3.05); }],
  JAL: ['JAPAN AIRLINES', '#111', W, W, W, null, (k) => { k.fill(W); k.logo('#d7000f', 'japanairlines', mid(4.4) + .3, 4.4, 3.1); }, 1],
  ANA: ['ANA', '#13448f', W, W, W, '#13448f', (k) => { k.fill('#13448f'); k.poly('#2b9be0', [9, 0], [20, 0], [20, 2.6], [9, .4]); k.logo('#fff', 'ana', mid(4.8) + .1, 4.8, 3.5); }, 1],
  AFR: ['AIRFRANCE', '#002157', W, W, W, null, (k) => {                         // four blue stripes, narrowing, then red
    k.fill(W); const a = k.photo(72, 460, [325, 40], [422, 340]), n = '#1c2a63'; a(n, [30, 470], [105, 470], [410, 60], [318, 60]); a(n, [120, 466], [156, 466], [440, 72], [417, 66]); a(n, [172, 461], [194, 461], [440, 134], [440, 96]); a(n, [211, 456], [222, 456], [440, 160], [440, 142]); a('#c62a33', [240, 452], [305, 449], [356, 384], [400, 270], [400, 240]); }],
  BAW: ['BRITISH AIRWAYS', '#075aaa', W, '#01295c', '#01295c', null, (k) => {   // the rippling flag
    k.fill(W); const a = k.photo(15, 210, [143, 376], [55, 133], k.soft), r = '#c4202f'; a(r, [50, 37], [100, 35], [120, 39], [142, 50], [165, 66], [190, 76], [230, 80], [330, 133], [330, 133], [280, 133], [280, 133], [250, 130], [215, 118], [180, 101], [160, 97], [130, 97], [80, 102], [80, 102]);
    a('#23408c', [90, 133], [130, 124], [160, 122], [180, 129], [205, 142], [235, 149], [264, 147], [264, 147], [240, 157], [200, 158], [165, 161], [145, 172], [110, 200], [110, 200]); a(r, [150, 230], [165, 205], [190, 191], [230, 184], [265, 172], [288, 157], [303, 146], [303, 146], [345, 165], [345, 165], [300, 197], [282, 212], [260, 230], [260, 230]); }],
  UAE: ['Emirates', '#b8860b', W, W, W, null, (k) => {                          // the flag, streaming back
    k.fill(W); const a = k.photo(12, 248, [395, 178], [474, 372], k.soft); a('#00853e', [480, 8], [435, 58], [400, 77], [370, 91], [345, 111], [320, 140], [300, 169], [300, 169], [330, 160], [370, 141], [405, 121], [435, 92], [500, 40], [500, 40]);
    a('#e4252a', [170, 256], [226, 256], [226, 256], [270, 205], [310, 150], [355, 97], [355, 97], [320, 111], [290, 134], [240, 184]); a('#17181c', [226, 256], [226, 256], [250, 253], [282, 243], [320, 224], [362, 211], [385, 199], [420, 170], [440, 120], [440, 120], [418, 133], [385, 156], [345, 176], [300, 189], [266, 206]); }],
  EIN: ['Aer Lingus', '#006272', W, '#006272', W, null, (k) => { k.fill('#006272'); k.logo('#fff', 'aerlingus', mid(4.7) + .1, 4.7, 3.2); }],
  SAS: ['SAS', '#1a2a9c', '#e9e8e6', '#c9ccd2', '#1a2a9c', '#1a2a9c', (k) => { k.fill('#1a2a9c'); k.text('#fff', 'SAS', 14.35, 2.45, 2.05); }, 1],
  ICE: ['ICELANDAIR', '#0a2a96', W, W, '#f9a61c', null, (k) => {                // the waving flag
    k.fill('#0a2a96'); const a = k.photo(20, 445, [72, 260], [17, 80]); a('#f9a61c', [52, 200], [85, 212], [110, 200], [138, 205], [147, 262], [115, 257], [85, 262], [65, 250]); a('#f9a61c', [68, 262], [95, 271], [125, 263], [150, 271], [162, 345], [140, 345], [133, 318], [110, 312], [80, 306]); }],
  WJA: ['WESTJET', '#00263e', W, W, W, '#00263e', (k) => {                      // half a maple leaf over the old arrow
    k.fill('#0b2f45'); const a = k.photo(562, 745, [210, 390], [150, 214]); a('#a9d3d4', [180, 668], [184, 634], [204, 641], [215, 588], [264, 632], [273, 624], [320, 668]); a('#1c9c9b', [180, 668], [320, 668], [352, 700], [300, 700], [185, 692]);
    a('#fff', [170, 688], [300, 700], [372, 708], [400, 730], [250, 714], [274, 760], [240, 760]); a('#1c9c9b', [180, 694], [240, 760], [190, 760]); }],
  KAL: ['KOREAN AIR', '#0b2f7a', '#7cc4e8', '#dfe5ea', '#dfe5ea', null, (k) => { // the taegeuk, red over blue
    k.fill('#7cc4e8'); const z = 15.4, y = 3.75, m = .0275, half = (c, q) => k.soft(c, ...[[-52, 0], [-53, -14], [-46, -33], [-32, -47], [-14, -56], [6, -57], [27, -51], [43, -38], [53, -20], [57, 0], [57, 0], [49, -18], [36, -31], [20, -35], [8, -31], [2, -20], [-1, 0], [-6, 12], [-18, 17], [-34, 14], [-46, 6]].map(([a, b]) => [z + a * m * q, y - b * m * q])); k.dot('#c9d3dc', z, y, 1.75); k.dot('#fff', z, y, 1.6); half('#d23a3a', 1); half('#1a3fa8', -1); }],
  SIA: ['SINGAPORE AIRLINES', '#1b2d63', W, W, W, null, (k) => { k.fill('#13225c'); k.logo('#e5a823', 'singaporeairlines', mid(4.6) + .1, 4.6, 4.4); }],
  KLM: ['KLM', '#fff', '#00a1de', W, W, null, (k) => { k.fill(W); k.logo('#00a1de', 'klm', mid(4.4) + .3, 4.4, 2.95); }, 1],
  AMX: ['AEROMEXICO', '#0b2343', W, W, '#0b2343', '#0b2343', (k) => { k.fill('#0b2343'); k.logo('#fff', 'aeromexico', mid(4.7) + .1, 4.7, 3.4); }],
  QTR: ['QATAR', '#5c0632', '#dcdde0', '#dcdde0', '#dcdde0', null, (k) => { k.fill('#dcdde0'); k.logo('#5c0632', 'qatarairways', mid(4.5) + .1, 4.5, 4); }],
  ETD: ['ETIHAD', '#8a6a2f', '#e8e2d6', '#e8e2d6', '#d8cdb8', null, (k) => { k.fill('#c9b27c'); const c = ['#a98a4a', '#e0cfa2', '#8a6a2f', '#d5bf8a', '#f0e6cb', '#b79a5b']; for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) for (const d of [0, 1]) { const z = 9.4 + i * 1.8, y = j * 1.8; k.poly(c[(i * 5 + j * 3 + d * 2) % 6], [z, y], [z + 1.8, y + 1.8], d ? [z + 1.8, y] : [z, y + 1.8]); } }],
  TAP: ['TAP AIR PORTUGAL', '#46a040', W, W, W, null, (k) => {                  // green behind, red in front, cut square
    k.fill(W); const a = k.photo(82, 395, [95, 375], [5, 110]); a('#d0202e', [95, 70], [180, 160], [180, 220], [240, 220], [330, 285], [290, 301], [268, 308], [180, 310], [180, 410], [90, 410]); a('#a4ce39', [-20, 70], [95, 70], [95, 346], [60, 346]); a('#2f9e45', [-20, 70], [30, 70], [30, 155], [0, 155]); }],
  ITY: ['ITA AIRWAYS', '#fff', '#0a5fb4', '#0a5fb4', W, null, (k) => {          // the Italian flag along the back edge
    k.fill('#1670d6'); const a = k.photo(107, 165, [36, 93], [15, 50]); a('#0b6b4f', [27, 104], [33, 104], [68, 170], [60, 170]); a('#fff', [20, 104], [27, 104], [60, 170], [53, 170]); a('#d8101f', [5, 104], [20, 104], [53, 170], [40, 170]); }],
  SWR: ['SWISS', '#e30613', W, W, W, null, (k) => { k.fill(W); const a = k.photo(-5, 205, [131, -22], [184, 146]); a('#e30613', [-90, 22], [260, 22], [260, 215], [-90, 215]); a('#fff', [97, 62], [123, 62], [123, 98], [149, 98], [149, 130], [123, 130], [123, 166], [97, 166], [97, 130], [66, 130], [66, 98], [97, 98]); }],
  AIC: ['AIR INDIA', '#c8102e', W, W, '#d9271c', null, (k) => {                 // a sunburst
    k.fill('#d9271c'); const a = k.photo(20, 330, [350, 45], [427, 300]); a('#ff7d1c', [335, 14], [358, 14], [30, 345], [0, 345]); for (let i = 0; i < 14; i++) { const t = (-37 + i * 14) * Math.PI / 180, q = (r, d) => [215 + Math.cos(t + d) * r, 190 + Math.sin(t + d) * r]; a('#ff7d1c', q(33, -.07), q(100, -.075), q(270, 0), q(100, .075), q(33, .07)); } }],
  HVN: ['Vietnam Airlines', '#e6b05f', '#0e6a93', '#e8d3a8', '#0e6a93', null, (k) => { // the golden lotus
    k.fill('#0e6a93'); const a = k.photo(63, 129, [43, 102], [26, 50], k.soft), g = '#e6b05f'; a(g, [40, 102], [46, 105], [51, 111], [55, 119], [59, 126], [59, 126], [53, 124], [48, 118], [43, 111]); a(g, [45, 87], [50, 91], [54, 98], [57, 107], [59, 118], [59, 118], [55, 114], [51, 107], [47, 97]);
    a(g, [62, 85], [66, 93], [68, 102], [67, 111], [65, 115], [61, 114], [59, 104], [59, 95]); a(g, [80, 101], [83, 107], [81, 114], [75, 121], [67, 125], [67, 125], [69, 115], [73, 106]); a(g, [97, 126], [88, 119], [80, 118], [74, 122], [67, 128], [67, 128], [76, 131], [87, 130]); a(g, [51, 128], [58, 128], [64, 118], [69, 128], [73, 131], [62, 132], [52, 133], [52, 133]); a('#da251d', [35, 67], [43, 68], [43, 68], [44, 73], [44, 73], [36, 72], [36, 72]); }],
  CPA: ['CATHAY PACIFIC', '#006564', W, '#d5dad9', W, null, (k) => {           // the brushwing
    const n = '#0b5c60'; k.fill(n); const a = k.photo(88, 340, [350, 110], [455, 359], k.soft); a('#fff', [211, 265], [240, 257], [270, 249], [300, 237], [328, 213], [350, 186], [372, 156], [386, 146], [398, 120], [410, 100], [410, 100], [415, 114], [412, 150], [401, 190], [385, 230], [362, 260], [338, 281], [315, 292], [315, 292], [370, 326], [370, 326], [366, 340], [366, 340], [347, 328], [300, 308], [240, 284], [214, 273]);
    a(n, [340, 214], [384, 150], [345, 216]); a(n, [356, 210], [397, 130], [361, 211]); a(n, [375, 214], [407, 116], [380, 212]); }],
  CCA: ['AIR CHINA', '#111', W, W, W, null, (k) => { k.fill(W); k.logo('#d7000f', 'airchina', mid(4.7) + .1, 4.7, 3.7); }],
  CES: ['CHINA EASTERN', '#13407f', W, W, W, null, (k) => { k.fill(W); const z = mid(4.6) + .1; k.part(z - 2, 4.6, 4, 2, () => k.logo('#e60012', 'chinaeasternairlines', z, 4.6, 3.6)); k.part(z - 2, 2.6, 4, 2, () => k.logo('#13407f', 'chinaeasternairlines', z, 4.6, 3.6)); }],
  EVA: ['EVA AIR', '#006b38', W, '#006b38', W, null, (k) => {                  // a green star on a white globe
    k.fill('#0a7a36'); const z = 14.95, y = 4.1, r = 1.72, o = '#f0602a'; k.dot('#fff', z, y, r); for (const d of [-1.9, -.95, .95, 1.9]) k.line(o, .06, [z, y - r], [z + d * r * .95, y, z, y + r]); for (const d of [-.6, 0, .6]) { const w = Math.sqrt(1 - d * d) * r; k.line(o, .06, [z - w, y + d * r], [z, y + d * r * 1.5, z + w, y + d * r]); }
    k.arc(o, z, y, r, .1, 0, 6.3); k.star('#0a7a36', z, y, .72, 4, .45, Math.PI / 4); k.star('#0a7a36', z, y, 1.08, 4, .24); }],
  QFA: ['QANTAS', '#111', W, W, W, '#e40000', (k) => {                          // the kangaroo
    k.fill('#e40000'); const t = k.trace(mid(4.6) - 2.3, 6.9, .1917); t('#fff', [1.4, 6.6], [9, 6.5], [15, 11], [14.5, 12], [17.6, 19.3], [8.5, 15.5]); k.logo('#e40000', 'qantas', mid(4.6), 4.6, 4.6); }],
  SJX: ['STARLUX', '#2b2a33', W, '#1f2740', '#1f2740', null, (k) => {           // two leaning blocks and a small star
    k.fill(W); const a = k.photo(124, 168, [66, 134], [46, 79]); a('#7d5a58', [68, 137], [76, 135], [89, 143], [81, 145]); a('#b5986a', [71, 149], [78, 147], [92, 155], [85, 157]); a('#b5986a', [66, 160], [80, 162], [104, 172], [70, 172]); k.star('#5a4640', 16.15, 4.85, .42, 4, .25); }],
  TAI: ['avianca', '#e3001b', W, W, W, null, (k) => { k.fill('#e3001b'); k.logo('#fff', 'avianca', mid(4.6) + .1, 4.6, 3.6); }],
  FJI: ['FIJI', '#1b1715', W, W, W, null, (k) => {                              // masi cloth, a medallion on red earth
    k.fill('#8a3218'); const c = '#efe9e2', n = '#1b1715', p = (z, y) => { k.poly(c, [z, y], [z + .5, y], [z + .25, y + .5]); k.poly(c, [z, y + 1], [z + .5, y + 1], [z + .25, y + .55]); };
    k.poly(n, [9, 5.95], [20, 5.95], [20, 9], [9, 9]); k.poly(n, [9, 0], [12.4, 0], [12.9, 3.6], [9, 3.6]); for (let i = 0; i < 9; i++) { p(14.6 + i * .62, 6.05); p(14.6 + i * .62, 7.2); } for (let i = 0; i < 5; i++) for (const y of [1, 2.3]) p(9.8 + i * .62, y);
    const z = 15.4, y = 4; k.ring(c, z, y, 1.3, .55); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; k.line('#8a3218', .1, [z + Math.cos(a) * 1, y + Math.sin(a) * 1], [z + Math.cos(a + .2) * 1.6, y + Math.sin(a + .2) * 1.6]); } k.petals(c, z, y, .75, 8, .3); }],
  VOI: ['volaris', '#a3228e', W, W, '#101018', null, (k) => {                   // the star of colored squares
    k.fill('#101018'); const a = k.photo(42, 440, [258, -35], [388, 297]); for (const [i, j, c] of [[1, 0, '#4cc0f0'], [0, 1, '#38b4ea'], [1, 1, '#66d0f8'], [2, 1, '#3a9fe0'], [-1, 2, '#d84fc4'], [0, 2, '#e077d8'], [1, 2, '#ececf0'], [2, 2, '#a9cc20'], [3, 2, '#86e010'], [0, 3, '#e58ae2'], [1, 3, '#ec7fe6'], [2, 3, '#6fd80a'], [1, 4, '#e86fe0']]) { const x = 97 + i * 54, y = 134 + j * 56; a(c, [x, y], [x + 54, y], [x + 54, y + 56], [x, y + 56]); } }],
  POE: ['porter', '#12284b', W, W, '#12284b', '#12284b', (k) => { k.fill('#12284b'); k.text('#fff', 'porter', mid(4.6), 4.6, 1.15, '700'); }, 1],
  GTI: ['ATLAS AIR', '#13294b', W, W, W, null, (k) => { k.fill('#13294b'); const z = mid(4.6); k.dot('#d6a72b', z, 5.5, 1.05); k.line('#d6a72b', .34, [z - 1, 2.6], [z - .3, 3.6], [z - .8, 4.4]); k.line('#d6a72b', .4, [z + .9, 2.6], [z, 3.6], [z + .3, 4.6]); }],
  VJT: ['', '#fff', '#d6d5d3', '#b4b8bf', '#d6d5d3', null, (k) => { k.fill('#d9d8d6'); k.text('#4a4a4a', 'VISTAJET', mid(2.2) - .2, 2.2, .75, '500'); }, 1],
  // carriers of small and private aircraft, and a few seen once or twice
  KAP: ['Cape Air', '#1a2436', W, W, W, '#1a2436', (k) => {                     // a gull over the name
    k.fill('#1a2436'); const a = k.photo(50, 420, [192, 540], [32, 163]); a('#b9c0c8', [190, 58], [206, 110], [205, 168], [228, 186], [205, 200], [216, 230], [210, 290], [198, 310], [186, 240], [165, 196], [150, 186], [160, 165], [186, 180], [174, 130], [179, 80]); k.text('#fff', 'Cape Air', mid(2.1) - .2, 2.1, 1.05, 'italic 600'); }, 1],
  EJA: ['', '#333', '#f3efe6', '#e4dfd3', '#f3efe6', null, (k) => { k.fill('#f1ece2'); k.poly('#7d1a26', [9, .9], [20, 1.5], [20, 1.75], [9, 1.15]); k.poly('#1d2333', [9, 1.25], [20, 1.85], [20, 2], [9, 1.4]); }],
  LXJ: ['', '#333', W, '#3c3d42', '#d9d9da', '#45464b', (k) => { k.fill('#45464b'); k.poly('#c47a4a', [9, .4], [17.4, 3.6], [17.4, 3.72], [9, .62]); }],
  TZP: ['ZIPAIR', '#23272b', '#dfe3e6', '#dfe3e6', '#dfe3e6', null, (k) => {    // rows of dashes
    k.fill('#c3cfda'); const c = ['#1c2226', '#1a8f78', '#fff']; for (let j = 0; j < 11; j++) for (let i = 0; i < 9; i++) k.poly(c[(i + (j >> 1)) % 3], ...[[0, 0], [1.05, 0], [1.05, .13], [0, .13]].map(([a, b]) => [9.6 + i * 1.05 + j * .12 + a, 1.1 + j * .64 + b])); }],
  APZ: ['AIR PREMIA', '#25233a', W, W, '#25233a', '#25233a', (k) => {           // three red ovals in a row
    k.fill('#25233a'); for (const z of [12.75, 15.1, 17.45]) { k.dot('#ff2a12', z, 4.05, .84, 1.16); k.poly('#ff2a12', [z - .84, 3.7], [z + .84, 3.7], [z + .84, 4.4], [z - .84, 4.4]); } }],
  NCR: ['NATIONAL', '#b4182b', W, '#b4182b', W, null, (k) => {                  // gold, with red sweeping back from the front edge
    k.fill('#b8904e'); const a = k.photo(66, 335, [140, 470], [30, 150]), c = '#b4182b'; a(c, [20, 50], [160, 50], [560, 360], [420, 345], [330, 235], [210, 140], [110, 84], [20, 72]); a(c, [50, 158], [140, 165], [230, 200], [310, 252], [378, 312], [300, 262], [220, 216], [135, 180], [50, 172]); a(c, [70, 228], [160, 236], [240, 268], [330, 335], [285, 335], [230, 284], [155, 250], [70, 242]); a(c, [90, 296], [190, 296], [240, 310], [285, 350], [90, 350]); }],
  CNS: ['', '#333', W, '#0f4f8f', W, null, (k) => { k.fill(W); k.poly('#0f4f8f', [15.4, 0], [17.7, 9], [20, 9], [20, 0]); k.poly('#1f8fb5', [15.1, 0], [17.4, 9], [17.7, 9], [15.4, 0]); }],
  ABX: ['ABX AIR', '#111', W, W, W, null, (k) => {                              // a tall white A on red
    k.fill('#bf1c2c'); const a = k.photo(18, 470, [430, -35], [505, 310]), t = (c, d) => a(c, ...[[500, 20], [430, 60], [330, 135], [250, 190], [225, 225], [120, 300], [45, 390], [130, 402], [180, 330], [245, 275], [236, 350], [195, 432], [270, 445], [342, 330], [505, 95]].map(([x, y]) => [x + d, y + d])); t('#15161a', 9); t('#f4f1ea', 0); a('#15161a', [450, 100], [300, 245], [310, 265], [398, 188]); a('#bf1c2c', [440, 118], [318, 244], [388, 184]); }],
  JSX: ['JSX', '#8d9094', W, W, W, null, (k) => {                               // the X, as two red chevrons
    k.fill(W); const a = k.photo(80, 138, [76, 112], [44, 59]); a('#cf1020', [53, 90], [62, 90], [71, 102], [81, 91], [86, 98], [71, 112]); a('#cf1020', [71, 117], [103, 157], [95, 157], [71, 127], [58, 141], [55, 133]); a('#cf1020', [30, 80], [44, 80], [59.5, 140], [40, 140]); }],
  KEN: ['KENMORE AIR', '#23272b', W, W, W, null, (k) => { k.fill(W); }],
  ATN: ['ATI', '#14244a', W, '#14244a', '#14244a', null, (k) => {               // blue arcs falling to the back
    k.fill(W); const a = k.photo(50, 155, [41, 130], [18, 50], k.soft), arc = (c, d, ...p) => a(c, [0, p[0][1] + d], ...p.map(([x, y]) => [x - d, y + d]), [95, 180], [95, 180], [0, 180]);
    arc('#3a9db5', 0, [35, 77], [55, 85], [75, 102], [90, 122], [105, 143], [122, 180]); arc('#fff', 0, [35, 99], [50, 101], [65, 107], [80, 121], [92, 137], [112, 180]); arc('#1d6a9c', 1.6, [35, 99], [50, 101], [65, 107], [80, 121], [92, 137], [112, 180]);
    arc('#fff', 0, [42, 120], [55, 122], [68, 130], [78, 142], [95, 180]); arc('#14244a', 1.6, [42, 120], [55, 122], [68, 130], [78, 142], [95, 180]); }],
  RCH: ['U.S. AIR FORCE', '#33383d', '#8a9197', '#8a9197', '#8a9197', null, (k) => { k.fill('#8a9197'); }],
};

export const COLUMNS = 8, ROWS = 8;                          // cells of 256: the fin above, a strip for the name at the foot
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
