// Draws every card into profile/cards/ and writes README.md
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as si from 'simple-icons';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...a) => path.join(ROOT, ...a);
const cfg = JSON.parse(await fs.readFile(P('profile/config.json'), 'utf8'));
const LOOP = cfg.loopSeconds ?? 12.5;
const MODES = cfg.themeMode === 'auto' ? ['light', 'dark'] : [cfg.themeMode ?? 'light'];

// ---------------------------------------------------------------- helpers
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r = n => Math.round(n * 100) / 100;
const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lerpHex = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const ramp = (stops, t) => { const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(x); return lerpHex(stops[i], stops[i + 1], x - i); };
const short = n => (n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dt = s => new Date(s + 'T00:00:00Z');
const fmtD = (s, y = true) => { const d = dt(s); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}${y ? ', ' + d.getUTCFullYear() : ''}`; };
const fmtRange = (a, b) => (dt(a).getUTCFullYear() === dt(b).getUTCFullYear() ? `${fmtD(a, false)} - ${fmtD(b)}` : `${fmtD(a)} - ${fmtD(b)}`);
const wrap = (s, n, max) => { const lines = []; let cur = ''; for (const w of s.split(' ')) { if ((cur + ' ' + w).trim().length > n) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); } if (cur) lines.push(cur); if (lines.length > max) { lines.length = max; lines[max - 1] = lines[max - 1].slice(0, n - 3) + '...'; } return lines; };
const trim = (s, n) => (s.length > n ? s.slice(0, n - 3) + '...' : s);

// ---------------------------------------------------------------- data (real or labelled sample)
function sampleData() {
  const rnd = rng(7), end = new Date(); end.setUTCHours(0, 0, 0, 0); const days = []; let total = 0;
  for (let i = 370; i >= 0; i--) { const d = new Date(end - i * 864e5), c = rnd() < 0.45 ? 0 : 1 + Math.floor(rnd() ** 2 * 8); total += c; days.push({ date: d.toISOString().slice(0, 10), count: c }); }
  return { sample: true, login: cfg.username, followers: 0, repos: cfg.projects.length, stars: 0, commits: 0, prs: 0, issues: 0, languageBasis: 'repos',
    languages: [{ name: 'Dart', size: 3 }, { name: 'JavaScript', size: 3 }], repoList: cfg.projects.map(n => ({ name: n, url: `https://github.com/${cfg.username}/${n}`, description: null, language: null, stars: 0, topics: [], pushedAt: null })),
    calendar: { total, days } };
}
let data = null;
try { data = JSON.parse(await fs.readFile(P('profile/data/github.json'), 'utf8')); } catch { /* none */ }
if (!data) { console.log('No profile/data/github.json: using labelled sample data.'); data = sampleData(); }
const days = data.calendar.days;

function streaks(ds) {
  let best = { len: 0, s: 0, e: -1 }, cur = 0, start = 0;
  ds.forEach((d, i) => { if (d.count > 0) { if (!cur) start = i; cur++; if (cur > best.len) best = { len: cur, s: start, e: i }; } else cur = 0; });
  let e = ds.length - 1; if (e >= 0 && ds[e].count === 0) e--;
  let s = e; while (s >= 0 && ds[s].count > 0) s--; s++;
  return { best, cur: e >= 0 && ds[e].count > 0 ? { len: e - s + 1, s, e } : { len: 0, s: 0, e: -1 } };
}

// ---------------------------------------------------------------- fonts + icons
const fontReg = await fs.readFile(P('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff'));
const fontBold = await fs.readFile(P('node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff'));
const FALLBACK = {
  db: '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v6.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V5.5M4.5 12v6.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V12"/>',
  in: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 10.5V16M8 7.8v.01M12 16v-5.5M12 12.8c0-1.5 1-2.3 2.2-2.3s2.3.8 2.3 2.3V16"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7.5 12 13.5l8.5-6"/>',
  code: '<path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>'
};
function icon(key, x, y, size, color, fb = 'code') {
  const ic = si['si' + key[0].toUpperCase() + key.slice(1)], s = size / 24;
  if (ic) return `<path transform="translate(${r(x)} ${r(y)}) scale(${r(s)})" fill="${color}" d="${ic.path}"/>`;
  return `<g transform="translate(${r(x)} ${r(y)}) scale(${r(s)})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FALLBACK[fb] ?? FALLBACK.code}</g>`;
}

