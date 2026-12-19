// Checks every card: valid SVG (renders), nothing GitHub would block, reduced-motion handled.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'cards');
const files = (await fs.readdir(dir)).filter(f => f.endsWith('.svg')).sort();
let bad = 0;
for (const f of files) {
  const s = await fs.readFile(path.join(dir, f), 'utf8'), problems = [];
  if (!s.startsWith('<svg') || !s.endsWith('</svg>')) problems.push('not a single <svg> document');
  if (/<script|<foreignObject|<image|<iframe/i.test(s)) problems.push('contains script/foreignObject/image');
  if (/(?:href|src)=["'](?!data:|#)/i.test(s) || /url\((?!data:|#)/i.test(s.replace(/url\(data:[^)]*\)/g, ''))) problems.push('references an outside file');
  if (/\son[a-z]+=/i.test(s)) problems.push('has event handlers');
  if (!s.includes('prefers-reduced-motion:no-preference')) problems.push('animation is not limited to no-preference');
  if (/:hover/.test(s)) problems.push('uses hover');
  try { const m = await sharp(Buffer.from(s)).png().toBuffer({ resolveWithObject: true }); if (!m.info.width) problems.push('renders empty'); } catch (e) { problems.push('invalid SVG: ' + e.message); }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${f} (${(s.length / 1024).toFixed(0)} KB)${problems.length ? ' - ' + problems.join('; ') : ''}`);
  bad += problems.length;
}
console.log(bad ? `\n${bad} problem(s).` : `\nAll ${files.length} SVGs are valid.`);
process.exit(bad ? 1 : 0);
