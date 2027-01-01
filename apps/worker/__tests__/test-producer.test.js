import { describe, expect, it, vi } from 'vitest';
import { fixtureConfiguration, sendTestJob, fixtureRepository } from '../test-producer.js';

const run = 'cs-test-12345678';
const fixture = { CLOUDSCALE_TEST_RUN: run, CLOUDSCALE_QUEUE_PREFIX: run, CLOUDSCALE_PUBLIC_EXECUTION: '0',
  DATABASE_URL: 'postgresql://fixture:fixture@localhost/cloudscale_fixture' };

describe('disposable test producer', () => {
  it('requires a dedicated test database, matching prefix, and disabled public execution', () => {
    expect(fixtureConfiguration(fixture)).toEqual({ run, prefix: run });
    expect(() => fixtureConfiguration({ ...fixture, CLOUDSCALE_QUEUE_PREFIX: 'bull' })).toThrow(/isolated/);
    expect(() => fixtureConfiguration({ ...fixture, CLOUDSCALE_PUBLIC_EXECUTION: '1' })).toThrow(/isolated/);
    expect(() => fixtureConfiguration({ ...fixture, DATABASE_URL: 'postgresql://fixture:fixture@localhost/cloudscale' })).toThrow(/dedicated/);
    expect(() => fixtureConfiguration({ ...fixture, DATABASE_URL: 'https://fixture:fixture@localhost/cloudscale_fixture' })).toThrow(/PostgreSQL/);
    expect(() => fixtureConfiguration({ ...fixture, DATABASE_URL: 'postgresql://fixture:fixture@localhost/cloudscale_fixture?schema=cs_preview' })).toThrow(/dedicated/);
    expect(() => fixtureConfiguration({ ...fixture, DATABASE_URL: 'postgresql://fixture:fixture@localhost/postgres?schema=cs_probe_12345678&schema=cs_preview' })).toThrow(/Duplicate schema/);
    expect(fixtureConfiguration({ ...fixture, DATABASE_URL: 'postgresql://fixture:fixture@localhost/postgres?schema=cs_probe_12345678' })).toEqual({ run, prefix: run });
  });

  it('creates the queued deployment with the project and submits an exact idempotent job', async () => {
    const deployment = { id: 'deployment' };
    const project = { id: 'project', name: 'fixture', githubRepo: fixtureRepository, branch: 'main', port: 3002, deployments: [deployment] };
    const prisma = { user: { create: vi.fn(async () => ({ id: 'user' })) }, project: {
      findMany: vi.fn(async () => [{ port: 3001 }]), create: vi.fn(async () => project),
    } };
    const queue = { waitUntilReady: vi.fn(), add: vi.fn() };
    await expect(sendTestJob(prisma, queue, run)).resolves.toMatchObject({ project, deployment });
    expect(prisma.user.create).toHaveBeenCalledWith({ data: { name: run, email: expect.stringMatching(/@fixture\.invalid$/) } });
    expect(prisma.project.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ port: 3002,
      deployments: { create: { status: 'QUEUED' } } }) }));
    expect(queue.add).toHaveBeenCalledWith('build-job', { deploymentId: 'deployment', projectId: 'project',
      projectName: 'fixture', repoUrl: fixtureRepository, branch: 'main', assignedPort: 3002 }, { jobId: 'deployment' });
  });
});