// ---------------------------------------------------------------- card builder
// Every animated element gets class "p a <type><bucket>". Each bucket has its own keyframes, so the build is
// ordered by delay but the CLEAR happens for everything at once (88% -> 94% of the loop). Clean and in sync.
function keyframe(type, b) {
  const a = Math.min(70, (b * 0.05 / LOOP) * 100), e = a + 4, A = r(a), E = r(e);
  const from = { pop: 'transform:scale(.5);opacity:0', flip: 'transform:scaleX(0);opacity:0', drop: 'transform:translateY(-26px);opacity:0', slide: 'transform:translateX(-18px);opacity:0', fade: 'opacity:0' }[type];
  const to = { pop: 'transform:scale(1);opacity:1', flip: 'transform:scaleX(1);opacity:1', drop: 'transform:translateY(0);opacity:1', slide: 'transform:translateX(0);opacity:1', fade: 'opacity:1' }[type];
  if (type === 'glow') return `0%,${A}%{opacity:0}${r(a + 3)}%{opacity:.9}${r(a + 9)}%,100%{opacity:0}`;
  return `0%,${A}%{${from}}${E}%,88%{${to}}94%,100%{${from}}`;
}
class Card {
  constructor(w, h, t, alt) { this.w = w; this.h = h; this.t = t; this.alt = alt; this.parts = []; this.kf = new Map(); this.chars = { 400: new Set(), 700: new Set() }; }
  an(type, delay = 0) { const b = Math.round(delay / 0.05), name = `${type}${b}`; this.kf.set(name, [type, b]); return `p a ${name}`; }
  add(s) { this.parts.push(s); }
  frame() { this.add(`<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="22" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>`); }
  tx(x, y, str, { size = 20, fill = this.t.text, weight = 400, anchor = 'start', cls = '' } = {}) {
    for (const ch of str) this.chars[weight].add(ch);
    return `<text x="${r(x)}" y="${r(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}>${esc(str)}</text>`;
  }
  text(...a) { this.add(this.tx(...a)); }
  sq(x, y, s, fill, { rx = 2, cls = '', stroke = '', h = s } = {}) {
    return `<rect x="${r(x)}" y="${r(y)}" width="${r(s)}" height="${r(h)}" rx="${rx}" fill="${fill}"${stroke}${cls ? ` class="${cls}"` : ''}/>`;
  }
  grp(type, delay, inner) { return `<g class="${this.an(type, delay)}">${inner}</g>`; }
  sampleTag() { if (data.sample) this.text(this.w - 28, this.h - 18, 'Sample data', { size: 13, fill: this.t.text2, anchor: 'end' }); }
  async svg() {
    let faces = '';
    for (const [wt, buf] of [[400, fontReg], [700, fontBold]]) {
      const chars = [...this.chars[wt]].join('');
      if (!chars) continue;
      const sub = await subsetFont(buf, chars + ' ', { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JB;font-weight:${wt};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
    }
    let names = '', frames = '', base = '';
    for (const [name, [type, b]] of this.kf) { names += `.${name}{animation-name:${name}}`; frames += `@keyframes ${name}{${keyframe(type, b)}}`; if (type === 'glow') base += `.${name}{opacity:0}`; }
    const css = `${faces}text{font-family:JB,'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace;white-space:pre}.p{transform-box:fill-box;transform-origin:center}${base}@media (prefers-reduced-motion:no-preference){.a{animation-duration:${LOOP}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.25,.8,.3,1)}${names}${frames}.blink{animation:blink 1s steps(1) infinite}@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" xml:space="preserve" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.alt)}"><title>${esc(this.alt)}</title><style>${css}</style>${this.parts.join('')}</svg>`;
  }
}
const emptyPattern = (id, pitch, sq, fill) => `<pattern id="${id}" width="${r(pitch)}" height="${r(pitch)}" patternUnits="userSpaceOnUse"><rect width="${r(sq)}" height="${r(sq)}" rx="${r(sq * 0.24)}" fill="${fill}"/></pattern>`;

// ---------------------------------------------------------------- 5x7 pixel font
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], ' ': [0, 0, 0, 0, 0, 0, 0]
};

