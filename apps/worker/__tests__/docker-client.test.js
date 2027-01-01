import { describe, expect, it } from 'vitest';
import { createDockerClient, createRuntimeDockerClient, isolatedRuntimeConfig, isLoopbackOrLinkLocalHost, healthProbeHost } from '../docker-client.js';

describe('workload health retry routing', () => {
  const inspect = IPAddress => ({ Name: '/deployment', NetworkSettings: { Networks: {
    workloads: { IPAddress }, unrelated: { IPAddress: '10.1.2.3' },
  } } });
  it('uses fresh workload addresses only after a timeout in trusted-local mode', () => {
    expect(healthProbeHost(inspect('172.24.0.9'), 'workloads', false)).toBe('deployment');
    expect(healthProbeHost(inspect('172.24.0.9'), 'workloads', true)).toBe('172.24.0.9');
    expect(healthProbeHost(inspect('172.24.0.9'), 'workloads', true, false)).toBe('deployment');
    expect(healthProbeHost(inspect('172.24.0.9'), 'absent', true)).toBe('deployment');
  });
  it.each(['169.254.169.254', '127.0.0.1', '8.8.8.8', '10.0.0.1@other', '172.32.0.1'])('rejects an unexpected address %s', value => {
    expect(healthProbeHost(inspect(value), 'workloads', true)).toBe('deployment');
  });
});

describe('createDockerClient', () => {
  it('defaults to the local unix socket path', () => {
    const client = createDockerClient({});
    expect(client.modem.socketPath).toBe('/var/run/docker.sock');
  });

  it('supports custom unix:// URIs', () => {
    const client = createDockerClient({ DOCKER_HOST: 'unix:///run/user/1000/docker.sock' });
    expect(client.modem.socketPath).toBe('/run/user/1000/docker.sock');
  });

  it('rejects insecure plaintext tcp:// and http:// remote Docker hosts', () => {
    expect(() => createDockerClient({ DOCKER_HOST: 'tcp://builder.internal:2375' })).toThrow(/Insecure remote DOCKER_HOST/);
    expect(() => createDockerClient({ DOCKER_HOST: 'http://builder.internal:2375' })).toThrow(/Insecure remote DOCKER_HOST/);
  });

  it('requires DOCKER_CERT_PATH when TLS is requested', () => {
    expect(() => createDockerClient({ DOCKER_HOST: 'https://builder.internal:2376' })).toThrow(/DOCKER_CERT_PATH/);
    expect(() => createDockerClient({ DOCKER_HOST: 'tcp://builder.internal:2376', DOCKER_TLS_VERIFY: '1' })).toThrow(/DOCKER_CERT_PATH/);
  });

  it('rejects unsupported DOCKER_HOST protocols', () => {
    expect(() => createDockerClient({ DOCKER_HOST: 'ftp://builder.internal:21' })).toThrow(/Unsupported DOCKER_HOST/);
  });

  it('requires an explicitly configured isolated runtime and forbids inherited socket access', () => {
    expect(() => createRuntimeDockerClient({ CLOUDSCALE_EXECUTION_MODE: 'isolated' })).toThrow(/explicit isolated runtime/);
    expect(() => createRuntimeDockerClient({ CLOUDSCALE_EXECUTION_MODE: 'isolated', DOCKER_HOST: 'unix:///var/run/docker.sock' })).toThrow(/must not inherit/);
    expect(() => isolatedRuntimeConfig({ CLOUDSCALE_RUNTIME_DOCKER_HOST: 'http://runtime.internal' })).toThrow(/HTTPS/);
    expect(() => isolatedRuntimeConfig({ CLOUDSCALE_RUNTIME_DOCKER_HOST: 'https://runtime.internal' })).toThrow(/mutual TLS/);
    expect(isolatedRuntimeConfig({ CLOUDSCALE_RUNTIME_DOCKER_HOST: 'https://runtime.internal:2376', CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH: '/runtime-tls' })).toEqual({
      DOCKER_HOST: 'https://runtime.internal:2376/', DOCKER_TLS_VERIFY: '1', DOCKER_CERT_PATH: '/runtime-tls',
    });
  });

  it.each([
    'https://localhost:2376',
    'https://sub.localhost:2376',
    'https://host.docker.internal:2376',
    'https://0.0.0.0:2376',
    'https://0.1.2.3:2376',
    'https://127.0.0.1:2376',
    'https://169.254.169.254:2376',
    'https://[::]:2376',
    'https://[::1]:2376',
    'https://[::ffff:127.0.0.1]:2376',
    'https://[::ffff:169.254.169.254]:2376',
    'https://[fe80::1]:2376',
    'https://u:p@runtime.internal:2376',
    'https://runtime.internal:2376/path',
  ])('rejects unsafe isolated runtime endpoint %s', endpoint => {
    expect(() => isolatedRuntimeConfig({
      CLOUDSCALE_RUNTIME_DOCKER_HOST: endpoint,
      CLOUDSCALE_RUNTIME_DOCKER_CERT_PATH: '/runtime-tls',
    })).toThrow(/dedicated non-local HTTPS/);
  });

  it('validates IPv4-mapped IPv6 octets strictly', () => {
    expect(isLoopbackOrLinkLocalHost('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackOrLinkLocalHost('::ffff:999.0.0.1')).toBe(true);
    expect(isLoopbackOrLinkLocalHost('::ffff:127..1')).toBe(true);
    expect(isLoopbackOrLinkLocalHost('runtime.internal')).toBe(false);
  });
});
