// Local preview: light and dark side by side at GitHub's README width (830px).
//   node profile/preview.mjs --serve    -> http://localhost:4173/
//   node profile/preview.mjs --inline   -> profile/preview.inline.html (cards embedded, one file)
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { rows, cards, modes } = JSON.parse(await fs.readFile(path.join(ROOT, 'profile/cards/manifest.json'), 'utf8'));
const byId = Object.fromEntries(cards.map(c => [c.id, c]));
const inline = process.argv.includes('--inline');

async function src(id, mode) {
  const file = path.join(ROOT, 'profile/cards', `${id}-${mode}.svg`);
  return inline ? 'data:image/svg+xml;base64,' + (await fs.readFile(file)).toString('base64') : `cards/${id}-${mode}.svg`;
}
async function panel(mode) {
  let html = '';
  for (const row of rows) {
    html += '<p>';
    for (const id of row) { const c = byId[id], img = `<img src="${await src(id, mode)}" alt="${c.alt.replace(/"/g, '&quot;')}" width="${c.width}">`; html += c.href ? `<a href="${c.href}">${img}</a>` : img; }
    html += '</p>';
  }
  return `<section class="${mode}"><h2>${mode === 'light' ? 'Light mode' : 'Dark mode'}</h2><div class="readme">${html}</div></section>`;
}
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile cards preview</title>
<style>body{margin:0;font:14px system-ui,sans-serif;background:#8b949e22;display:flex;flex-wrap:wrap;gap:24px;justify-content:center;padding:24px}
section{width:896px;max-width:100%;box-sizing:border-box;border-radius:10px;padding:16px 33px 30px;border:1px solid #8b949e55}
section.light{background:#fff;color:#1f2328}section.dark{background:#0d1117;color:#e6edf3}
h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.6;margin:0 0 12px}
.readme p{margin:0 0 16px;text-align:center;line-height:0}.readme img{max-width:100%;height:auto;vertical-align:top}.readme p img+img,.readme p a+a,.readme p picture+picture{margin-left:.5%}</style></head>
<body>${(await Promise.all(modes.map(panel))).join('')}</body></html>`;
const out = path.join(ROOT, 'profile', inline ? 'preview.inline.html' : 'preview.html');
await fs.writeFile(out, page);
console.log('Wrote', path.relative(ROOT, out));

if (process.argv.includes('--serve')) {
  const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
  http.createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]), file = path.join(ROOT, 'profile', url === '/' ? 'preview.html' : url);
    if (!file.startsWith(path.join(ROOT, 'profile'))) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'text/plain' }).end(await fs.readFile(file)); } catch { res.writeHead(404).end('not found'); }
  }).listen(4173, () => console.log('Preview running at http://localhost:4173/'));
}
