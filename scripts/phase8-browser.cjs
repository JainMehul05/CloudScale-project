const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || 'D:/Codex-Creative-Studio/tools';
const { chromium } = require(path.join(studio, 'node_modules/playwright'));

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

async function main() {
  const [executablePath, base, deploymentId] = process.argv.slice(2);
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(deploymentId, /^[a-f0-9-]{36}$/);
  const evidence = process.env.CLOUDSCALE_PHASE8_EVIDENCE || 'D:/CloudScale-workspace/test-artifacts/phase8';
  await fs.mkdir(evidence, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce' });
  try {
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.goto(base + '/auth/signin');
    await page.getByLabel('Email', { exact: true }).fill('phase5-owner@example.test');
    await page.getByLabel('Password', { exact: true }).fill('Phase5!DisposableFixture');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForURL(base + '/dashboard', { timeout: 20000 });
    const deployment = '/dashboard/deployments/' + deploymentId;
    const copilot = '/api/copilot?deploymentId=' + deploymentId;
    await page.goto(base + deployment);
    await page.getByRole('link', { name: 'Analyze failure' }).click();
    await page.getByRole('button', { name: 'Review available actions' }).click();
    await page.getByText('Only the latest eligible GitHub production deployment can be rebuilt here.').waitFor();
    const question = page.getByRole('textbox', { name: 'Your question' });
    await question.fill('What Dockerfile instruction caused this build to fail? Cite the worker log.');
    await page.getByRole('button', { name: 'Investigate' }).click();
    await page.getByRole('status').filter({ hasText: 'Generating a local diagnosis' }).waitFor();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText('Investigation cancelled.').waitFor();
    await page.waitForTimeout(2200);
    assert.equal((await (await page.request.get(base + copilot)).json()).conversations.length, 0);
    await page.getByRole('button', { name: 'Retry question' }).click();
    await page.getByRole('heading', { name: 'What to check next' }).waitFor({ timeout: 150000 });
    const transcript = await page.locator('article').innerText();
    assert.match(transcript, /invalid.fixture.instruction|unknown instruction/i);
    assert.match(transcript, /\[E\d+\]/);
    const citation = page.locator('article a[href^="#turn-"]').first();
    await citation.click();
    assert.match(await page.locator(':target').innerText(), /^\[E\d+\]/);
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
      if (width !== 320) await page.screenshot({ path: path.join(evidence, 'copilot-' + width + '.png'), fullPage: true });
    }
    await fs.writeFile(path.join(evidence, 'copilot-browser.json'), JSON.stringify({ transcript, scans, errors }, null, 2));
    assert.deepEqual(errors, []);
    assert.ok(scans.every(scan => !scan.violations.length), JSON.stringify(scans));
    await page.route('**/api/copilot', route => route.fulfill({ status: 503, json: { error: 'The local model is unavailable.' } }));
    await page.getByRole('textbox', { name: 'Ask a follow-up' }).fill('Where should I check this instruction?');
    await page.getByRole('button', { name: 'Investigate' }).click();
    await page.getByText('The local model is unavailable.', { exact: true }).waitFor();
    await page.unroute('**/api/copilot');
    await page.getByRole('button', { name: 'Retry question' }).click();
    await page.locator('article').nth(1).waitFor({ timeout: 150000 });
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Delete conversation' }).click();
    await page.getByText('No saved questions for this deployment.').waitFor();
    assert.equal((await (await page.request.get(base + copilot)).json()).conversations.length, 0);
    await reviewActions(page, base, deployment, deploymentId);
    await page.route('**/api/deployments/*/logs', route => route.fulfill({ contentType: 'text/event-stream', body: '' }));
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto(base + deployment);
    await page.getByText('Waiting for logs...', { exact: true }).waitFor();
    await page.addScriptTag({ path: path.join(studio, 'node_modules/axe-core/axe.min.js') });
    const contrast = await page.evaluate(async () => (await window.axe.run({
      runOnly: { type: 'rule', values: ['color-contrast'] },
    })).violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })));
    await fs.writeFile(path.join(evidence, 'deployment-empty-logs-axe.json'), JSON.stringify(contrast, null, 2));
    assert.deepEqual(contrast, []);
    await page.context().clearCookies();
    await page.goto(base + deployment + '/copilot');
    await page.waitForURL(/\/auth\/signin/);
    assert.equal((await page.request.get(base + copilot)).status(), 401);
    assert.deepEqual(errors, []);
    console.log('PASS Chromium real-model build diagnosis, cancellation, citation, history, delete and four axe scans');
  } catch (error) {
    await page.screenshot({ path: path.join(evidence, 'copilot-browser-failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
