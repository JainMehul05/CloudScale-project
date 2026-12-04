import { Readable } from 'node:stream';
import Docker from 'dockerode';
import { expect, it, vi } from 'vitest';
import build from '../docker-build.js';

const modem = new Docker({ socketPath: '/unused' }).modem;
it('rejects a build error delivered in a normally completed Docker progress stream', async () => {
  const output = Readable.from(['{"stream":"Step 1"}\n{"errorDetail":{"message":"fixture build failed"}}\n']);
  await expect(build.followBuild(modem, output, vi.fn())).rejects.toThrow('fixture build failed');
});
it('accepts a successful build and reports progress', async () => {
  const progress = vi.fn();
  await build.followBuild(modem, Readable.from(['{"stream":"built"}\n']), progress);
  expect(progress).toHaveBeenCalledWith({ stream: 'built' });
});
