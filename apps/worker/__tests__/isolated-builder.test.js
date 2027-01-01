import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import tar from 'tar-stream';
import Docker from 'dockerode';
import { createBuildExecutor, validateExecutionConfig, validateArchive } from '../isolated-builder.js';

const isolatedEnv = {
  CLOUDSCALE_EXECUTION_MODE: 'isolated',
  CLOUDSCALE_BUILDER_HOST: 'https://builder.internal:2376',
  CLOUDSCALE_BUILDER_CERT_PATH: '/fixture/tls',
  CLOUDSCALE_WORKLOAD_NETWORK: 'workloads',
  CLOUDSCALE_RUNTIME_DOCKER_HOST: 'https://runtime.internal:2376',
  CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH: '/fixture/runtime-tls',
};

const modem = new Docker({ socketPath: '/unused' }).modem;
const output = () => Readable.from(['{"stream":"done"}\n']);

describe('worker execution policy', () => {
  it('requires an explicit mode and rejects unrestricted public execution', () => {
    expect(() => validateExecutionConfig({})).toThrow(/explicitly/);
    expect(() => validateExecutionConfig({ CLOUDSCALE_EXECUTION_MODE: 'isolated' })).toThrow(/HTTPS endpoint/);
    expect(validateExecutionConfig({ CLOUDSCALE_EXECUTION_MODE: 'trusted-local' })).toEqual({ mode: 'trusted-local' });
    expect(() => validateExecutionConfig({ CLOUDSCALE_EXECUTION_MODE: 'trusted-local', CLOUDSCALE_PUBLIC_EXECUTION: '1' })).toThrow(/public/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_PUBLIC_EXECUTION: '1' })).toThrow(/gated/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_PUBLIC_EXECUTION: 'true' })).toThrow(/must be 0 or 1/);
  });

  it.each([
    'http://builder.internal:2375',
    'https://localhost:2376',
    'https://127.0.0.2:2376',
    'https://169.254.169.254:2376',
    'https://[::]:2376',
    'https://[::1]:2376',
    'https://[::ffff:127.0.0.1]:2376',
    'https://[::ffff:169.254.169.254]:2376',
    'https://[fe80::1]:2376',
    'https://u:p@builder.internal:2376',
    'https://builder.internal/x',
  ])(
    'rejects unsafe builder endpoint %s', endpoint => {
      expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_BUILDER_HOST: endpoint })).toThrow(/dedicated/);
    }
  );

  it('requires separate TLS credentials and a workload network', () => {
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_BUILDER_CERT_PATH: '' })).toThrow(/mutual TLS/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_WORKLOAD_NETWORK: '' })).toThrow(/workload network/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, DOCKER_HOST: 'tcp://builder.internal:2376' })).toThrow(/must not inherit/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_RUNTIME_DOCKER_HOST: 'https://builder.internal:2376' })).toThrow(/separate/);
    expect(() => validateExecutionConfig({ ...isolatedEnv, CLOUDSCALE_RUNTIME_DOCKER_HOST: '' })).toThrow(/explicit isolated runtime/);
  });

  it('uses runtime daemon only in explicitly trusted mode', async () => {
    const runtime = { modem, buildImage: vi.fn(async () => output()) };
    const builder = createBuildExecutor(runtime, { CLOUDSCALE_EXECUTION_MODE: 'trusted-local' });
    await builder.build(Readable.from([]), { t: 'cloudscale/project:deployment' }, vi.fn());
    expect(runtime.buildImage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ t: 'cloudscale/project:deployment', forcerm: true }));
  });

  it('fails closed when aliases point to the same Docker daemon', async () => {
    const runtime = { info: vi.fn(async () => ({ ID: 'shared' })), buildImage: vi.fn() };
    const remote = { info: vi.fn(async () => ({ ID: 'shared' })), buildImage: vi.fn(), getImage: () => ({ remove: async () => {} }) };
    const create = vi.fn(() => remote);
    const builder = createBuildExecutor(runtime, isolatedEnv, { createDockerClient: create });
    await expect(builder.build(Readable.from([]), { t: 'cloudscale/project:deployment' }, vi.fn())).rejects.toThrow(/daemon identities/);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ DOCKER_TLS_VERIFY: '1', DOCKER_CERT_PATH: '/fixture/tls' }), true);
    expect(runtime.buildImage).not.toHaveBeenCalled();
    expect(remote.buildImage).not.toHaveBeenCalled();
  });

  it('builds on the remote daemon, imports its checked artifact and removes the temporary tag', async () => {
    const config = Buffer.from('{"architecture":"amd64"}');
    const identity = 'sha256:' + createHash('sha256').update(config).digest('hex');
    let transferTag;
    const remoteImage = {
      inspect: vi.fn(async () => ({ Id: identity, Config: {} })),
      get: vi.fn(async () => {
        const pack = tar.pack();
        pack.entry({ name: 'config.json' }, config);
        pack.entry({ name: 'layer.tar' }, 'layer');
        pack.entry({ name: 'manifest.json' }, JSON.stringify([{ Config: 'config.json', Layers: ['layer.tar'], RepoTags: [transferTag] }]));
        pack.finalize();
        return pack;
      }),
      remove: vi.fn(async () => {}),
    };
    const imported = {
      inspect: vi.fn(async () => ({ Id: identity })),
      tag: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    };
    const remote = {
      modem, info: async () => ({ ID: 'builder' }),
      buildImage: vi.fn(async (_, opts) => { transferTag = opts.t; return output(); }),
      getImage: vi.fn(() => remoteImage),
    };
    const runtime = {
      modem, info: async () => ({ ID: 'runtime' }), buildImage: vi.fn(),
      loadImage: vi.fn(async file => { for await (const chunk of file) { expect(chunk.length).toBeGreaterThan(0); } return output(); }),
      getImage: vi.fn(() => imported),
    };
    const builder = createBuildExecutor(runtime, isolatedEnv, { createDockerClient: () => remote });
    await builder.build(Readable.from([]), { t: 'cloudscale/project:deployment' }, vi.fn());
    expect(remote.buildImage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ nocache: true, t: transferTag }));
    expect(runtime.buildImage).not.toHaveBeenCalled();
    expect(runtime.loadImage).toHaveBeenCalledOnce();
    expect(imported.tag).toHaveBeenCalledWith(expect.objectContaining({ repo: 'cloudscale/project', tag: 'deployment' }));
    expect(imported.remove).toHaveBeenCalledOnce();
    expect(remoteImage.remove).toHaveBeenCalledOnce();
    runtime.loadImage.mockImplementationOnce(async file => {
      for await (const _chunk of file) { /* consume archive */ }
      throw new Error('Interrupted runtime load');
    });
    await expect(builder.build(Readable.from([]), { t: 'cloudscale/project:deployment' }, vi.fn())).rejects.toThrow(/Interrupted runtime load/);
    expect(imported.remove).toHaveBeenCalledTimes(2);
    expect(remoteImage.remove).toHaveBeenCalledTimes(2);
  });
});

