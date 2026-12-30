// Delivery is opt-in and created transactionally by the deployment status trigger.
// The provider must honor the stable idempotency key to safely retry ambiguous sends.
function mailConfig(env = process.env) {
  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey) return {
    endpoint: 'https://api.resend.com/emails',
    key: resendKey,
    from: env.RESEND_FROM_EMAIL || env.VERIFICATION_MAIL_FROM,
    retrySafe: true,
  };
  const endpoint = env.VERIFICATION_MAIL_ENDPOINT?.trim();
  if (!endpoint) return null;
  let parsed;
  try { parsed = new URL(endpoint); } catch { return null; }
  const isLocal = ['localhost', '127.0.0.1', '[::1]', 'mail'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) return null;
  return {
    endpoint,
    key: env.VERIFICATION_MAIL_API_KEY,
    from: env.VERIFICATION_MAIL_FROM,
    retrySafe: env.CLOUDSCALE_MAIL_IDEMPOTENCY === 'true',
  };
}

async function deliverNotification(prisma, row, config, fetchMail = fetch) {
  const now = new Date();
  const claim = await prisma.notificationDelivery.updateMany({
    where: { id: row.id, state: 'PENDING', nextAttemptAt: { lte: now } },
    data: { state: 'SENDING', attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 120000) },
  });
  if (!claim.count) return;
  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { email: true, emailVerified: true, deploymentNotifications: true, identityDisabledAt: true },
  });
  const update = data => prisma.notificationDelivery.updateMany({
    where: { id: row.id, state: 'SENDING', attempts: row.attempts + 1 }, data,
  });
  if (!user?.emailVerified || !user.deploymentNotifications || user.identityDisabledAt) {
    await update({ state: 'SKIPPED' });
    return;
  }
  const outcome = row.outcome === 'RUNNING' ? 'running' : 'failed';
  const base = process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
  if (!URL.canParse(base) || !/^https?:\/\//i.test(base) || new URL(base).username || new URL(base).password) {
    await update({ state: 'FAILED' });
    return;
  }
  const url = new URL('/dashboard/deployments/' + encodeURIComponent(row.deploymentId), base);
  try {
    const response = await fetchMail(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'cloudscale-deployment-' + row.id,
        ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}),
      },
      body: JSON.stringify({
        from: config.from || 'CloudScale <noreply@cloudscale.local>',
        to: [user.email],
        subject: 'CloudScale deployment ' + outcome,
        text: 'A deployment for ' + row.projectName + ' is ' + outcome + '. Review the deployment at ' + url,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) {
      await update({ state: 'SENT', sentAt: new Date() });
      return;
    }
    const retryable = response.status === 429 || response.status >= 500;
    await update(retryable && config.retrySafe && row.attempts < 2
      ? { state: 'PENDING', nextAttemptAt: new Date(Date.now() + 60000 * (row.attempts + 1)) }
      : { state: 'FAILED' });
  } catch {
    await update(config.retrySafe && row.attempts < 2
      ? { state: 'PENDING', nextAttemptAt: new Date(Date.now() + 60000 * (row.attempts + 1)) }
      : { state: 'FAILED' });
  }
}

function startDeploymentNotifications(prisma) {
  const config = mailConfig();
  if (!config) return async () => {};
  let timer;
  let task;
  let stopped = false;
  async function poll() {
    const now = new Date();
    // Provider idempotency is time-bounded. Expire old undelivered notifications.
    await prisma.notificationDelivery.updateMany({
      where: { state: { in: ['PENDING', 'SENDING'] }, createdAt: { lt: new Date(now.getTime() - 12 * 3600000) } },
      data: { state: 'FAILED' },
    });
    // A crash after dispatch is ambiguous. Retry only with a provider idempotency guarantee.
    const stale = { state: 'SENDING', nextAttemptAt: { lte: now } };
    await prisma.notificationDelivery.updateMany({
      where: { ...stale, ...(config.retrySafe ? { attempts: { lt: 3 } } : {}) },
      data: { state: config.retrySafe ? 'PENDING' : 'FAILED' },
    });
    if (config.retrySafe) await prisma.notificationDelivery.updateMany({
      where: { ...stale, attempts: { gte: 3 } },
      data: { state: 'FAILED' },
    });
    const rows = await prisma.notificationDelivery.findMany({
      where: { state: 'PENDING', nextAttemptAt: { lte: now } },
      orderBy: { createdAt: 'asc' }, take: 10,
    });
    for (const row of rows) {
      if (stopped) return;
      await deliverNotification(prisma, row, config);
    }
  }
  function schedule() {
    if (stopped) return;
    timer = setTimeout(() => {
      task = poll().catch(() => console.error('[Notifications] Delivery reconciliation will retry.')).finally(schedule);
    }, 10000);
    timer.unref();
  }
  schedule();
  return async () => { stopped = true; clearTimeout(timer); await task; };
}

module.exports = { mailConfig, deliverNotification, startDeploymentNotifications };
