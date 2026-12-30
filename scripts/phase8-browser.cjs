const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || 'D:/Codex-Creative-Studio/tools';
const { chromium } = require(path.join(studio, 'node_modules/playwright'));
const { createClerkFixture } = require('./phase8-clerk-fixture.cjs');

// Long GPU runs may span several short-lived Clerk session tokens. Wait for
// the SDK to finish refreshing before a full document navigation in headless Chromium.
async function refreshSession(page, base) {
  await page.waitForFunction(() => Boolean(window.Clerk?.loaded && window.Clerk.session));
  const active = await page.evaluate(async () => Boolean(await window.Clerk.session.getToken({ skipCache: true })));
  assert.ok(active, 'Clerk session refresh failed');
  const session = await page.request.get(base + '/api/auth/session');
  assert.equal((await session.json())?.user?.id, 'phase5-owner');
}

async function checkWidth(page) {
  // Allow reflow and any exit animation after changing viewport or focus.
  try {
    await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, null, { timeout: 2500 });
  } catch {
    const geometry = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('body *')].filter(element =>
        element.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(element =>
        `${element.tagName}.${element.getAttribute('class') || ''}`),
    }));
    assert.fail(`Horizontal overflow at ${page.url()}: ${JSON.stringify(geometry)}`);
  }
}

async function reviewActions(page, base, deployment, deploymentId) {
  const decisions = [];
  const option = { sourceDeploymentId: deploymentId, revision: 'a'.repeat(40), action: 'redeploy',
    label: 'Rebuild this production revision', consequence: 'Replace the workload after its health check.' };
  const proposal = { ...option, id: deploymentId, confirmationToken: 'fixture-review-token',
    expiresAt: new Date(Date.now() + 60000).toISOString() };
  const actionEndpoint = /\/api\/copilot\/actions(?:\/[^?]+)?(?:\?.*)?$/;
  await page.route(actionEndpoint, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET') {
      return route.fulfill({ json: url.pathname.endsWith('/actions') ? { options: [option] } :
        { state: 'RUNNING', resultDeploymentId: deploymentId, deploymentStatus: 'RUNNING' } });
    }
    const body = request.postDataJSON();
    if (url.pathname.endsWith('/actions')) return route.fulfill({ status: 201, json: { proposal } });
    assert.deepEqual(Object.keys(body).sort(), ['confirmationToken', 'decision']);
    assert.equal(body.confirmationToken, proposal.confirmationToken);
    decisions.push(body.decision);
    return route.fulfill({ json: body.decision === 'approve' ? { state: 'QUEUED', resultDeploymentId: deploymentId } : { state: 'REJECTED' } });
  });
  await page.goto(base + deployment + '/copilot');
  const review = page.getByRole('button', { name: 'Review available actions' });
  await review.focus();
  await page.keyboard.press('Enter');
  const select = page.getByRole('button', { name: /Rebuild this production revision/ });
  await select.click();
  await page.getByText(option.revision, { exact: true }).waitFor();
  const details = page.locator('.copilot-proposal dl');
  await details.getByText('Deployment under review', { exact: true }).waitFor();
  await details.getByText(deploymentId, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Approve redeploy', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(process.env.CLOUDSCALE_PHASE8_EVIDENCE || 'D:/CloudScale-workspace/test-artifacts/phase8', 'copilot-approval-fixture.png') });
  assert.deepEqual(decisions, []);
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  await page.getByText('Proposal rejected.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Refresh actions', exact: true }).click();
  await select.click();
  await page.getByRole('button', { name: 'Approve redeploy', exact: true }).click();
  await page.getByText('Replacement passed its health check and is running.', { exact: true }).waitFor();
  assert.deepEqual(decisions, ['reject', 'approve']);
  await page.unroute(actionEndpoint);
  console.log('PASS approval controls and verification polling with a deterministic browser fixture');
}

async function reviewMonitoringLabels(page, base, deploymentId) {
  const ids = [deploymentId, randomUUID()];
  const time = new Date().toISOString();
  const endpoint = /\/api\/monitoring(?:\?.*)?$/;
  await page.route(endpoint, route => route.fulfill({ json: {
    generatedAt: time, counts: { RUNNING: 2 }, durationP95: null, deployments: [], failures: [],
    timeline: [{ from: time, succeeded: 2, failed: 0, other: 0 }],
    resources: ids.map(id => ({ id, projectName: 'Same fixture project',
      samples: [{ at: time, cpuPercent: 0, memoryBytes: 16777216, limitBytes: 536870912 }] })),
  } }));
  try {
    await page.goto(base + '/dashboard/monitoring');
    const samples = page.getByRole('region', { name: 'Workload resources' });
    for (const id of ids) {
      const link = samples.getByRole('link', { name: `Same fixture project Release ${id.slice(0, 8)}`, exact: true });
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), `/dashboard/deployments/${id}`);
    }
  } finally { await page.unroute(endpoint); }
  console.log('PASS distinct release labels and destinations for same-project workload samples');
}

