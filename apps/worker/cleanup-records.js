// Remove expired ephemeral tokens and old processed webhook deduplication records without
// ever crashing the worker, purging unprocessed/retrying rows, or stopping other tables
// from being maintained.
async function purgeExpiredRecords(prisma, now = new Date()) {
  const otpCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const webhookCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const tasks = [
    () => prisma.verificationToken.deleteMany({ where: { expires: { lt: now } } }),
    () => prisma.emailOtpChallenge.deleteMany({ where: { expiresAt: { lt: otpCutoff } } }),
    () => prisma.clerkWebhookDelivery.deleteMany({ where: { processedAt: { lt: webhookCutoff } } }),
    // Only processed deliveries are removed (processedAt IS NULL rows stay intact for retries/debugging).
    () => prisma.gitHubDelivery.deleteMany({ where: { processedAt: { lt: webhookCutoff } } }),
  ];
  const results = await Promise.allSettled(tasks.map(fn => fn()));
  return {
    verificationTokens: results[0].status === 'fulfilled' ? results[0].value.count : 0,
    emailOtpChallenges: results[1].status === 'fulfilled' ? results[1].value.count : 0,
    clerkWebhookDeliveries: results[2].status === 'fulfilled' ? results[2].value.count : 0,
    gitHubDeliveries: results[3].status === 'fulfilled' ? results[3].value.count : 0,
    errors: results.filter(r => r.status === 'rejected').length,
  };
}

module.exports = { purgeExpiredRecords };
