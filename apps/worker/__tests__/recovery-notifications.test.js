import { it, expect, vi } from 'vitest';
import { reconcileInterrupted } from '../reconcile-interrupted.js';
import { deliverNotification, mailConfig } from '../deployment-notifications.js';

const now = new Date('2026-12-30T12:00:00Z');
const row = { id: 'fixture', status: 'CLONING', updatedAt: new Date(0) };
function setup(count = 1) {
  const db = {
    deployment: { findMany: vi.fn(async () => [row]), updateMany: vi.fn(async () => ({ count })) },
    deploymentLog: { create: vi.fn() },
    $transaction: fn => fn(db),
  };
  return db;
}

it('records an interrupted pre-build job without replacing historic logs', async () => {
  const db = setup();
  await reconcileInterrupted(db, { getJob: async () => undefined }, now);
  expect(db.deployment.findMany.mock.calls[0][0].where).toMatchObject({
    updatedAt: { lt: new Date('2026-12-29T12:00:00Z') },
    containerId: null, retirementReason: null, status: { in: ['VALIDATING', 'CLONING', 'DETECTING'] },
  });
  expect(db.deployment.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining(row),
    data: { status: 'FAILED', failedAt: now, completedAt: now, githubStatusAttempts: 0, githubStatusRetryAt: now },
  });
  expect(db.deploymentLog.create).toHaveBeenCalledTimes(1);
});
it('does not mark live jobs, concurrent updates or Redis outages as interrupted', async () => {
  const db = setup(0);
  await reconcileInterrupted(db, { getJob: async () => ({}) }, now);
  await expect(reconcileInterrupted(db, { getJob: async () => { throw Error('offline'); } }, now)).rejects.toThrow('offline');
  expect(db.deployment.updateMany).not.toHaveBeenCalled();
  await reconcileInterrupted(db, { getJob: async () => undefined }, now);
  expect(db.deploymentLog.create).not.toHaveBeenCalled();
});

const notice = { id: 'notice', deploymentId: 'fixture', userId: 'owner', attempts: 0, outcome: 'RUNNING' };
const recipient = { email: 'owner@example.test', deploymentNotifications: true, emailVerified: now };
const config = mailConfig({ VERIFICATION_MAIL_ENDPOINT: 'http://mail:8025/send', CLOUDSCALE_MAIL_IDEMPOTENCY: 'true' });
function mailDb(user, count = 1) {
  return { notificationDelivery: { updateMany: vi.fn(async () => ({ count })) }, user: { findUnique: vi.fn(async () => user) } };
}
it.each([{ identityDisabledAt: now }, { deploymentNotifications: false }, { emailVerified: null }])('skips ineligible recipients %j', async flags => {
  const db = mailDb({ ...recipient, ...flags });
  const send = vi.fn();
  await deliverNotification(db, notice, config, send);
  expect(send).not.toHaveBeenCalled();
  expect(db.notificationDelivery.updateMany.mock.calls[1][0].data.state).toBe('SKIPPED');
});
it('does not send an already claimed notice', async () => {
  const send = vi.fn();
  await deliverNotification(mailDb(recipient, 0), notice, config, send);
  expect(send).not.toHaveBeenCalled();
});
it('does not strand a delivery or send a malformed deployment link', async () => {
  vi.stubEnv('CLOUDSCALE_PUBLIC_URL', 'not a URL');
  try {
    const db = mailDb(recipient);
    const send = vi.fn();
    await deliverNotification(db, notice, config, send);
    expect(send).not.toHaveBeenCalled();
    expect(db.notificationDelivery.updateMany.mock.calls[1][0].data.state).toBe('FAILED');
  } finally { vi.unstubAllEnvs(); }
});
it.each([[true, 0, 'PENDING'], [true, 2, 'FAILED'], [false, 0, 'FAILED']])('bounds retry after HTTP 503 for retrySafe=%s attempts=%i', async (retrySafe, attempts, expected) => {
  const db = mailDb(recipient);
  const send = vi.fn(async () => new Response(null, { status: 503 }));
  await deliverNotification(db, { ...notice, attempts }, { ...config, retrySafe }, send);
  const request = send.mock.calls[0][1];
  expect(JSON.parse(request.body).to).toEqual([recipient.email]);
  expect(request.headers['Idempotency-Key']).toBe('cloudscale-deployment-notice');
  expect(db.notificationDelivery.updateMany.mock.calls[1][0].data.state).toBe(expected);
});
