const { execFile } = require('node:child_process');
const { mkdir } = require('node:fs/promises');
const { promisify } = require('node:util');

const execGit = promisify(execFile);
const shaPattern = /^[a-f0-9]{40}$/;

function withGitConfig(baseEnv, entries, { enforceHttpsProtocol = false } = {}) {
  const rawCount = Number(baseEnv.GIT_CONFIG_COUNT ?? 0);
  const start = Number.isInteger(rawCount) && rawCount > 0 ? rawCount : 0;
  const next = {
    ...baseEnv,
    ...(enforceHttpsProtocol ? { GIT_ALLOW_PROTOCOL: baseEnv.GIT_ALLOW_PROTOCOL || 'https' } : {}),
    GIT_CONFIG_COUNT: String(start + entries.length),
  };
  entries.forEach(([key, value], offset) => {
    next[`GIT_CONFIG_KEY_${start + offset}`] = key;
    next[`GIT_CONFIG_VALUE_${start + offset}`] = value;
  });
  return next;
}

async function git(args, cwd, env = process.env) {
  try {
    const { stdout } = await execGit('git', args, {
      cwd,
      env: { ...env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 120_000,
      windowsHide: true,
    });
    return stdout.trim();
  } catch {
    throw new Error('Git could not retrieve the requested repository revision.');
  }
}

async function cloneRepository({ url, directory, branch, commit, token }) {
  if (!commit) {
    const cloneEnv = withGitConfig(process.env, [
      ['http.followRedirects', 'false'],
      ['credential.helper', ''],
    ], { enforceHttpsProtocol: true });
    await git(['clone', '--branch', branch, '--single-branch', '--', url, directory], undefined, cloneEnv);
    return;
  }

  if (!shaPattern.test(commit)) throw new Error('Invalid commit SHA.');
  await mkdir(directory, { recursive: true });
  await git(['init', '--quiet'], directory);
  const authorization = Buffer.from(`x-access-token:${token}`).toString('base64');
  const env = withGitConfig(process.env, [
    ['http.https://github.com/.extraHeader', `Authorization: Basic ${authorization}`],
    ['http.followRedirects', 'false'],
    ['credential.helper', ''],
  ]);
  await git(['fetch', '--no-tags', '--depth=1', '--', url, commit], directory, env);
  await git(['checkout', '--detach', commit], directory);
  if (await git(['rev-parse', 'HEAD'], directory) !== commit) {
    throw new Error('Git checkout did not match the requested commit.');
  }
}

module.exports = { cloneRepository };
