const { createSign } = require('node:crypto');

const commitPattern = /^[a-f0-9]{40}$/;
const repositoryPattern = /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i;
const idPattern = /^[1-9]\d{0,15}$/;

class GitHubError extends Error {
  constructor(status, retryable = false) {
    super(`GitHub API request failed (${status}).`);
    this.status = status;
    this.retryable = retryable;
  }
}

function appToken() {
  const id = process.env.GITHUB_APP_ID;
  const key = process.env.GITHUB_APP_PRIVATE_KEY;
  if (!idPattern.test(id || '') || !key) throw new GitHubError(503, true);
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: id, iat: now - 60, exp: now + 480 })}`;
  try {
    const signature = createSign('RSA-SHA256').update(payload).sign(key.replaceAll('\\n', '\n'), 'base64url');
    return `${payload}.${signature}`;
  } catch {
    throw new GitHubError(503, true);
  }
}

async function github(path, token, body) {
  let response;
  try {
    response = await fetch(`https://api.github.com${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'CloudScale',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new GitHubError(503, true);
  }
  if (!response.ok) {
    const retryable = response.status >= 500 || response.status === 429 ||
      (response.status === 403 && (response.headers.has('retry-after') ||
        response.headers.get('x-ratelimit-remaining') === '0'));
    await response.body?.cancel().catch(() => {});
    throw new GitHubError(response.status, retryable);
  }
  return response.json().catch(() => { throw new GitHubError(502, true); });
}

async function installationToken(installationId, repositoryId, permissions) {
  if (!idPattern.test(installationId) || (repositoryId && !idPattern.test(repositoryId))) {
    throw new GitHubError(400);
  }
  const result = await github(`/app/installations/${installationId}/access_tokens`, appToken(), {
    ...(repositoryId && { repository_ids: [Number(repositoryId)] }),
    permissions,
  });
  if (typeof result.token !== 'string' || !result.token) throw new GitHubError(502, true);
  return result.token;
}

function repositoryPath(repository) {
  if (!repositoryPattern.test(repository) || /\/(?:\.|\.\.)$/.test(repository)) throw new GitHubError(400);
  return `/repos/${repository}`;
}

function grantedInstallations(userId) {
  try {
    const grants = JSON.parse(process.env.GITHUB_INSTALLATION_GRANTS || '{}');
    const ids = Object.hasOwn(grants, userId) ? grants[userId] : [];
    return Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && idPattern.test(id)))] : [];
  } catch {
    return [];
  }
}

module.exports = { commitPattern, idPattern, repositoryPattern, GitHubError, github, installationToken, repositoryPath, grantedInstallations };
