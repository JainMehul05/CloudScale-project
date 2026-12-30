const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The live dev identity service is used only with test keys and synthetic
// users. The corresponding application database is a disposable Compose run.
async function clerkRequest(secret, method, endpoint, body) {
  const response = await fetch('https://api.clerk.com/v1' + endpoint, {
    method,
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`Clerk fixture request failed (${method}, HTTP ${response.status})`);
  const bodyText = await response.text();
  return bodyText ? JSON.parse(bodyText) : null;
}

function verifyDatabase(container, run) {
  assert.match(container, /^[a-f0-9]{12,64}$/);
  assert.match(run, /^cloudscale-phase4-[a-f0-9]{12}$/);
  const labels = JSON.parse(execFileSync('docker', ['--context', 'desktop-linux', 'inspect',
    '--format', '{{json .Config.Labels}}', container], { encoding: 'utf8', timeout: 15000 }));
  assert.equal(labels['com.docker.compose.project'], run);
  assert.equal(labels['com.docker.compose.service'], 'postgres');
}

function sql(container, query) {
  return execFileSync('docker', ['--context', 'desktop-linux', 'exec', '-i', container,
    'psql', '-X', '-qAt', '-U', 'fixture', '-d', 'cloudscale_fixture', '-v', 'ON_ERROR_STOP=1'],
  { input: query, encoding: 'utf8', timeout: 30000 }).trim();
}

function createClerkFixture(container, run, evidence) {
  const secret = process.env.CLOUDSCALE_PHASE8_CLERK_SK;
  if (!secret?.startsWith('sk_test_')) throw new Error('Clerk development key required');
  verifyDatabase(container, run);
  const created = [];
  const removed = [];
  const receipt = path.join(evidence, 'clerk-synthetic-cleanup.json');
  function record() {
    fs.writeFileSync(receipt, JSON.stringify({ run, syntheticCreated: created, syntheticRemoved: removed }, null, 2));
  }
  return {
    async create(internalId) {
      assert.ok(['phase5-owner', 'phase5-other'].includes(internalId));
      const email = `cs-phase8-${randomUUID()}+clerk_test@example.com`;
      const user = await clerkRequest(secret, 'POST', '/users', {
        email_address: [email],
        password: `CsE2E!${randomBytes(12).toString('hex')}9a`,
        first_name: 'Disposable', last_name: 'Phase 8 fixture',
      });
      assert.match(user?.id || '', /^user_[A-Za-z0-9]+$/);
      created.push(user.id);
      record();
      // All values interpolate only after strict validation. The ownership
      // transfer applies only to the fixed fixture row in the verified DB.
      assert.match(email, /^cs-phase8-[a-f0-9-]+\+clerk_test@example\.com$/);
      const mapped = sql(container, `UPDATE "User" SET "email"='${email}', "clerkUserId"='${user.id}', "updatedAt"=CURRENT_TIMESTAMP WHERE "id"='${internalId}' AND "clerkUserId" IS NULL AND "email"='${internalId}@example.test' RETURNING "id";`);
      assert.equal(mapped, internalId, 'Expected exactly one disposable fixture account mapping');
      return { internalId, clerkUserId: user.id };
    },
    async signIn(page, base, account) {
      const ticket = await clerkRequest(secret, 'POST', '/sign_in_tokens', {
        user_id: account.clerkUserId, expires_in_seconds: 300,
      });
      assert.ok(ticket?.token, 'Missing single-use Clerk ticket');
      await page.goto(base + '/auth/clerk/sign-in', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => Boolean(window.Clerk?.loaded && window.Clerk.client), null, { timeout: 25000 });
      const authenticated = await page.evaluate(async token => {
        try {
          const result = await window.Clerk.client.signIn.create({ strategy: 'ticket', ticket: token });
          if (result.status !== 'complete' || !result.createdSessionId) return false;
          await window.Clerk.setActive({ session: result.createdSessionId });
          return true;
        } catch {
          // Do not let provider error payloads containing the credential reach
          // Playwright's console or published evidence.
          return false;
        }
      }, ticket.token);
      assert.equal(authenticated, true, 'Clerk did not complete the ticket sign-in');
      await page.goto(base + '/dashboard', { waitUntil: 'domcontentloaded' });
      await page.waitForURL(base + '/dashboard', { timeout: 20000 });
      const session = await page.request.get(base + '/api/auth/session');
      assert.equal(session.status(), 200);
      const data = await session.json();
      assert.equal(data?.user?.id, account.internalId);
      assert.equal(data?.user?.clerkUserId, account.clerkUserId);
    },
    audit(deploymentId, sourceId, replacementId) {
      for (const value of [deploymentId, sourceId, replacementId]) assert.match(value, /^[a-f0-9-]{36}$/);
      const verified = sql(container, `SELECT count(*) FROM "CopilotActionProposal" p JOIN "Deployment" d ON d.id=p."resultDeploymentId" JOIN "Deployment" s ON s.id=p."sourceDeploymentId" WHERE p."userId"='phase5-owner' AND p."deploymentId"='${deploymentId}' AND p."sourceDeploymentId"='${sourceId}' AND p."resultDeploymentId"='${replacementId}' AND p.action='rollback' AND p.state='APPROVED' AND d.status='RUNNING' AND d."commitSha"=s."commitSha";`);
      assert.equal(verified, '1', 'Rollback approval and exact source revision were not persisted');
      const auditCount = sql(container, `SELECT count(*) FROM "AuditLog" WHERE "userId"='phase5-owner' AND "action"='COPILOT_ACTION_APPROVED' AND metadata->>'deploymentId'='${deploymentId}' AND metadata->>'resultDeploymentId'='${replacementId}';`);
      assert.equal(auditCount, '1', 'Expected one audit record for this exact approval');
      return { persistedApproval: true, exactSourceRevision: true, auditEvent: true };
    },
    async close() {
      let failed = false;
      for (const id of created) {
        try {
          await clerkRequest(secret, 'DELETE', '/users/' + id);
          removed.push(id);
          record();
        }
        catch { failed = true; }
      }
      if (failed) throw new Error('One or more exact synthetic Clerk identities require cleanup.');
    },
  };
}

module.exports = { createClerkFixture };
