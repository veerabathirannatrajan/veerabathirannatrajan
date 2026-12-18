import fs from 'fs';
import path from 'path';

const CONFIG_PATH = path.resolve('profile/config.json');
const DATA_PATH = path.resolve('profile/data/github.json');

const GRAPHQL_QUERY = `
query($login: String!) {
  user(login: $login) {
    login
    name
    avatarUrl
    bio
    location
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
      totalCount
      nodes {
        name
        description
        url
        stargazerCount
        primaryLanguage { name color }
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoriesWithContributedCommits
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
    pinnedItems(first: 6, types: REPOSITORY) {
      nodes {
        ... on Repository {
          name
          description
          url
          stargazerCount
          primaryLanguage { name color }
        }
      }
    }
  }
}
`;

async function fetchGitHubData() {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  const token = process.env.GITHUB_TOKEN;

  if (!token) {
    console.log('No GITHUB_TOKEN provided. Skipping fetch. Using sample data.');
    return null;
  }

  try {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'github-profile-cards'
      },
      body: JSON.stringify({
        query: GRAPHQL_QUERY,
        variables: { login: config.githubUsername }
      })
    });

    if (!response.ok) {
      throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();

    if (result.errors) {
      throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
    }

    const user = result.data.user;
    if (!user) {
      throw new Error('User not found');
    }

    const data = {
      fetchedAt: new Date().toISOString(),
      user: {
        login: user.login,
        name: user.name,
        avatarUrl: user.avatarUrl,
        bio: user.bio,
        location: user.location,
        followers: user.followers.totalCount
      },
      repositories: {
        totalCount: user.repositories.totalCount,
        nodes: user.repositories.nodes
      },
      contributions: {
        totalCommits: user.contributionsCollection.totalCommitContributions,
        totalPRs: user.contributionsCollection.totalPullRequestContributions,
        totalIssues: user.contributionsCollection.totalIssueContributions,
        totalRepos: user.contributionsCollection.totalRepositoriesWithContributedCommits,
        calendar: user.contributionsCollection.contributionCalendar
      },
      pinnedItems: user.pinnedItems.nodes.filter(Boolean)
    };

    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
    console.log('GitHub data fetched and saved successfully');
    return data;
  } catch (error) {
    console.error('Failed to fetch GitHub data:', error.message);
    return null;
  }
}

fetchGitHubData();