describe('builder image archive verification', () => {
  const config = Buffer.from('{"architecture":"amd64"}');
  const id = 'sha256:' + createHash('sha256').update(config).digest('hex');
  async function withArchive(tags, callback, extra) {
    const directory = await mkdtemp(join(tmpdir(), 'cloudscale-archive-'));
    const file = join(directory, 'image.tar');
    const pack = tar.pack();
    pack.entry({ name: 'config.json' }, config);
    pack.entry({ name: 'layer.tar' }, 'sample');
    pack.entry({ name: 'manifest.json' }, JSON.stringify([{ Config: 'config.json', Layers: ['layer.tar'], RepoTags: tags }]));
    if (extra) pack.entry(extra.header, extra.body);
    pack.finalize();
    try {
      const chunks = [];
      for await (const chunk of pack) chunks.push(chunk);
      await writeFile(file, Buffer.concat(chunks));
      await callback(file);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  it('accepts exactly the expected image configuration and transfer tag', async () => {
    await withArchive(['cloudscale-builder:fixture'], file => validateArchive(file, 'cloudscale-builder:fixture', id));
  });
  it('rejects additional tags, incorrect identity, and outer archive traversal', async () => {
    await withArchive(['cloudscale-builder:fixture', 'other:latest'], file => expect(validateArchive(file, 'cloudscale-builder:fixture', id)).rejects.toThrow(/identity or tag/));
    await withArchive(['cloudscale-builder:fixture'], file => expect(validateArchive(file, 'cloudscale-builder:fixture', 'sha256:' + '0'.repeat(64))).rejects.toThrow(/identity or tag/));
    await withArchive(['cloudscale-builder:fixture'], file => expect(validateArchive(file, 'cloudscale-builder:fixture', id)).rejects.toThrow(/Unsafe/),
      { header: { name: '../escape' }, body: 'bad' });
    await withArchive(['cloudscale-builder:fixture'], file => expect(validateArchive(file, 'cloudscale-builder:fixture', id)).rejects.toThrow(/Unsafe/),
      { header: { name: './manifest.json' }, body: '[]' });
    await withArchive(['cloudscale-builder:fixture'], file => expect(validateArchive(file, 'cloudscale-builder:fixture', id)).rejects.toThrow(/unexpected OCI/),
      { header: { name: 'index.json' }, body: JSON.stringify({ manifests: [{ annotations: { 'org.opencontainers.image.ref.name': 'other:latest' } }] }) });
  });
});
