// Reads public data from the GitHub GraphQL API and saves it to profile/data/github.json
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'profile/config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set: skipping the fetch. render.mjs will use sample data and label it.');
  process.exit(0);
}
const login = process.env.PROFILE_USER || cfg.username;

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables })
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data;
}

const base = await gql(`query($login:String!){ user(login:$login){
  createdAt
  followers{ totalCount }
  pullRequests{ totalCount }
  issues{ totalCount }
  contributionsCollection{ contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } } }
}}`, { login });
const u = base.user;

// all owned, non-fork repositories (paged)
let repos = [], after = null, repoCount = 0;
for (;;) {
  const page = await gql(`query($login:String!,$after:String){ user(login:$login){
    repositories(ownerAffiliations:OWNER,isFork:false,first:100,after:$after){ totalCount pageInfo{ hasNextPage endCursor }
      nodes{ stargazerCount languages(first:10,orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name } } } } } } }`, { login, after });
  const r = page.user.repositories;
  repoCount = r.totalCount; repos.push(...r.nodes);
  if (!r.pageInfo.hasNextPage) break;
  after = r.pageInfo.endCursor;
}

// commits since the account was created, one query with a field per year
const first = new Date(u.createdAt).getUTCFullYear(), last = new Date().getUTCFullYear();
let q = 'query($login:String!){ user(login:$login){';
for (let y = first; y <= last; y++) q += `y${y}: contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){ totalCommitContributions }`;
q += '}}';
const years = (await gql(q, { login })).user;
const commits = Object.values(years).reduce((a, v) => a + v.totalCommitContributions, 0);

const langs = {};
for (const r of repos) for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] || 0) + e.size;

const cal = u.contributionsCollection.contributionCalendar;
const out = {
  login, fetchedAt: new Date().toISOString(),
  followers: u.followers.totalCount, repos: repoCount,
  stars: repos.reduce((a, r) => a + r.stargazerCount, 0),
  commits, prs: u.pullRequests.totalCount, issues: u.issues.totalCount,
  languages: Object.entries(langs).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
  calendar: { total: cal.totalContributions, days: cal.weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, count: d.contributionCount }))) }
};
await fs.mkdir(path.join(ROOT, 'profile/data'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'profile/data/github.json'), JSON.stringify(out));
console.log(`Saved ${login}: ${out.commits} commits, ${out.prs} PRs, ${out.issues} issues, ${out.stars} stars, ${out.repos} repos, ${out.calendar.total} contributions in the last year.`);
