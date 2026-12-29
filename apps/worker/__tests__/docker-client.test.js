import { describe, expect, it } from 'vitest';
import { createDockerClient } from '../docker-client.js';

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
});
