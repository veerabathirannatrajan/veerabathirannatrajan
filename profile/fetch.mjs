// Reads your data from the GitHub GraphQL API (needs GITHUB_TOKEN) and saves profile/data/github.json
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'profile/config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set: skipping the fetch. (Run "npm run fetch:public" to read your public profile instead.)');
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

const u = (await gql(`query($login:String!){ user(login:$login){
  followers{ totalCount }
  contributionsCollection{ totalCommitContributions totalPullRequestContributions totalIssueContributions
    contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } } }
}}`, { login })).user;

let repos = [], after = null;
for (;;) {
  const r = (await gql(`query($login:String!,$after:String){ user(login:$login){
    repositories(ownerAffiliations:OWNER,isFork:false,first:100,after:$after,orderBy:{field:PUSHED_AT,direction:DESC}){ pageInfo{ hasNextPage endCursor }
      nodes{ name url description stargazerCount pushedAt primaryLanguage{ name } repositoryTopics(first:6){ nodes{ topic{ name } } }
        languages(first:10,orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name } } } } } } }`, { login, after })).user.repositories;
  repos.push(...r.nodes);
  if (!r.pageInfo.hasNextPage) break;
  after = r.pageInfo.endCursor;
}
const langs = {};
for (const r of repos) for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
const cc = u.contributionsCollection, cal = cc.contributionCalendar;
const out = {
  login, source: 'GitHub GraphQL API', fetchedAt: new Date().toISOString(), followers: u.followers.totalCount, repos: repos.length,
  stars: repos.reduce((a, r) => a + r.stargazerCount, 0),
  commits: cc.totalCommitContributions, prs: cc.totalPullRequestContributions, issues: cc.totalIssueContributions, languageBasis: 'bytes',
  languages: Object.entries(langs).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
  repoList: repos.map(r => ({ name: r.name, url: r.url, description: r.description, language: r.primaryLanguage?.name ?? null, stars: r.stargazerCount, topics: r.repositoryTopics.nodes.map(n => n.topic.name), pushedAt: r.pushedAt })),
  calendar: { total: cal.totalContributions, days: cal.weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, count: d.contributionCount }))) }
};
await fs.mkdir(path.join(ROOT, 'profile/data'), { recursive: true });
await fs.writeFile(path.join(ROOT, 'profile/data/github.json'), JSON.stringify(out));
console.log(`Saved ${login}: ${out.calendar.total} contributions, ${out.commits} commits, ${out.prs} PRs, ${out.issues} issues, ${out.stars} stars, ${out.repos} repos, ${out.followers} followers.`);