async function realRecovery(page, base, deploymentId, sourceId, fixture, evidence) {
  await page.goto(base + '/dashboard/deployments/' + deploymentId + '/copilot');
  await page.getByRole('textbox', { name: 'Your question' }).fill('Which health check failed? Cite what the worker observed.');
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page.getByRole('heading', { name: 'What to check next' }).waitFor({ timeout: 150000 });
  const transcript = await page.locator('article').innerText();
  assert.match(transcript, /health.check|unhealthy/i);
  assert.match(transcript, /\[E\d+\]/);
  await page.getByRole('button', { name: 'Review available actions' }).click();
  const options = await page.request.get(base + '/api/copilot/actions?deploymentId=' + deploymentId);
  assert.equal(options.status(), 200);
  const rollback = (await options.json()).options.find(option => option.action === 'rollback' && option.sourceDeploymentId === sourceId);
  assert.ok(rollback?.revision, 'Real rollback source missing');
  await page.getByRole('button', { name: /Rebuild a previous production revision/ }).click();
  await page.locator('.copilot-proposal').getByText(rollback.revision, { exact: true }).waitFor();
  await page.locator('.copilot-actions').screenshot({ path: path.join(evidence, 'copilot-real-rollback-proposal.png') });
  const decision = page.waitForResponse(
    response => response.request().method() === 'POST' && /\/api\/copilot\/actions\/[a-f0-9-]{36}$/.test(new URL(response.url()).pathname),
    { timeout: 30000 },
  );
  await page.getByRole('button', { name: 'Approve rollback', exact: true }).click();
  const response = await decision;
  assert.equal(response.status(), 200);
  const result = await response.json();
  assert.equal(result.state, 'QUEUED');
  assert.match(result.resultDeploymentId, /^[a-f0-9-]{36}$/);
  await page.getByText('Replacement passed its health check and is running.', { exact: true }).waitFor({ timeout: 210000 });
  await page.screenshot({ path: path.join(evidence, 'copilot-real-rollback-running.png') });
  await page.addScriptTag({ path: path.join(studio, 'node_modules/axe-core/axe.min.js') });
  const resultContrast = await page.evaluate(async () => (await window.axe.run('.copilot-actions', {
    runOnly: { type: 'rule', values: ['color-contrast'] },
  })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
  await fs.writeFile(path.join(evidence, 'rollback-contrast.json'), JSON.stringify(resultContrast));
  assert.deepEqual(resultContrast, []);
  const workload = await page.request.get(base + '/deployments/' + result.resultDeploymentId);
  assert.equal(workload.status(), 200);
  assert.equal(await workload.text(), 'CloudScale Phase 4 fixture');
  const verified = fixture.audit(deploymentId, sourceId, result.resultDeploymentId);
  return { realInference: true, action: 'rollback', recoveredWorkload: true, ...verified };
}

async function main() {
  const [executablePath, base, deploymentId, postgresContainer, run, recoveryId, recoverySourceId, fixtureStateFile] = process.argv.slice(2);
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(deploymentId, /^[a-f0-9-]{36}$/);
  assert.match(recoveryId, /^[a-f0-9-]{36}$/);
  assert.match(recoverySourceId, /^[a-f0-9-]{36}$/);
  const fixtureState = path.resolve(fixtureStateFile);
  assert.equal(path.basename(fixtureState), 'github-state.json');
  assert.equal(path.basename(path.dirname(fixtureState)), run);
  const evidence = process.env.CLOUDSCALE_PHASE8_EVIDENCE || 'D:/CloudScale-workspace/test-artifacts/phase8';
  await fs.mkdir(evidence, { recursive: true });
  const fixture = createClerkFixture(postgresContainer, run, evidence);
  const browser = await chromium.launch({ executablePath, headless: true });
  const record = process.env.CLOUDSCALE_PHASE8_RECORD === '1';
  const context = await browser.newContext({
    viewport: { width: 1440, height: 920 }, reducedMotion: record ? 'no-preference' : 'reduce',
    ...(record && { recordVideo: { dir: evidence, size: { width: 1280, height: 800 } } }),
  });
  const page = await context.newPage();
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('response', res => {
      if (res.status() >= 400 && res.url().startsWith(base) && !res.url().includes('favicon')) {
        console.warn(`HTTP ${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`);
      }
    });
    const owner = await fixture.create('phase5-owner');
    const other = await fixture.create('phase5-other');
    await fixture.signIn(page, base, owner);
    console.log('PASS actual Clerk development session resolves preserved fixture application identity');
    const deployment = '/dashboard/deployments/' + deploymentId;
    const copilot = '/api/copilot?deploymentId=' + deploymentId;
    const savedLogs = base + '/api/deployments/' + deploymentId + '/logs?view=history';
    const archive = await page.request.get(savedLogs);
    assert.equal(archive.status(), 200);
    assert.equal(archive.headers()['cache-control'], 'private, no-store');
    assert.ok((await archive.json()).logs.some(entry => /INVALID_FIXTURE_INSTRUCTION/.test(entry.message)));
    await page.goto(base + deployment);
    await page.getByText('Saved history', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Build failed', exact: true }).waitFor();
    const pipeline = page.getByRole('region', { name: 'Deployment pipeline' });
    await pipeline.getByText(/unknown instruction/i).waitFor();
    for (const stage of ['Start', 'Health check', 'Run']) {
      await pipeline.getByRole('button', { name: new RegExp(`^${stage} Not reached$`, 'i') }).waitFor();
    }
    await page.getByRole('button', { name: 'Jump to latest log' }).click();
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await page.screenshot({ path: path.join(evidence, 'failed-deployment-1440.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkWidth(page);
    for (const name of ['Development', 'Preview', 'Production']) {
      await page.getByRole('button', { name, exact: true }).click();
      assert.equal(await page.getByRole('button', { name, exact: true }).getAttribute('aria-pressed'), 'true', `${name} should be selected`);
    }
    await page.evaluate(() => new Promise(resolve => {
      document.activeElement?.blur();
      scrollTo(0, 0);
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    await page.screenshot({ path: path.join(evidence, 'failed-deployment-390.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.getByRole('link', { name: 'Analyze failure' }).click();
    await page.getByRole('button', { name: 'Review available actions' }).click();
    await page.getByText('Only the latest eligible GitHub production deployment can be rebuilt here.').waitFor();
    const question = page.getByRole('textbox', { name: 'Your question' });
    await question.fill('What Dockerfile instruction caused this build to fail? Cite the worker log.');
    await page.getByRole('button', { name: 'Investigate' }).click();
    await page.getByRole('status').filter({ hasText: 'Generating a local diagnosis' }).waitFor();
    const cancelledPost = page.waitForResponse(
      r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/copilot',
      { timeout: 15000 }
    ).catch(() => null);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText('Investigation cancelled.').waitFor();
    await cancelledPost;
    assert.equal((await (await page.request.get(base + copilot)).json()).conversations.length, 0);
    await page.getByRole('button', { name: 'Retry question' }).click();
    await page.getByRole('heading', { name: 'What to check next' }).waitFor({ timeout: 150000 });
    const transcript = await page.locator('article').innerText();
    assert.match(transcript, /invalid.fixture.instruction|unknown instruction/i);
    assert.match(transcript, /\[E\d+\]/);
    const citation = page.locator('article a[href^="#turn-"]').first();
    await citation.click();
    assert.match(await page.locator(':target').innerText(), /^\[E\d+\]/);
    await page.screenshot({ path: path.join(evidence, 'copilot-evidence-1440.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { history.replaceState(history.state, '', location.pathname + location.search); });
    await citation.click();
    await page.waitForFunction(() => {
      const source = document.querySelector('details:target[open]');
      const summary = source?.querySelector('summary');
      if (!summary || document.activeElement !== source) return false;
      const rect = summary.getBoundingClientRect();
      return summary.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    });
    await page.screenshot({ path: path.join(evidence, 'copilot-evidence-390.png') });
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.getByRole('button', { name: 'New conversation' }).click();
    await page.getByRole('button', { name: /What Dockerfile instruction/ }).click();
    await page.getByRole('heading', { name: 'What to check next' }).waitFor();
    const scans = [];
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 920 });
      await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.addScriptTag({ path: path.join(studio, 'node_modules/axe-core/axe.min.js') });
      const violations = await page.evaluate(async () => (await window.axe.run({ runOnly: {
        type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'],
      } })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
      scans.push({ width, violations });
      if (width !== 320) await page.screenshot({ path: path.join(evidence, 'copilot-' + width + '.png'), fullPage: width !== 1440 });
    }
    const evidenceReport = { authProvider: 'clerk', transcript, scans, errors };
    assert.deepEqual(errors, []);
    assert.ok(scans.every(scan => !scan.violations.length), JSON.stringify(scans));
    const normalProviderState = JSON.parse(await fs.readFile(fixtureState, 'utf8'));
    try {
      // Inject a provider transport failure inside the disposable server,
      // exercise the real Copilot HTTP handler and retain its real history.
      await fs.writeFile(fixtureState, JSON.stringify({ ...normalProviderState, ollamaUnavailable: true }));
      await page.getByRole('textbox', { name: 'Ask a follow-up' }).fill('Where should I check this instruction?');
      await page.getByRole('button', { name: 'Investigate' }).click();
      await page.getByText('The local model could not finish. Check Ollama and the configured models, then retry.', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(evidence, 'copilot-provider-unavailable.png') });
    } finally {
      await fs.writeFile(fixtureState, JSON.stringify(normalProviderState));
    }
    await page.getByRole('button', { name: 'Retry question' }).click();
    await page.locator('article').nth(1).waitFor({ timeout: 150000 });
    evidenceReport.providerTransportOutageRecovery = 'PASS';
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Delete conversation' }).click();
    await page.getByText('No saved questions for this deployment.').waitFor();
    assert.equal((await (await page.request.get(base + copilot)).json()).conversations.length, 0);
    await refreshSession(page, base);
    evidenceReport.recovery = await realRecovery(page, base, recoveryId, recoverySourceId, fixture, evidence);
    await refreshSession(page, base);
    await reviewActions(page, base, deployment, deploymentId);
    await refreshSession(page, base);
    await page.route(savedLogs, route => route.fulfill({ json: { logs: [] } }));
    try {
      await page.setViewportSize({ width: 1440, height: 920 });
      await page.goto(base + deployment);
      await page.getByText('No log entries have been recorded.', { exact: true }).waitFor();
      await page.addScriptTag({ path: path.join(studio, 'node_modules/axe-core/axe.min.js') });
      const contrast = await page.evaluate(async () => (await window.axe.run({
        runOnly: { type: 'rule', values: ['color-contrast'] },
      })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
      await fs.writeFile(path.join(evidence, 'deployment-empty-logs-axe.json'), JSON.stringify(contrast, null, 2));
      assert.deepEqual(contrast, []);
    } finally {
      await page.unroute(savedLogs);
    }
    await refreshSession(page, base);
    await reviewMonitoringLabels(page, base, deploymentId);
    await refreshSession(page, base);
    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await fixture.signIn(otherPage, base, other);
      assert.equal((await otherPage.request.get(base + copilot)).status(), 404);
      const forbiddenLogs = await otherPage.request.get(savedLogs);
      assert.equal(forbiddenLogs.status(), 403);
      assert.deepEqual(await forbiddenLogs.json(), { error: 'Forbidden' });
      assert.equal((await otherPage.request.get(base + '/api/copilot/actions?deploymentId=' + recoveryId)).status(), 404);
      evidenceReport.clerkTenantIsolation = 'PASS';
    } finally { await otherContext.close(); }
    const guest = await browser.newContext();
    try {
      assert.equal((await guest.request.get(base + copilot, { maxRedirects: 0 })).status(), 401);
      assert.equal((await guest.request.get(savedLogs, { maxRedirects: 0 })).status(), 401);
      const visitor = await guest.newPage();
      await visitor.goto(base + deployment + '/copilot', { waitUntil: 'commit' });
      await visitor.waitForURL(/\/auth\/clerk\/sign-in/, { waitUntil: 'commit' });
    } finally { await guest.close(); }
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(evidence, 'copilot-browser.json'), JSON.stringify(evidenceReport, null, 2));
    console.log('PASS Chromium real-model build diagnosis, cancellation, citation, history, delete and four axe scans');
  } catch (error) {
    await page.screenshot({ path: path.join(evidence, 'copilot-browser-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    try {
      try {
        await context.close();
        if (record) {
          await page.video().saveAs(path.join(evidence, 'copilot-real-model-and-approval-fixture.webm'));
          await page.video().delete();
        }
      } finally {
        await browser.close();
      }
    } finally {
      await fixture.close();
    }
  }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
