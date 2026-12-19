// Draws every card twice (light + dark) into profile/cards/ and writes README.md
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

// ---------------------------------------------------------------- helpers
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r = n => Math.round(n * 100) / 100;
const dly = s => `style="animation-delay:${r(s)}s"`;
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

// ---------------------------------------------------------------- data (real or sample)
function sampleData() {
  const rnd = rng(7), end = new Date(); end.setUTCHours(0, 0, 0, 0);
  const days = []; let total = 0;
  for (let i = 370; i >= 0; i--) {
    const d = new Date(end - i * 864e5), wk = d.getUTCDay() % 6 === 0;
    const burst = (i > 40 && i < 52) || (i > 200 && i < 214);
    const c = burst ? 1 + Math.floor(rnd() * 6) : rnd() < (wk ? 0.22 : 0.42) ? 0 : 1 + Math.floor(rnd() ** 2 * 8);
    total += c; days.push({ date: d.toISOString().slice(0, 10), count: c });
  }
  return { sample: true, login: cfg.username, followers: 1, repos: 14, stars: 3, commits: 412, prs: 9, issues: 4,
    languages: [{ name: 'Dart', size: 420 }, { name: 'JavaScript', size: 310 }, { name: 'Python', size: 150 }, { name: 'C++', size: 70 }, { name: 'HTML', size: 50 }],
    calendar: { total, days } };
}
let data = null;
try { data = JSON.parse(await fs.readFile(P('profile/data/github.json'), 'utf8')); } catch { /* no fetched data */ }
if (!data) { console.log('No profile/data/github.json: using sample data (cards will say "Sample data").'); data = sampleData(); }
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
const KEYFRAMES = `@keyframes pop{0%{transform:scale(0);opacity:0}5%{transform:scale(1.3);opacity:1}8%,86%{transform:scale(1);opacity:1}92%,100%{transform:scale(0);opacity:0}}
@keyframes flip{0%{transform:scaleX(0);opacity:0}7%{transform:scaleX(1.05);opacity:1}10%,86%{transform:scaleX(1);opacity:1}92%,100%{transform:scaleX(0);opacity:0}}
@keyframes drop{0%{transform:translateY(-46px);opacity:0}6%{transform:translateY(3px);opacity:1}8%,86%{transform:translateY(0);opacity:1}92%,100%{transform:translateY(0);opacity:0}}
@keyframes slide{0%{transform:translateX(-26px);opacity:0}7%,86%{transform:translateX(0);opacity:1}92%,100%{transform:translateX(0);opacity:0}}
@keyframes fade{0%{opacity:0}6%,86%{opacity:1}92%,100%{opacity:0}}
@keyframes glow{0%,30%{opacity:0}36%{opacity:.85}46%,100%{opacity:0}}`;

