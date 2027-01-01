import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import gitRepository from '../git-repository.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

afterEach(() => vi.unstubAllEnvs());

it('rejects file:// repositories unless fixture opt-in is enabled', { timeout: 20000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'cloudscale-git-deny-'));
  try {
    git(root, 'init', '-b', 'main', 'origin');
    const origin = join(root, 'origin');
    git(origin, 'config', 'user.email', 'fixture@example.test');
    git(origin, 'config', 'user.name', 'CloudScale Fixture');
    writeFileSync(join(origin, 'revision.txt'), 'first');
    git(origin, 'add', 'revision.txt');
    git(origin, 'commit', '-m', 'first');
    const commit = git(origin, 'rev-parse', 'HEAD');
    vi.stubEnv('CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE', '');
    await expect(
      gitRepository.cloneRepository({ url: pathToFileURL(origin).href, directory: join(root, 'checkout'), branch: 'main', commit, token: 'fixture' })
    ).rejects.toThrow(/Git could not retrieve/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('checks out the pinned SHA after the fixture branch moves', { timeout: 20000 }, async () => {
  vi.stubEnv('CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE', '1');
  const root = mkdtempSync(join(tmpdir(), 'cloudscale-git-'));
  try {
    git(root, 'init', '-b', 'main', 'origin');
    const origin = join(root, 'origin');
    git(origin, 'config', 'user.email', 'fixture@example.test');
    git(origin, 'config', 'user.name', 'CloudScale Fixture');
    writeFileSync(join(origin, 'revision.txt'), 'first');
    git(origin, 'add', 'revision.txt');
    git(origin, 'commit', '-m', 'first');
    const commit = git(origin, 'rev-parse', 'HEAD');
    writeFileSync(join(origin, 'revision.txt'), 'second');
    git(origin, 'commit', '-am', 'second');
    const directory = join(root, 'checkout');
    await gitRepository.cloneRepository({ url: pathToFileURL(origin).href, directory, branch: 'main', commit, token: 'fixture' });
    expect(git(directory, 'rev-parse', 'HEAD')).toBe(commit);
    expect(readFileSync(join(directory, 'revision.txt'), 'utf8')).toBe('first');
    expect(git(directory, 'config', '--local', '--list')).not.toContain('fixture');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
