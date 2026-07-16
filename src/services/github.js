import { Octokit } from 'octokit';

export function createOctokit(token) {
  return new Octokit({ auth: token });
}

export async function getUserRepos(token) {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.repos.listForAuthenticatedUser({
    sort: 'updated',
    per_page: 50,
    visibility: 'public',
  });
  return data.map(repo => ({
    github_id: repo.id,
    owner: repo.owner.login,
    name: repo.name,
    full_name: repo.full_name,
    description: repo.description,
    default_branch: repo.default_branch,
  }));
}

export async function getCommitsBetweenTags(token, owner, repo, fromTag, toTag) {
  const octokit = createOctokit(token);
  let commits = [];

  try {
    if (fromTag && toTag) {
      const { data: comparison } = await octokit.rest.repos.compareCommits({
        owner,
        repo,
        base: fromTag,
        head: toTag,
        per_page: 100,
      });
      commits = comparison.commits || [];
    } else {
      const { data } = await octokit.rest.repos.listCommits({
        owner,
        repo,
        per_page: 50,
      });
      commits = data;
    }
  } catch (e) {
    console.error('Error fetching commits:', e.message);
    // Fallback: just get recent commits
    const { data } = await octokit.rest.repos.listCommits({
      owner,
      repo,
      per_page: 30,
    });
    commits = data;
  }

  return commits.map(c => ({
    sha: c.sha?.slice(0, 7),
    message: c.commit?.message || '',
    author: c.commit?.author?.name || 'Unknown',
    date: c.commit?.author?.date || '',
    url: c.html_url || '',
    files: c.files?.map(f => f.filename) || [],
  }));
}

export async function getTags(token, owner, repo) {
  const octokit = createOctokit(token);
  try {
    const { data } = await octokit.rest.repos.listTags({ owner, repo, per_page: 20 });
    return data;
  } catch {
    return [];
  }
}

export async function getPullRequests(token, owner, repo, since) {
  const octokit = createOctokit(token);
  try {
    const { data } = await octokit.rest.pulls.list({
      owner,
      repo,
      state: 'closed',
      sort: 'updated',
      direction: 'desc',
      per_page: 30,
    });
    return data.filter(pr => pr.merged_at && new Date(pr.merged_at) > new Date(since));
  } catch {
    return [];
  }
}