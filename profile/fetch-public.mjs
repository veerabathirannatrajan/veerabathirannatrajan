// No token needed: reads the PUBLIC parts of your profile (calendar, repos, followers, past-year activity)
// and writes the same profile/data/github.json that fetch.mjs makes. Private work is not visible this way.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'profile/config.json'), 'utf8'));
const U = process.env.PROFILE_USER || cfg.username;
const get = async (url, headers = {}) => { const r = await fetch(url, { headers: { 'User-Agent': 'profile-cards', ...headers } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.text(); };
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const num = s => Number(String(s).replace(/,/g, ''));

// contribution calendar (past year)
const cal = await get(`https://github.com/users/${U}/contributions`);
const ids = {};
for (const tag of cal.match(/<td[^>]*>/g) ?? []) { const d = tag.match(/data-date="([\d-]+)"/), i = tag.match(/id="(contribution-day-component[^"]+)"/); if (d && i) ids[i[1]] = d[1]; }
const days = [];
for (const [, i, t] of cal.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) if (ids[i]) { const m = t.trim().match(/^(\d+) contribution/); days.push({ date: ids[i], count: m ? Number(m[1]) : 0 }); }
days.sort((a, b) => a.date.localeCompare(b.date));
if (!days.length) throw new Error('could not read the contribution calendar');

// repositories (source repos only, paged)
const repoList = [];
for (let page = 1; page < 6; page++) {
  const html = await get(`https://github.com/${U}?tab=repositories&type=source&page=${page}`);
  const blocks = html.match(/<li[^>]*itemprop="owns"[\s\S]*?<\/li>/g) ?? [];
  let added = 0;
  for (const b of blocks) {
    const name = b.match(/itemprop="name codeRepository"[^>]*>\s*([^<]*?)\s*<\/a>/)?.[1];
    if (!name || repoList.some(r => r.name === name)) continue;
    const desc = b.match(/itemprop="description"[^>]*>([\s\S]*?)<\/p>/)?.[1];
    const star = b.match(/href="[^"]*\/stargazers"[^>]*>([\s\S]*?)<\/a>/)?.[1];
    repoList.push({ name, url: `https://github.com/${U}/${name}`, description: desc ? text(desc) || null : null,
      language: b.match(/itemprop="programmingLanguage">([^<]*)</)?.[1] ?? null, stars: star ? num(text(star)) || 0 : 0,
      topics: [...b.matchAll(/class="[^"]*topic-tag[^"]*"[^>]*>\s*([^<]*?)\s*</g)].map(m => m[1]), pushedAt: b.match(/datetime="([^"]+)"/)?.[1] ?? null });
    added++;
  }
  if (!added) break;
}

// followers
const prof = await get(`https://github.com/${U}`);
const followers = num(prof.match(/(\d[\d,]*)\s*<\/span>\s*followers/)?.[1] ?? 0);

// past-year commits / pull requests / issues from the monthly activity pages
let commits = 0, prs = 0, issues = 0;
const now = new Date();
for (let k = 0; k < 12; k++) {
  const a = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1)), b = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0));
  const t = text(await get(`https://github.com/${U}?tab=overview&from=${a.toISOString().slice(0, 10)}&to=${b.toISOString().slice(0, 10)}&include_header=no`, { 'X-Requested-With': 'XMLHttpRequest' }));
  commits += num(t.match(/Created ([\d,]+) commits? in/)?.[1] ?? 0);
  prs += num(t.match(/Opened ([\d,]+) (?:other )?pull requests?/)?.[1] ?? 0);
  issues += num(t.match(/Opened ([\d,]+) (?:other )?issues?/)?.[1] ?? 0);
}

const langs = {};
for (const r of repoList) if (r.language) langs[r.language] = (langs[r.language] || 0) + 1;
const out = { login: U, source: 'public pages', fetchedAt: new Date().toISOString(), followers, repos: repoList.length,
  stars: repoList.reduce((a, r) => a + r.stars, 0), commits, prs, issues, languageBasis: 'repos',
  languages: Object.entries(langs).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size), repoList,
  calendar: { total: days.reduce((a, d) => a + d.count, 0), days } };
await fs.mkdir(path.join(ROOT, 'profile/data'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'profile/data/github.json'), JSON.stringify(out));
console.log(`Saved ${U} (public pages): ${out.calendar.total} contributions, ${commits} commits, ${prs} PRs, ${issues} issues, ${out.stars} stars, ${out.repos} repos, ${followers} followers.`);
