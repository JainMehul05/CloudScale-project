const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || 'D:/Codex-Creative-Studio/tools';
const { chromium } = require(path.join(studio, 'node_modules/playwright'));

async function main() {
  const [executablePath, base, deploymentId] = process.argv.slice(2);
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(deploymentId, /^[a-f0-9-]{36}$/);
  const evidence = process.env.CLOUDSCALE_PHASE8_EVIDENCE || 'D:/CloudScale-workspace/test-artifacts/phase8';
  await fs.mkdir(evidence, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce' });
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
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByText('Investigation cancelled.').waitFor();
    await page.waitForTimeout(1200);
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
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Delete conversation' }).click();
    await page.getByText('No saved questions for this deployment.').waitFor();
    assert.equal((await (await page.request.get(base + copilot)).json()).conversations.length, 0);
    console.log('PASS Chromium real-model build diagnosis, cancellation, citation, history, delete and four axe scans');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