// ---------------------------------------------------------------- photo (prepared cutout) -> N x N cells
const photoCache = {};
async function photoCells(N) {
  if (photoCache[N]) return photoCache[N];
  const file = P(cfg.photo), meta = await sharp(file).metadata(), side = Math.min(meta.width, meta.height);
  const crop = { left: 0, top: 0, width: side, height: side }, sigma = side / N / 3.2;
  // blur first, resize second (sharp would otherwise resize before it blurs)
  const toCells = async buf => sharp(buf).resize(N, N, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true });
  const grey = await toCells(await sharp(file).extract(crop).flatten({ background: '#ffffff' }).greyscale().blur(sigma).png().toBuffer());
  const alpha = await toCells(await sharp(file).ensureAlpha().extractChannel(3).extract(crop).blur(sigma).png().toBuffer());
  const lum = Array.from({ length: N * N }, (_, i) => grey.data[i * grey.info.channels] / 255), bg = Array.from({ length: N * N }, (_, i) => alpha.data[i * alpha.info.channels] < 100);
  const sub = lum.filter((_, i) => !bg[i]).sort((a, b) => a - b), lo = sub[Math.floor(sub.length * 0.01)], hi = sub[Math.floor(sub.length * 0.99)];
  return (photoCache[N] = lum.map((v, i) => ({ bg: bg[i], d: Math.pow(1 - Math.min(1, Math.max(0, (v - lo) / (hi - lo))), 1) })));
}

// ---------------------------------------------------------------- cards
async function header(t) {
  const c = new Card(1280, 420, t, `${cfg.shortName}: ${cfg.role}, ${cfg.location}. Photo and name drawn as grids of squares.`);
  c.frame();
  const N = cfg.photoGrid ?? 56, pitch = 358.4 / N, sq = pitch * 0.84, x0 = 36, y0 = 31, cells = await photoCells(N);
  const shades = [...Array(7)].map((_, k) => ramp(t.sq.slice(1), k / 6));
  const rings = new Map();
  cells.forEach((cell, i) => {
    if (cell.bg) return;
    const x = i % N, y = (i / N) | 0, v = t.mode === 'light' ? cell.d : 1 - cell.d, b = Math.round(Math.hypot(x - N / 2, y - N / 2) * 0.035 / 0.05);
    rings.set(b, (rings.get(b) ?? '') + c.sq(x0 + x * pitch, y0 + y * pitch, sq, shades[Math.round(v * 6)], { rx: r(sq * 0.24) }));
  });
  c.add(`<defs>${emptyPattern('pe', pitch, sq, t.sq[0])}${emptyPattern('pg', 19.6, 16, t.sq[0])}</defs><rect x="${x0}" y="${y0}" width="${r(N * pitch)}" height="${r(N * pitch)}" fill="url(#pe)"/>`);
  for (const [b, inner] of [...rings].sort((a, b) => a[0] - b[0])) c.add(c.grp('fade', b * 0.05, inner));
  // name on a grid of squares
  const word = cfg.shortName.toUpperCase().slice(0, 8), nameCols = word.length * 6 - 1, COLS = 40, ROWS = 9, gp = 19.6, gs = 16, gx = 452, gy = 52;
  const startC = Math.floor((COLS - nameCols) / 2), startR = 1, lit = new Map();
  [...word].forEach((ch, ci) => (GLYPHS[ch] ?? GLYPHS[' ']).forEach((row, ry) => { for (let bx = 0; bx < 5; bx++) if (row & (1 << (4 - bx))) lit.set((startR + ry) * COLS + startC + ci * 6 + bx, ci * 6 + bx); }));
  c.add(`<rect x="${gx}" y="${gy}" width="${COLS * gp}" height="${ROWS * gp}" fill="url(#pg)"/>`);
  const rnd = rng(11); let dots = '', name = '', sweep = '';
  const glow = lerpHex(t.sq[3], '#ffffff', 0.55);
  for (let ry = 0; ry < ROWS; ry++) for (let cx = 0; cx < COLS; cx++) {
    const X = gx + cx * gp, Y = gy + ry * gp, key = ry * COLS + cx;
    if (lit.has(key)) {
      name += c.sq(X, Y, gs, t.sq[4], { rx: 3.6, cls: c.an('pop', 0.9 + lit.get(key) * 0.045) });
      sweep += c.sq(X, Y, gs, glow, { rx: 3.6, cls: c.an('glow', 2.7 + lit.get(key) * 0.05) });
    } else if (rnd() < 0.1) dots += c.sq(X, Y, gs, t.sq[1], { rx: 3.6 });
  }
  c.add(c.grp('fade', 0.3, dots) + name + sweep);
  const mx = gx + COLS * gp / 2 - 1.5, by = gy + ROWS * gp + 62;
  c.add(c.tx(mx, by, cfg.role, { size: 32, weight: 700, anchor: 'middle', cls: c.an('fade', 2.6) }));
  c.add(c.tx(mx, by + 42, cfg.location, { size: 21, fill: t.text2, anchor: 'middle', cls: c.an('fade', 2.9) }));
  return c;
}