class Card {
  constructor(w, h, t, alt) { this.w = w; this.h = h; this.t = t; this.alt = alt; this.parts = []; this.chars = { 400: new Set(), 700: new Set() }; }
  add(s) { this.parts.push(s); }
  frame() { this.add(`<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="22" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>`); }
  tx(x, y, str, { size = 20, fill = this.t.text, weight = 400, anchor = 'start', cls = '', delay = null } = {}) {
    for (const ch of str) this.chars[weight].add(ch);
    return `<text x="${r(x)}" y="${r(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}${delay !== null ? ' ' + dly(delay) : ''}>${esc(str)}</text>`;
  }
  text(...a) { this.add(this.tx(...a)); }
  sq(x, y, s, fill, { rx = 2, cls = '', delay = null, stroke = '' } = {}) {
    return `<rect x="${r(x)}" y="${r(y)}" width="${r(s)}" height="${r(s)}" rx="${rx}" fill="${fill}"${stroke}${cls ? ` class="${cls}"` : ''}${delay !== null ? ' ' + dly(delay) : ''}/>`;
  }
  sampleTag() { if (data.sample) this.text(this.w - 28, this.h - 18, 'Sample data', { size: 13, fill: this.t.text2, anchor: 'end' }); }
  async svg() {
    let faces = '';
    for (const [wt, buf] of [[400, fontReg], [700, fontBold]]) {
      const chars = [...this.chars[wt]].join('');
      if (!chars) continue;
      const sub = await subsetFont(buf, chars + ' ', { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JB;font-weight:${wt};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
    }
    const css = `${faces}text{font-family:JB,'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace}.glow{opacity:0}.p{transform-box:fill-box;transform-origin:center}@media (prefers-reduced-motion:no-preference){.pop,.flip,.drop,.slide,.fade,.glow{animation-duration:${LOOP}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.2,1)}.pop{animation-name:pop}.flip{animation-name:flip}.drop{animation-name:drop}.slide{animation-name:slide}.fade{animation-name:fade}.glow{animation-name:glow;animation-timing-function:linear}${KEYFRAMES}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.alt)}"><title>${esc(this.alt)}</title><style>${css}</style>${this.parts.join('')}</svg>`;
  }
}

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

// ---------------------------------------------------------------- photo -> 40x40 cells
let photoCache;
async function photoCells(N = 40) {
  if (photoCache) return photoCache;
  const file = P(cfg.photo), meta = await sharp(file).metadata(), side = Math.min(meta.width, meta.height);
  const crop = Math.round(side * 0.965), soft = await sharp(file).extract({ left: Math.round((meta.width - crop) / 2), top: Math.round(side * 0.01), width: crop, height: crop })
    .greyscale().blur(crop / N / 2.4).toBuffer();                      // blur first (sharp resizes before it blurs otherwise)
  const { data: buf, info } = await sharp(soft).clahe({ width: 14, height: 14, maxSlope: 4 }).resize(N, N, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true });
  const lum = Array.from({ length: N * N }, (_, i) => buf[i * info.channels] / 255), bg = new Array(N * N).fill(false), q = [];
  const seed = i => { if (!bg[i] && lum[i] > 0.93) { bg[i] = true; q.push(i); } };
  for (let k = 0; k < N; k++) { seed(k); seed((N - 1) * N + k); seed(k * N); seed(k * N + N - 1); }
  while (q.length) { const i = q.pop(), x = i % N, y = (i / N) | 0; if (x > 0) seed(i - 1); if (x < N - 1) seed(i + 1); if (y > 0) seed(i - N); if (y < N - 1) seed(i + N); }
  const sub = lum.filter((_, i) => !bg[i]).sort((a, b) => a - b), lo = sub[Math.floor(sub.length * 0.02)], hi = sub[Math.floor(sub.length * 0.98)];
  return (photoCache = lum.map((v, i) => ({ bg: bg[i], d: Math.pow(1 - Math.min(1, Math.max(0, (v - lo) / (hi - lo))), 0.9) })));
}

// ---------------------------------------------------------------- cards
async function header(t) {
  const c = new Card(1280, 420, t, `${cfg.shortName}: ${cfg.role}, ${cfg.location}. Photo and name drawn as grids of squares.`);
  c.frame();
  const N = 40, pitch = 9, sq = 7.4, x0 = 36, y0 = 30, cells = await photoCells(N);
  const shades = [...Array(7)].map((_, k) => ramp(t.sq.slice(1), k / 6));
  let empt = '', face = '';
  cells.forEach((cell, i) => {
    const x = i % N, y = (i / N) | 0, X = x0 + x * pitch, Y = y0 + y * pitch;
    empt += c.sq(X, Y, sq, t.sq[0], { rx: 1.8 });
    if (cell.bg) return;
    const v = t.mode === 'light' ? cell.d : 1 - cell.d;
    face += c.sq(X, Y, sq, shades[Math.round(v * 6)], { rx: 1.8, cls: 'p pop', delay: 0.15 + Math.hypot(x - 19.5, y - 19.5) * 0.045 });
  });
  c.add(empt + face);
  // name grid
  const word = cfg.shortName.toUpperCase().slice(0, 8), nameCols = word.length * 6 - 1;
  const COLS = 48, ROWS = 11, gp = 16.5, gs = 13.6, gx = 440, gy = 56, startC = Math.floor((COLS - nameCols) / 2), startR = 2;
  const lit = new Map();
  [...word].forEach((ch, ci) => (GLYPHS[ch] ?? GLYPHS[' ']).forEach((row, ry) => { for (let bx = 0; bx < 5; bx++) if (row & (1 << (4 - bx))) lit.set((startR + ry) * COLS + startC + ci * 6 + bx, ci * 6 + bx); }));
  const rnd = rng(11); let base = '', rand = '', name = '', sweep = '';
  for (let ry = 0; ry < ROWS; ry++) for (let cx = 0; cx < COLS; cx++) {
    const X = gx + cx * gp, Y = gy + ry * gp, key = ry * COLS + cx;
    base += c.sq(X, Y, gs, t.sq[0], { rx: 2.4 });
    if (lit.has(key)) {
      name += c.sq(X, Y, gs, t.sq[4], { rx: 2.4, cls: 'p pop', delay: 1.3 + lit.get(key) * 0.045 });
      sweep += c.sq(X, Y, gs, '#ffffff', { rx: 2.4, cls: 'glow', delay: lit.get(key) * 0.05 });
    } else if (rnd() > 0.52) rand += c.sq(X, Y, gs, t.sq[1 + Math.floor(rnd() * 3)], { rx: 2.4, cls: 'p pop', delay: (ry + cx) * 0.03 });
  }
  c.add(base + rand + name + sweep);
  const mx = gx + (COLS * gp - 3) / 2, by = gy + ROWS * gp + 36;
  c.text(mx, by, cfg.role, { size: 26, weight: 700, anchor: 'middle', cls: 'fade', delay: 2.3 });
  c.text(mx, by + 40, cfg.location, { size: 20, fill: t.text2, anchor: 'middle', cls: 'fade', delay: 2.5 });
  return c;
}

async function about(t) {
  const items = cfg.about, n = items.length, rowH = 86, h = 132 + (n - 1) * rowH + 46;
  const c = new Card(1280, h, t, 'About me as a git log: ' + items.map(i => `${i.message} (${i.date})`).join('; '));
  c.frame();
  [3, 2, 1].forEach((k, i) => c.add(c.sq(36 + i * 22, 26, 14, t.sq[k], { rx: 3 })));
  c.text(118, 40, 'git log --graph --oneline --decorate', { size: 22, fill: t.text2 });
  c.add(`<rect x="2" y="64" width="${c.w - 4}" height="2" fill="${t.border}"/>`);
  items.forEach((it, i) => {
    const y = 132 + i * rowH, d0 = 0.5 + i * 0.7, hash = crypto.createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    let x = 110, line = c.tx(x, y, hash, { size: 24, weight: 700, fill: t.sq[3] }); x += 7 * 14.4 + 20;
    if (i === 0) { line += c.tx(x, y, '(HEAD -> main)', { size: 24, weight: 700, fill: t.sq[3] }); x += 14 * 14.4 + 20; }
    const maxChars = Math.floor((1240 - 170 - x) / 14.4);
    line += c.tx(x, y, trim(it.message, maxChars), { size: 24 }) + c.tx(1240, y, it.date, { size: 20, fill: t.text2, anchor: 'end' });
    c.add(`<g class="p slide" ${dly(d0)}>${line}</g>`);
    c.add(c.sq(36, y - 22, 24, i === 0 ? t.sq[4] : t.sq[3], { rx: 4, cls: 'p pop', delay: d0 }));
    if (i < n - 1) for (let k = 0; k < Math.floor((rowH - 24 - 12) / 14); k++) c.add(c.sq(44, y - 22 + 24 + 8 + k * 14, 8, t.sq[2], { rx: 2, cls: 'p pop', delay: d0 + 0.2 + k * 0.08 }));
  });
  return c;
}

async function stack(t) {
  const items = cfg.stack.slice(0, 16), tw = (1200 - 7 * 14) / 8, th = 148, gap = 14, rows = Math.ceil(items.length / 8), h = 96 + rows * (th + gap) - gap + 40;
  const c = new Card(1280, h, t, 'Tech stack: ' + items.map(i => i.name).join(', '));
  c.frame();
  c.text(40, 62, 'Stack', { size: 30, weight: 700 });
  c.text(1240, 62, `${items.length} tools`, { size: 18, fill: t.text2, anchor: 'end' });
  items.forEach((it, i) => {
    const x = 40 + (i % 8) * (tw + gap), y = 96 + Math.floor(i / 8) * (th + gap);
    c.add(`<g class="p flip" ${dly(0.2 + i * 0.1)}><rect x="${r(x)}" y="${y}" width="${r(tw)}" height="${th}" rx="14" fill="${t.sq[0]}" stroke="${t.border}" stroke-width="1.5"/>${icon(it.icon, x + tw / 2 - 28, y + 24, 56, t.sq[3], it.fallback)}${c.tx(x + tw / 2, y + th - 22, it.name, { size: 17, anchor: 'middle' })}</g>`);
  });
  return c;
}

async function stats(t) {
  const c = new Card(630, 420, t, `Stats: ${data.commits} commits, ${data.prs} pull requests, ${data.issues} issues, ${data.stars} stars, ${data.repos} repositories.`);
  c.frame();
  c.text(32, 56, 'Stats', { size: 30, weight: 700 });
  const vals = [['commits', data.commits], ['PRs', data.prs], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const maxv = Math.max(10, ...vals.map(v => v[1])), TW = 56, G = 30, x0 = (630 - (5 * TW + 4 * G)) / 2, floor = 350;
  vals.forEach(([label, v], i) => {
    const n = v <= 0 ? 0 : Math.min(12, Math.max(1, Math.ceil(12 * Math.log10(v + 1) / Math.log10(maxv + 1)))), x = x0 + i * (TW + G), d0 = 0.3 + i * 0.25;
    for (let j = 0; j < n; j++) c.add(c.sq(x, floor - (j + 1) * 20 + 3, TW, ramp([t.sq[2], t.sq[3], t.sq[4]], n > 1 ? j / (n - 1) : 0.5), { rx: 3, cls: 'p drop', delay: d0 + j * 0.07 }).replace(`height="${TW}"`, 'height="17"'));
    c.text(x + TW / 2, floor - n * 20 - 8, short(v), { size: 24, weight: 700, fill: t.sq[3], anchor: 'middle', cls: 'fade', delay: d0 + n * 0.07 + 0.15 });
    c.text(x + TW / 2, floor + 32, label, { size: 16, fill: t.text2, anchor: 'middle' });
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
  const fills = [t.sq[4], t.sq[3], t.sq[2], t.sq[1], null];
  const c = new Card(630, 420, t, 'Languages: ' + ent.map((e, i) => `${e.name} ${cnt[i]}%`).join(', '));
  c.frame();
  c.text(32, 56, 'Languages', { size: 30, weight: 700 });
  const order = []; ent.forEach((e, i) => { for (let k = 0; k < cnt[i]; k++) order.push(i); });
  for (let i = 0; i < 100; i++) {
    const x = 36 + (i % 10) * 26, y = 96 + Math.floor(i / 10) * 26, k = order[i];
    c.add(c.sq(x, y, 22, t.sq[0], { rx: 4 }));
    if (k !== undefined) c.add(c.sq(x, y, 22, fills[k] ?? t.card, { rx: 4, cls: 'p pop', delay: 0.2 + i * 0.022, stroke: fills[k] ? '' : ` stroke="${t.text2}" stroke-width="1.5"` }));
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
  let cells = '', lastMonth = -1;
  days.forEach((d, i) => {
    const { col, row } = pos(i), x = gx + col * pitch, y = gy + row * pitch, m = dt(d.date).getUTCMonth();
    cells += c.sq(x, y, s, t.sq[0], { rx: 2.4 });
    if (d.count > 0) cells += c.sq(x, y, s, t.sq[lvl(d.count)], { rx: 2.4, cls: 'p pop', delay: 0.1 + col * 0.035 + row * 0.01 });
    if (row === 0 && m !== lastMonth && col < 51) { lastMonth = m; cells += c.tx(x, gy - 10, MON[m], { size: 12, fill: t.text2 }); }
  });
  c.add(cells);
  const n = st.best.len, step = n ? Math.min(0.12, 2.4 / n) : 0;
  for (let i = st.best.s; i <= st.best.e; i++) { const { col, row } = pos(i); c.add(c.sq(gx + col * pitch, gy + row * pitch, s, t.sq[4], { rx: 2.4, cls: 'p pop', delay: 1.9 + (i - st.best.s) * step, stroke: ` stroke="${t.text}" stroke-width="1.4"` })); }
  const ly = gy + 7 * pitch + 30;
  c.text(gx, ly + 11, 'Less', { size: 13, fill: t.text2 });
  t.sq.forEach((col, k) => c.add(c.sq(gx + 44 + k * 18, ly, 12.4, col, { rx: 2.4 })));
  c.text(gx + 44 + 5 * 18 + 6, ly + 11, 'More', { size: 13, fill: t.text2 });
  const blocks = [[data.calendar.total.toLocaleString('en-US'), 'total contributions', `${fmtD(days[0].date)} - ${fmtD(days.at(-1).date)}`],
    [`${st.cur.len} days`, 'current streak', st.cur.len ? fmtRange(days[st.cur.s].date, days[st.cur.e].date) : 'no active streak'],
    [`${st.best.len} days`, 'longest streak', st.best.len ? fmtRange(days[st.best.s].date, days[st.best.e].date) : 'no streak yet']];
  blocks.forEach(([big, label, date], i) => {
    const y = 64 + i * 90, d0 = 0.6 + i * 0.4;
    c.add(`<g class="fade" ${dly(d0)}>${c.tx(930, y + 34, big, { size: 38, weight: 700, fill: t.sq[3] })}${c.tx(930, y + 58, label, { size: 17 })}${c.tx(930, y + 80, date, { size: 14, fill: t.text2 })}</g>`);
  });
  c.sampleTag();
  return c;
}

async function projectsTitle(t) {
  const c = new Card(1280, 120, t, 'Projects');
  c.frame();
  c.text(40, 74, 'Projects', { size: 40, weight: 700 });
  for (let i = 0; i < 24; i++) c.add(c.sq(820 + i * 17, 46 + (i % 3) * 0, 13.6, t.sq[1 + (i % 4)], { rx: 2.4, cls: 'p pop', delay: 0.2 + i * 0.06 }));
  c.text(1240, 98, 'selected repositories', { size: 16, fill: t.text2, anchor: 'end' });
  return c;
}

const langs = [...new Set(cfg.projects.map(p => p.language))];
function project(idx) {
  return async t => {
    const p = cfg.projects[idx], c = new Card(630, 230, t, `${p.name}: ${p.description} Language: ${p.language}. Tags: ${p.tags.join(', ')}.`);
    c.frame();
    const size = Math.min(28, Math.floor(560 / (p.name.length * 0.6)));
    c.add(`<g class="fade" ${dly(0.3 + idx * 0.2)}>${c.tx(32, 62, p.name, { size, weight: 700 })}${wrap(p.description, 46, 2).map((l, i) => c.tx(32, 108 + i * 30, l, { size: 20, fill: t.text2 })).join('')}</g>`);
    const dot = [t.sq[3], t.sq[2], t.sq[4], t.sq[1]][langs.indexOf(p.language) % 4];
    c.add(c.sq(32, 160, 16, dot, { rx: 3, cls: 'p pop', delay: 0.6 + idx * 0.2 }));
    c.text(58, 174, p.language, { size: 18 });
    let x = 58 + p.language.length * 10.8 + 28;
    p.tags.forEach((tag, k) => { const w = tag.length * 9 + 22; c.add(`<g class="p pop" ${dly(0.8 + idx * 0.2 + k * 0.12)}><rect x="${r(x)}" y="152" width="${r(w)}" height="32" rx="7" fill="${t.sq[0]}" stroke="${t.border}"/>${c.tx(x + w / 2, 173, tag, { size: 15, fill: t.text2, anchor: 'middle' })}</g>`); x += w + 10; });
    for (let k = 0; k < 3; k++) c.add(c.sq(32 + k * 20, 200, 12, t.sq[2 + (k % 2)], { rx: 2.4, cls: 'p pop', delay: 1.2 + idx * 0.2 + k * 0.1 }));
    return c;
  };
}

function link(idx) {
  return async t => {
    const l = cfg.links[idx], c = new Card(300, 100, t, `${l.name}: ${l.handle}`);
    c.frame();
    c.add(`<g class="p pop" ${dly(0.2 + idx * 0.2)}>${c.sq(22, 22, 56, t.sq[0], { rx: 10, stroke: ` stroke="${t.border}" stroke-width="1.5"` })}${icon(l.icon, 34, 34, 32, t.sq[3], l.fallback)}</g>`);
    c.add(`<g class="fade" ${dly(0.4 + idx * 0.2)}>${c.tx(94, 52, l.name, { size: 24, weight: 700 })}${c.tx(94, 76, trim(l.handle, 22), { size: 14, fill: t.text2 })}</g>`);
    for (let k = 0; k < 3; k++) c.add(c.sq(256 + k * 11, 18, 8, t.sq[2 + (k % 2)], { rx: 2, cls: 'p pop', delay: 0.8 + idx * 0.2 + k * 0.1 }));
    return c;
  };
}

async function footer(t) {
  const c = new Card(1280, 190, t, 'git push origin main: Everything up-to-date');
  c.frame();
  c.text(40, 66, '$ git push origin main', { size: 28, weight: 700, cls: 'fade', delay: 0.1 });
  for (let i = 0; i < 52; i++) { c.add(c.sq(40 + i * 22, 100, 16, t.sq[0], { rx: 3 })); c.add(c.sq(40 + i * 22, 100, 16, ramp([t.sq[2], t.sq[3], t.sq[4]], i / 51), { rx: 3, cls: 'p pop', delay: 0.8 + i * 0.045 })); }
  c.text(40, 160, 'Everything up-to-date', { size: 24, weight: 700, fill: t.sq[3], cls: 'fade', delay: 3.4 });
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
  ...cfg.projects.map((p, i) => ({ id: `project-${i + 1}`, build: project(i), width: '49%', href: p.url })),
  ...cfg.links.map((l, i) => ({ id: `link-${i + 1}`, build: link(i), width: '23%', href: l.url })),
  { id: 'footer', build: footer, width: '100%' }
];
const rows = [['header'], ['about'], ['stack'], ['stats', 'languages'], ['streak'], ['projects-title'], ['project-1', 'project-2'], ['project-3', 'project-4'], ['link-1', 'link-2', 'link-3', 'link-4'], ['footer']];

await fs.mkdir(P('profile/cards'), { recursive: true });
for (const f of await fs.readdir(P('profile/cards'))) if (f.endsWith('.svg')) await fs.unlink(P('profile/cards', f));
const manifest = [];
for (const card of reg) {
  let alt = '';
  for (const mode of ['light', 'dark']) {
    const c = await card.build({ ...cfg.theme[mode], mode });
    alt = c.alt;
    await fs.writeFile(P('profile/cards', `${card.id}-${mode}.svg`), await c.svg());
  }
  manifest.push({ id: card.id, alt, width: card.width, href: card.href });
}
await fs.writeFile(P('profile/cards/manifest.json'), JSON.stringify({ rows, cards: manifest }, null, 1));

const byId = Object.fromEntries(manifest.map(m => [m.id, m]));
const pic = m => { const p = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${m.id}-dark.svg"><img src="profile/cards/${m.id}-light.svg" alt="${esc(m.alt)}" width="${m.width}"></picture>`; return m.href ? `<a href="${esc(m.href)}">${p}</a>` : p; };
const md = rows.map(row => `<p align="center">\n${row.map(id => pic(byId[id])).join('\n')}\n</p>`).join('\n\n') + '\n';
await fs.writeFile(P('README.md'), md);
console.log(`Rendered ${reg.length} cards x 2 themes -> profile/cards/, wrote README.md${data.sample ? ' (sample data)' : ''}.`);
