const { execFile } = require('node:child_process');
const { mkdir } = require('node:fs/promises');
const { promisify } = require('node:util');

const execGit = promisify(execFile);
const shaPattern = /^[a-f0-9]{40}$/;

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
    await git(['clone', '--branch', branch, '--single-branch', '--', url, directory]);
    return;
  }

  if (!shaPattern.test(commit)) throw new Error('Invalid commit SHA.');
  await mkdir(directory, { recursive: true });
  await git(['init', '--quiet'], directory);
  const authorization = Buffer.from(`x-access-token:${token}`).toString('base64');
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${authorization}`,
    GIT_CONFIG_KEY_1: 'http.followRedirects',
    GIT_CONFIG_VALUE_1: 'false',
    GIT_CONFIG_KEY_2: 'credential.helper',
    GIT_CONFIG_VALUE_2: '',
  };
  await git(['fetch', '--no-tags', '--depth=1', '--', url, commit], directory, env);
  await git(['checkout', '--detach', commit], directory);
  if (await git(['rev-parse', 'HEAD'], directory) !== commit) {
    throw new Error('Git checkout did not match the requested commit.');
  }
}

module.exports = { cloneRepository };