async function about(t) {
  const A = cfg.about, q = s => `'${s}'`, list = arr => arr.flatMap((s, i) => [...(i ? [[', ', 'p']] : []), [q(s), 's']]);
  const lines = [
    [['class ', 'k'], [A.className, 'b'], [' extends ', 'k'], ['Developer', 't'], [' {', 'p']],
    [['  final ', 'k'], ['role', 't'], [' = ', 'p'], [q(A.role), 's'], [';', 'p']],
    [['  final ', 'k'], ['interests', 't'], [' = [', 'p'], ...list(A.interests), ['];', 'p']],
    [['  final ', 'k'], ['exploring', 't'], [' = ', 'p'], [q(A.exploring), 's'], [';', 'p']],
    [['  final ', 'k'], ['learning', 't'], [' = [', 'p'], ...list(A.learning), ['];', 'p']],
    [['  final ', 'k'], ['goals', 't'], [' = ', 'p'], [q(A.goals), 's'], [';', 'p']],
    [],
    [['  String ', 'k'], ['funFact', 't'], ['() => ', 'p'], [q(A.funFact), 's'], [';', 'p']],
    [['}', 'p']]
  ];
  const col = { k: [t.sq[3], 700], b: [t.text, 700], t: [t.text, 400], p: [t.text2, 400], s: [t.sq[4], 400] };
  const h = 64 + 56 + (lines.length - 1) * 44 + 44;
  const c = new Card(1280, h, t, `About me as code: ${A.role}. Interests: ${A.interests.join(', ')}. Exploring: ${A.exploring}. Learning: ${A.learning.join(', ')}. Goals: ${A.goals}. Fun fact: ${A.funFact}.`);
  c.frame();
  [3, 2, 1].forEach((k, i) => c.add(c.sq(36 + i * 22, 25, 14, t.sq[k], { rx: 3 })));
  c.add(`<rect x="130" y="14" width="190" height="36" rx="9" fill="${t.sq[0]}"/>`);
  c.text(225, 38, 'about.dart', { size: 18, anchor: 'middle' });
  c.add(`<rect x="2" y="64" width="${c.w - 4}" height="2" fill="${t.border}"/>`);
  let last = { x: 100, y: 0 };
  lines.forEach((segs, i) => {
    const y = 120 + i * 44, d0 = 0.4 + i * 0.4; let x = 100, body = c.tx(76, y, String(i + 1), { size: 18, fill: t.text2, anchor: 'end' }), n = 0;
    for (const [s, k] of segs) { body += c.tx(x, y, s, { size: 22, fill: col[k][0], weight: col[k][1] }); x += s.length * 13.2; n += s.length; }
    c.add(c.grp('slide', d0, body));
    const mm = Math.min(11, Math.ceil(n / 8)); let m = '';
    for (let k = 0; k < mm; k++) m += c.sq(1128 + k * 9.5, y - 13, 7, k < 2 ? t.sq[3] : t.sq[1 + (k % 2)], { rx: 1.8 });
    if (n) c.add(c.grp('fade', d0 + 0.1, m));
    last = { x, y };
  });
  c.add(`<rect class="blink" x="${r(last.x + 4)}" y="${last.y - 19}" width="11" height="24" fill="${t.sq[3]}"/>`);
  return c;
}

const TW = 100, TH = 90, TG = 11;
function layoutPanel(cat, w) {
  const per = Math.max(1, Math.floor((w - 32 + TG) / (TW + TG))), tiles = [], chips = [];
  cat.items.forEach((it, i) => tiles.push({ it, x: 16 + (i % per) * (TW + TG), y: 52 + Math.floor(i / per) * (TH + 10) }));
  let y = 52 + Math.ceil(cat.items.length / per) * (TH + 10) - (cat.items.length ? 0 : 6), x = 16;
  for (const label of cat.chips ?? []) { const cw = label.length * 8.4 + 26; if (x + cw > w - 16) { x = 16; y += 40; } chips.push({ label, x, y, w: cw }); x += cw + 8; }
  return { h: (cat.chips?.length ? y + 40 : y) + 10, tiles, chips };
}
async function stack(t) {
  const cats = cfg.stack, total = cats.reduce((a, c) => a + c.items.length + (c.chips?.length ?? 0), 0), logos = cats.reduce((a, c) => a + c.items.length, 0);
  const rowsIdx = [[0, 1], [2, 3], [4, 5], [6]], placed = [];
  let y = 90;
  for (const ids of rowsIdx) {
    const w = ids.length === 1 ? 1200 : 590, lays = ids.map(i => layoutPanel(cats[i], w)), hRow = Math.max(...lays.map(l => l.h));
    ids.forEach((ci, k) => placed.push({ cat: cats[ci], lay: lays[k], x: 40 + k * 610, y, w, h: hRow }));
    y += hRow + 20;
  }
  const c = new Card(1280, y - 20 + 40, t, 'Skills and tech stack: ' + cats.map(k => `${k.title}: ${[...k.items.map(i => i.name), ...(k.chips ?? [])].join(', ')}`).join('. '));
  c.frame();
  c.text(40, 62, 'Stack', { size: 30, weight: 700 });
  c.text(1240, 62, `${logos} tools - ${total} skills`, { size: 17, fill: t.text2, anchor: 'end' });
  let n = 0;
  for (const p of placed) {
    c.add(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="16" fill="none" stroke="${t.border}" stroke-width="1.5"/>`);
    c.text(p.x + 18, p.y + 33, p.cat.title, { size: 17, weight: 700 });
    for (const tl of p.lay.tiles) {
      const x = p.x + tl.x, y2 = p.y + tl.y;
      c.add(c.grp('flip', 0.2 + n++ * 0.05, `<rect x="${x}" y="${y2}" width="${TW}" height="${TH}" rx="12" fill="${t.sq[0]}"/>${icon(tl.it.icon, x + TW / 2 - 19, y2 + 15, 38, t.sq[3], tl.it.fallback)}${c.tx(x + TW / 2, y2 + TH - 15, tl.it.name, { size: 12, anchor: 'middle' })}`));
    }
    for (const ch of p.lay.chips) {
      const x = p.x + ch.x, y2 = p.y + ch.y;
      c.add(c.grp('pop', 0.3 + n++ * 0.04, `<rect x="${r(x)}" y="${y2}" width="${r(ch.w)}" height="32" rx="8" fill="${t.sq[0]}" stroke="${t.border}"/>${c.tx(x + ch.w / 2, y2 + 21, ch.label, { size: 14, anchor: 'middle' })}`));
    }
  }
  return c;
}

async function stats(t) {
  const c = new Card(630, 420, t, `Stats: ${data.commits} commits, ${data.prs} pull requests and ${data.issues} issues in the past year; ${data.stars} stars and ${data.repos} repositories in total.`);
  c.frame();
  c.text(32, 56, 'Stats', { size: 30, weight: 700 });
  c.text(136, 55, 'commits, PRs, issues: past year', { size: 14, fill: t.text2 });
  const vals = [['commits', data.commits], ['PRs', data.prs], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const maxv = Math.max(10, ...vals.map(v => v[1])), TWd = 56, G = 30, x0 = (630 - (5 * TWd + 4 * G)) / 2, floor = 350;
  vals.forEach(([label, v], i) => {
    const n = v <= 0 ? 0 : Math.min(12, Math.max(1, Math.ceil(12 * Math.log10(v + 1) / Math.log10(maxv + 1)))), x = x0 + i * (TWd + G), d0 = 0.3 + i * 0.25;
    if (!n) c.add(c.sq(x, floor - 17, TWd, t.sq[0], { rx: 3, h: 17 }));
    for (let j = 0; j < n; j++) c.add(c.sq(x, floor - (j + 1) * 20 + 3, TWd, ramp([t.sq[2], t.sq[3], t.sq[4]], n > 1 ? j / (n - 1) : 0.5), { rx: 3, h: 17, cls: c.an('drop', d0 + j * 0.07) }));
    c.add(c.tx(x + TWd / 2, floor - Math.max(n, 1) * 20 - 8, short(v), { size: 24, weight: 700, fill: n ? t.sq[3] : t.text2, anchor: 'middle', cls: c.an('fade', d0 + n * 0.07 + 0.15) }));
    c.text(x + TWd / 2, floor + 32, label, { size: 16, fill: t.text2, anchor: 'middle' });
  });
  c.add(`<rect x="28" y="${floor + 3}" width="${630 - 56}" height="2" fill="${t.border}"/>`);
  c.sampleTag();
  return c;
}

async function languages(t) {
  const total = data.languages.reduce((a, l) => a + l.size, 0), sorted = [...data.languages].sort((a, b) => b.size - a.size);
  const ent = sorted.slice(0, 4).map(l => ({ name: l.name, size: l.size })), other = sorted.slice(4).reduce((a, l) => a + l.size, 0);
  if (other > 0) ent.push({ name: 'Other', size: other });
  const raw = ent.map(e => (total ? e.size / total * 100 : 0)), cnt = raw.map(Math.floor);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).slice(0, total ? 100 - cnt.reduce((a, b) => a + b, 0) : 0).forEach(([, i]) => cnt[i]++);
  const fills = [t.sq[4], t.sq[3], t.sq[2], t.sq[1], null], basis = data.languageBasis === 'bytes' ? 'share of code' : 'share of repositories';
  const c = new Card(630, 420, t, `Languages (${basis}): ` + ent.map((e, i) => `${e.name} ${cnt[i]}%`).join(', '));
  c.frame();
  c.text(32, 56, 'Languages', { size: 30, weight: 700 });
  c.text(222, 55, basis, { size: 14, fill: t.text2 });
  const order = []; ent.forEach((e, i) => { for (let k = 0; k < cnt[i]; k++) order.push(i); });
  c.add(`<defs>${emptyPattern('pl', 26, 22, t.sq[0]).replace('rx="5.28"', 'rx="4"')}</defs><rect x="36" y="96" width="260" height="260" fill="url(#pl)"/>`);
  for (let i = 0; i < 100; i++) {
    const k = order[i]; if (k === undefined) continue;
    c.add(c.sq(36 + (i % 10) * 26, 96 + Math.floor(i / 10) * 26, 22, fills[k] ?? t.card, { rx: 4, cls: c.an('pop', 0.2 + i * 0.022), stroke: fills[k] ? '' : ` stroke="${t.text2}" stroke-width="1.5"` }));
  }
  ent.forEach((e, i) => {
    const y = 118 + i * 48;
    c.add(c.sq(336, y - 16, 20, fills[i] ?? t.card, { rx: 4, stroke: fills[i] ? '' : ` stroke="${t.text2}" stroke-width="1.5"` }));
    c.text(368, y, trim(e.name, 11), { size: 19 });
    c.text(596, y, `${cnt[i]}%`, { size: 19, weight: 700, anchor: 'end' });
  });
  c.sampleTag();
  return c;
}

async function streak(t) {
  const st = streaks(days), levels = days.filter(d => d.count > 0).map(d => d.count).sort((a, b) => a - b);
  const qn = f => levels[Math.min(levels.length - 1, Math.floor(levels.length * f))] ?? 1, [q1, q2, q3] = [qn(0.25), qn(0.5), qn(0.75)];
  const lvl = n => (n === 0 ? 0 : n <= q1 ? 1 : n <= q2 ? 2 : n <= q3 ? 3 : 4);
  const c = new Card(1280, 360, t, `Contributions over the past year: ${data.calendar.total} total, current streak ${st.cur.len} days, longest streak ${st.best.len} days.`);
  c.frame();
  c.text(40, 56, 'Contributions', { size: 30, weight: 700 }); c.text(300, 56, 'past year', { size: 18, fill: t.text2 });
  const gx = 40, gy = 104, pitch = 15.4, s = 12.4, dow0 = dt(days[0].date).getUTCDay(), pos = i => ({ col: Math.floor((i + dow0) / 7), row: (i + dow0) % 7 });
  const colsG = new Map(); let labels = '', lastMonth = -1, lastLabel = -9;
  days.forEach((d, i) => {
    const { col, row } = pos(i), x = gx + col * pitch, y = gy + row * pitch, m = dt(d.date).getUTCMonth();
    c.add(c.sq(x, y, s, t.sq[0], { rx: 2.4 }));
    if (d.count > 0) colsG.set(col, (colsG.get(col) ?? '') + c.sq(x, y, s, t.sq[lvl(d.count)], { rx: 2.4 }));
    if (row === 0 && m !== lastMonth) { lastMonth = m; if (col - lastLabel >= 3 && col < 51) { lastLabel = col; labels += c.tx(x, gy - 10, MON[m], { size: 12, fill: t.text2 }); } }
  });
  for (const [col, inner] of [...colsG].sort((a, b) => a[0] - b[0])) c.add(c.grp('fade', 0.1 + col * 0.035, inner));
  c.add(labels);
  const n = st.best.len, step = n ? Math.min(0.12, 2.2 / n) : 0;
  for (let i = st.best.s; i <= st.best.e; i++) { const { col, row } = pos(i); c.add(c.sq(gx + col * pitch, gy + row * pitch, s, t.sq[4], { rx: 2.4, cls: c.an('pop', 2.2 + (i - st.best.s) * step), stroke: ` stroke="${t.text}" stroke-width="1.4"` })); }
  const ly = gy + 7 * pitch + 30;
  c.text(gx, ly + 11, 'Less', { size: 13, fill: t.text2 });
  t.sq.forEach((col, k) => c.add(c.sq(gx + 44 + k * 18, ly, 12.4, col, { rx: 2.4 })));
  c.text(gx + 44 + 5 * 18 + 6, ly + 11, 'More', { size: 13, fill: t.text2 });
  const blocks = [[data.calendar.total.toLocaleString('en-US'), 'total contributions', `${fmtD(days[0].date)} - ${fmtD(days.at(-1).date)}`],
    [`${st.cur.len} days`, 'current streak', st.cur.len ? fmtRange(days[st.cur.s].date, days[st.cur.e].date) : 'no active streak'],
    [`${st.best.len} days`, 'longest streak', st.best.len ? fmtRange(days[st.best.s].date, days[st.best.e].date) : 'no streak yet']];
  blocks.forEach(([big, label, date], i) => {
    const y = 64 + i * 90;
    c.add(c.grp('fade', 0.6 + i * 0.4, `${c.tx(930, y + 34, big, { size: 38, weight: 700, fill: t.sq[3] })}${c.tx(930, y + 58, label, { size: 17 })}${c.tx(930, y + 80, date, { size: 14, fill: t.text2 })}`));
  });
  c.sampleTag();
  return c;
}

async function projectsTitle(t) {
  const c = new Card(1280, 120, t, 'Projects');
  c.frame();
  c.text(40, 74, 'Projects', { size: 40, weight: 700 });
  for (let i = 0; i < 24; i++) c.add(c.sq(820 + i * 17, 46, 13.6, t.sq[1 + (i % 4)], { rx: 2.4, cls: c.an('pop', 0.2 + i * 0.06) }));
  c.text(1240, 98, 'selected repositories', { size: 16, fill: t.text2, anchor: 'end' });
  return c;
}

const repoOf = name => (data.repoList ?? []).find(x => x.name.toLowerCase() === name.toLowerCase()) ?? { name, url: `https://github.com/${cfg.username}/${name}`, description: null, language: null, stars: 0, topics: [], pushedAt: null };
const projLangs = [...new Set(cfg.projects.map(n => repoOf(n).language).filter(Boolean))];
function project(idx) {
  return async t => {
    const p = repoOf(cfg.projects[idx]), up = p.pushedAt ? `updated ${MON[new Date(p.pushedAt).getUTCMonth()]} ${new Date(p.pushedAt).getUTCFullYear()}` : '';
    const c = new Card(630, 220, t, `${p.name}${p.description ? ': ' + p.description : ''}. ${p.language ?? 'No language detected'}, ${p.stars} stars${up ? ', ' + up : ''}.`);
    c.frame();
    const size = Math.min(28, Math.floor(560 / (p.name.length * 0.6)));
    const desc = p.description ? wrap(p.description, 46, 2).map((l, i) => c.tx(32, 108 + i * 30, l, { size: 20, fill: t.text2 })).join('') : c.tx(32, 108, 'No description yet', { size: 20, fill: t.text2 });
    c.add(c.grp('slide', 0.3 + idx * 0.2, c.tx(32, 62, p.name, { size, weight: 700 }) + desc));
    const dot = [t.sq[3], t.sq[2], t.sq[4], t.sq[1]][Math.max(0, projLangs.indexOf(p.language)) % 4];
    let row = p.language ? c.sq(32, 160, 16, dot, { rx: 3 }) + c.tx(58, 174, p.language, { size: 18 }) : c.tx(32, 174, 'no language yet', { size: 16, fill: t.text2 });
    row += c.tx(300, 174, `stars ${p.stars}`, { size: 17 });
    c.add(c.grp('fade', 0.7 + idx * 0.2, row));
    c.add(c.grp('fade', 0.9 + idx * 0.2, `${c.tx(32, 202, up || ' ', { size: 15, fill: t.text2 })}${c.tx(598, 202, (p.topics ?? []).slice(0, 3).join('  '), { size: 15, fill: t.text2, anchor: 'end' })}`));
    for (let k = 0; k < 3; k++) c.add(c.sq(554 + k * 18, 24, 12, t.sq[2 + (k % 2)], { rx: 2.4, cls: c.an('pop', 1.2 + idx * 0.2 + k * 0.1) }));
    return c;
  };
}

function link(idx) {
  return async t => {
    const l = cfg.links[idx], c = new Card(300, 100, t, `${l.name}: ${l.handle}`);
    c.frame();
    c.add(c.grp('pop', 0.2 + idx * 0.2, `${c.sq(22, 22, 56, t.sq[0], { rx: 10, stroke: ` stroke="${t.border}" stroke-width="1.5"` })}${icon(l.icon, 34, 34, 32, t.sq[3], l.fallback)}`));
    c.add(c.grp('fade', 0.4 + idx * 0.2, `${c.tx(94, 52, l.name, { size: 24, weight: 700 })}${c.tx(94, 76, trim(l.handle, 22), { size: 14, fill: t.text2 })}`));
    for (let k = 0; k < 3; k++) c.add(c.sq(256 + k * 11, 18, 8, t.sq[2 + (k % 2)], { rx: 2, cls: c.an('pop', 0.8 + idx * 0.2 + k * 0.1) }));
    return c;
  };
}

async function footer(t) {
  const c = new Card(1280, 190, t, 'git push origin main: Everything up-to-date');
  c.frame();
  c.add(c.tx(40, 66, '$ git push origin main', { size: 28, weight: 700, cls: c.an('fade', 0.1) }));
  c.add(`<defs>${emptyPattern('pf', 22, 16, t.sq[0]).replace('rx="3.84"', 'rx="3"')}</defs><rect x="40" y="100" width="1144" height="16" fill="url(#pf)"/>`);
  for (let i = 0; i < 52; i++) c.add(c.sq(40 + i * 22, 100, 16, ramp([t.sq[2], t.sq[3], t.sq[4]], i / 51), { rx: 3, cls: c.an('pop', 0.8 + i * 0.045) }));
  c.add(c.tx(40, 160, 'Everything up-to-date', { size: 24, weight: 700, fill: t.sq[3], cls: c.an('fade', 3.4) }));
  return c;
}

// ---------------------------------------------------------------- layout
const reg = [
  { id: 'header', build: header, width: '100%' },
  { id: 'about', build: about, width: '100%' },
  { id: 'stack', build: stack, width: '100%' },
  { id: 'stats', build: stats, width: '49%' },
  { id: 'languages', build: languages, width: '49%' },
  { id: 'streak', build: streak, width: '100%' },
  { id: 'projects-title', build: projectsTitle, width: '100%' },
  ...cfg.projects.map((n, i) => ({ id: `project-${i + 1}`, build: project(i), width: '49%', href: repoOf(n).url })),
  ...cfg.links.map((l, i) => ({ id: `link-${i + 1}`, build: link(i), width: '23%', href: l.url })),
  { id: 'footer', build: footer, width: '100%' }
];
const rows = [['header'], ['about'], ['stack'], ['stats', 'languages'], ['streak'], ['projects-title'], ['project-1', 'project-2'], ['project-3', 'project-4'], ['link-1', 'link-2', 'link-3', 'link-4'], ['footer']];

await fs.mkdir(P('profile/cards'), { recursive: true });
for (const f of await fs.readdir(P('profile/cards'))) if (f.endsWith('.svg')) await fs.unlink(P('profile/cards', f));
const manifest = [];
for (const card of reg) {
  let alt = '';
  for (const mode of MODES) {
    const c = await card.build({ ...cfg.theme[mode], mode });
    alt = c.alt;
    await fs.writeFile(P('profile/cards', `${card.id}-${mode}.svg`), await c.svg());
  }
  manifest.push({ id: card.id, alt, width: card.width, href: card.href });
}
await fs.writeFile(P('profile/cards/manifest.json'), JSON.stringify({ modes: MODES, rows, cards: manifest }, null, 1));

const byId = Object.fromEntries(manifest.map(m => [m.id, m]));
const pic = m => {
  const p = MODES.length === 1 ? `<img src="profile/cards/${m.id}-${MODES[0]}.svg" alt="${esc(m.alt)}" width="${m.width}">`
    : `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${m.id}-dark.svg"><img src="profile/cards/${m.id}-light.svg" alt="${esc(m.alt)}" width="${m.width}"></picture>`;
  return m.href ? `<a href="${esc(m.href)}">${p}</a>` : p;
};
await fs.writeFile(P('README.md'), rows.map(row => `<p align="center">\n${row.map(id => pic(byId[id])).join('\n')}\n</p>`).join('\n\n') + '\n');
console.log(`Rendered ${reg.length} cards (${MODES.join(' + ')}) -> profile/cards/, wrote README.md${data.sample ? ' (sample data)' : ' (' + (data.source ?? 'real data') + ')'}.`);
