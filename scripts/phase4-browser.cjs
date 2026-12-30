const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

async function waitFor(check, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    let value;
    try {
      value = await check();
    } catch (error) {
      if (!/Execution context was destroyed|Cannot find context with specified id/.test(error.message)) throw error;
    }
    if (value) return value;
    await pause(250);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function recordWorkspace(debuggerUrl, origin, output, deploymentId) {
  const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || 'D:/Codex-Creative-Studio/tools';
  process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(studio, '../runtimes/playwright-browsers');
  const { chromium } = require(path.join(studio, 'node_modules/playwright'));
  const endpoint = new URL(debuggerUrl);
  const recordingBrowser = await chromium.connectOverCDP(`http://${endpoint.host}`, { isLocal: true });
  try {
    const storageState = await recordingBrowser.contexts()[0].storageState();
    async function record(name, viewport, exercise, hasTouch = false) {
      const context = await recordingBrowser.newContext({
        storageState, viewport, recordVideo: { dir: output, size: viewport }, hasTouch,
      });
      const page = await context.newPage();
      const video = page.video();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(12000);
      try {
        await exercise(page);
        assert.deepEqual(errors, [], `${name} runtime errors`);
        await pause(850);
      } finally {
        await context.close();
        await video.saveAs(path.join(output, `${name}.webm`));
        await video.delete();
      }
    }

    await record('workspace-desktop-interactions', { width: 1280, height: 800 }, async page => {
      await page.goto(origin + '/dashboard');
      await page.getByRole('heading', { name: 'Deployment overview' }).waitFor();
      await page.keyboard.press('Control+k');
      const command = page.getByRole('combobox', { name: 'Command search' });
      await command.fill('logs');
      await page.getByRole('option', { name: /Logs Explorer/ }).waitFor();
      await pause(900);
      await command.press('Enter');
      await page.waitForURL('**/dashboard/logs');
      const log = page.locator('main details summary').first();
      await log.click();
      await page.locator('main details[open] pre').first().waitFor();
      await pause(750);

      const sidebar = page.getByRole('navigation', { name: 'Dashboard navigation' });
      await sidebar.getByRole('link', { name: 'Monitoring' }).click();
      await page.getByRole('heading', { name: 'Deployment outcomes' }).waitFor();
      const bars = page.getByRole('group', { name: 'Deployment counts per time interval' }).getByRole('button');
      await bars.last().hover();
      await bars.last().focus();
      await page.keyboard.press('Home');
      await page.waitForFunction(() => document.activeElement === document.querySelector('.atlas-chart-bar[aria-pressed="true"]'));
      assert.equal(await bars.first().getAttribute('aria-pressed'), 'true');
      await pause(700);
      await page.keyboard.press('End');
      assert.equal(await bars.last().getAttribute('aria-pressed'), 'true');
      const firstInterval = await bars.first().getAttribute('aria-label');
      const range = page.locator('.atlas-overview-controls select');
      await range.selectOption('6h');
      assert.equal(await range.inputValue(), '6h');
      await page.waitForFunction(previous => {
        const first = document.querySelector('.atlas-chart-bar')?.getAttribute('aria-label');
        return !!first && first !== previous;
      }, firstInterval);
      await pause(900);

      await page.goto(`${origin}/dashboard/deployments/${deploymentId}`);
      const pipeline = page.getByRole('region', { name: 'Deployment pipeline' });
      for (const stage of ['Build', 'Health check', 'Run']) {
        const event = pipeline.getByRole('button', { name: new RegExp(`^${stage} `, 'i') });
        await event.click();
        assert.equal(await event.getAttribute('aria-pressed'), 'true');
        await pause(650);
      }
    });

    await record('workspace-mobile-navigation', { width: 390, height: 844 }, async page => {
      await page.goto(origin + '/dashboard/monitoring');
      await page.getByRole('heading', { name: 'Deployment outcomes' }).waitFor();
      const menu = page.getByRole('button', { name: 'Open dashboard navigation' });
      await menu.tap();
      const drawer = page.getByRole('dialog', { name: 'Main navigation' });
      await drawer.waitFor();
      assert.equal(await page.evaluate(() => document.querySelector('.workspace-body').inert), true);
      await pause(550);
      await page.screenshot({ path: path.join(output, 'workspace-mobile-navigation.png') });
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      assert.equal(await menu.evaluate(node => node === document.activeElement), true);
      await pause(750);
      await menu.tap();
      await drawer.getByRole('link', { name: 'Projects', exact: true }).tap();
      await page.waitForURL('**/dashboard/projects');
      await drawer.waitFor({ state: 'hidden' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }, true);
    console.log('PASS recorded command search, log expansion, monitoring, stage inspection and mobile navigation');
  } finally {
    await recordingBrowser.close();
  }
}

async function main() {
  const smoke = process.argv[2] === '--smoke';
  const [exe, base, run, repository, branch, bundled, projectId, suite] = process.argv.slice(2);
  const target = smoke ? null : new URL(base);
  if (target) {
    assert.equal(target.hostname, '127.0.0.1');
    assert.match(run, /^cloudscale-phase4-[a-f0-9]{12}$/);
  }
  const resolvedExe = await fs.realpath(smoke ? base : exe);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'cloudscale-browser-'));
  const origin = 'http://localhost:3000';
  const args = ['--headless=new', '--disable-extensions', '--no-first-run', '--enable-logging=stderr', '--disable-background-mode',
    '--disable-breakpad', '--disable-crash-reporter',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    ...(target ? ['--host-resolver-rules=MAP localhost:3000 127.0.0.1:' + target.port] : []),
    'about:blank'];
  const launchedAt = Date.now();
  const browser = spawn(resolvedExe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const startupOutput = { stdout: '', stderr: '' };
  let ready = false;
  for (const stream of ['stdout', 'stderr']) {
    browser[stream].on('data', chunk => {
      if (!ready) startupOutput[stream] = (startupOutput[stream] + chunk).slice(-4096);
    });
  }
  const closed = new Promise(resolve => browser.once('close', resolve));
  let launchError;
  browser.on('error', error => { launchError = error; });
  let socket;
  let testError;
  try {
    const page = await waitFor(async () => {
      if (launchError) throw launchError;
      if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) throw new Error('Test browser exited before startup');
      const port = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      })).split('\n')[0].trim();
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return;
      try {
        const response = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1000) });
        if (response.ok) return (await response.json()).find(item => item.type === 'page' && item.url === 'about:blank');
      } catch {
        // DevTools can publish its port before the page endpoint is ready.
      }
    }, 'browser startup');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevTools WebSocket handshake timed out')), 5000);
      socket.onopen = () => { clearTimeout(timer); resolve(); };
      socket.onerror = () => { clearTimeout(timer); reject(new Error('DevTools WebSocket handshake failed')); };
    });
    ready = true;
    let sequence = 0;
    const pending = new Map();
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Page.javascriptDialogOpening') {
        void command('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      }
      if (message.method === 'Network.requestWillBeSent' && message.params.type === 'Document') {
        const { request, redirectResponse } = message.params;
        console.log('Browser navigation', new URL(request.url).pathname,
          redirectResponse ? 'redirect ' + redirectResponse.status : '');
      }
      if (message.method === 'Network.loadingFailed' && message.params.type === 'Document')
        console.log('Navigation error', message.params.errorText);
      if (message.method === 'Runtime.exceptionThrown' ||
          (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error'))
        console.log('Browser reported', message.method);
      const handler = pending.get(message.id);
      if (handler) { pending.delete(message.id); handler(message); }
    };
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timeout: ' + method)); }, 10000);
      pending.set(id, msg => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) {
        const { text, exception } = result.exceptionDetails;
        throw new Error('Browser evaluation failed: ' + (exception?.description?.split('\n')[0] || text));
      }
      return result.result.value;
    };
    const navigate = async pathname => {
      const result = await command('Page.navigate', { url: origin + pathname });
      if (result.errorText) throw new Error('Navigation failed: ' + result.errorText);
    };
    await command('Page.enable');
    if (smoke) {
      const result = await command('Page.navigate', { url: 'data:text/html,<title>CloudScale browser startup</title>' });
      if (result.errorText) throw new Error(result.errorText);
      await waitFor(() => evaluate("document.title === 'CloudScale browser startup'"), 'startup smoke navigation');
      console.log('PASS browser startup and navigation');
      return;
    }
    await command('Network.enable');
    await command('Runtime.enable');
    await command('Network.setCacheDisabled', { cacheDisabled: true });
    const cookieNames = async () => (await command('Network.getCookies', { urls: [origin] })).cookies.map(c => c.name);
    const status = pathname => evaluate(`fetch(${JSON.stringify(pathname)}, {cache:'no-store'}).then(r=>r.status)`);
    const projectAPI = '/api/projects';
    const denied = async (route, api) => {
      await navigate(route + '?phase4=' + Date.now());
      try {
        await waitFor(() => evaluate("location.pathname === '/auth/signin' && !!document.querySelector('#password')"), 'protected navigation to sign-in');
      } catch (error) {
        console.log('Final path', await evaluate('location.pathname'), 'protected API', await status(api), 'cookies', await cookieNames());
        throw error;
      }
      const code = await status(api);
      console.log('Final path', await evaluate('location.pathname'), 'protected API', code);
      assert.equal(code, 401);
      const hasSessionUser = await evaluate("fetch('/api/auth/session', {cache:'no-store'}).then(async r=>{if(!r.ok) throw Error('Session lookup failed'); return Boolean((await r.json())?.user)})");
      assert.equal(hasSessionUser, false, 'NextAuth still reports a signed-in user');
    };
    const login = async () => {
      // Wait for the client-side provider effect. The server already renders
      // both inputs before React can capture changes to their controlled state.
      await waitFor(() => evaluate("performance.getEntriesByType('resource').some(r => new URL(r.name).pathname === '/api/auth/providers-config')"), 'sign-in form hydration');
      const credentials = suite === 'Phase5Browser'
        ? [['email', 'phase5-owner@example.test'], ['password', 'Phase5!DisposableFixture']]
        : [['email', 'owner@example.test'], ['password', 'Phase4!Disposable123']];
      for (const [id, value] of credentials) {
        await evaluate('document.getElementById(' + JSON.stringify(id) + ').focus()');
        await command('Input.insertText', { text: value });
      }
      await evaluate("document.querySelector('button[type=submit]').click()");
      try {
        await waitFor(() => evaluate("location.pathname === '/dashboard'"), 'authenticated dashboard', 60000);
      } catch (error) {
        console.log('Browser sign-in diagnostics', await evaluate(`(async () => ({
          path: location.pathname,
          hasError: Boolean(document.querySelector('[role=alert]')),
          attempted: performance.getEntriesByType('resource').some(r => new URL(r.name).pathname === '/api/auth/callback/credentials'),
          authenticated: await fetch('/api/auth/session').then(r=>r.json()).then(s=>Boolean(s?.user))
        }))()`));
        throw error;
      }
    };
    await denied('/dashboard/projects/' + projectId, projectAPI + '/' + projectId);
    await navigate('/auth/signin');
    await waitFor(() => evaluate("location.pathname === '/auth/signin' && !!document.querySelector('#password') && !location.search"), 'sign-in without callback');
    await login();
    const button = label => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)} && !b.disabled)`;
    const click = async label => {
      await waitFor(() => evaluate('Boolean(' + button(label) + ')'), label + ' button');
      await evaluate(button(label) + '.click()');
    };
    if (['Phase7', 'Phase7Browser'].includes(suite)) {
      const evidence = process.env.CLOUDSCALE_PHASE7_EVIDENCE || 'D:/CloudScale-workspace/test-artifacts/phase7';
      await fs.mkdir(evidence, { recursive: true });
      if (process.env.CLOUDSCALE_REDESIGN_EVIDENCE) {
        const output = process.env.CLOUDSCALE_REDESIGN_EVIDENCE;
        const axePath = process.env.CLOUDSCALE_REDESIGN_AXE;
        const axe = axePath ? await fs.readFile(axePath, 'utf8') : '';
        const deployment = await evaluate(`fetch('/api/deployments').then(r=>r.json()).then(rows=>rows.find(x=>x.projectId===${JSON.stringify(projectId)})?.id)`);
        assert.match(deployment, /^[a-f0-9-]{36}$/);
        const screens = [
          ['/dashboard', 'dashboard'], ['/dashboard/projects', 'projects'], ['/dashboard/projects/new', 'new-project'],
          ['/dashboard/projects/' + projectId, 'project-detail'], ['/dashboard/projects/' + projectId + '/settings', 'project-settings'],
          ['/dashboard/deployments', 'deployments'], ['/dashboard/deployments/' + deployment, 'deployment-detail'],
          ['/dashboard/deployments/' + deployment + '/copilot', 'copilot-disabled'],
          ['/dashboard/settings', 'account-settings'], ['/dashboard/monitoring', 'monitoring'], ['/dashboard/logs', 'logs'],
        ];
        const checks = [];
        const scanAccessibility = () => evaluate("window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,reason:n.failureSummary}))})))");
        await fs.mkdir(output, { recursive: true });
        await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        for (const [route, name] of screens) {
          await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
          await navigate(route);
          await waitFor(() => evaluate(`location.pathname === ${JSON.stringify(route)} && Boolean(document.querySelector('main')) && Boolean(document.querySelector('header h1')) && ![...document.querySelectorAll('main [aria-busy=true],main [role=status]')].some(x=>x.textContent.trim().startsWith('Loading'))`), name + ' rendered');
          if (axe) await evaluate(`(function(){${axe}\n})()`);
          if (name === 'account-settings') {
            await waitFor(() => evaluate("document.querySelector('#email')?.hasAttribute('readonly')"), 'email input is readOnly');
            await click('Notifications');
            await waitFor(() => evaluate("Boolean(document.querySelector('input[aria-label=\"Deployment Updates\"]:not(:disabled)'))"), 'accessible Notifications toggles');
            await evaluate("document.querySelector('input[aria-label=\"Deployment Updates\"]').click()");
            await waitFor(() => evaluate("document.querySelector('input[aria-label=\"Deployment Updates\"]:not(:disabled)')?.checked === true"), 'Deployment Updates enabled');
            await click('Appearance');
            await waitFor(() => evaluate("Boolean(document.querySelector('input[aria-label=\"Compact mode\"]'))"), 'accessible Appearance controls');
            await evaluate("document.querySelector('input[aria-label=\"Compact mode\"]').click()");
            await navigate(route);
            await waitFor(() => evaluate("document.querySelector('#email')?.hasAttribute('readonly')"), 'Settings hydrated after reload');
            if (axe) await evaluate(`(function(){${axe}\n})()`);
            await click('Notifications');
            await waitFor(() => evaluate("document.querySelector('input[aria-label=\"Deployment Updates\"]:not(:disabled)')?.checked === true"), 'account persists Notifications toggle across reload');
            assert.equal(await evaluate("fetch('/api/auth/notification-preferences').then(r=>r.json()).then(data=>data.deploymentNotifications)"), true, 'server persisted Notifications preference');
            await click('Appearance');
            await waitFor(() => evaluate("Boolean(document.querySelector('input[aria-label=\"Compact mode\"]')?.checked)"), 'localStorage persists Compact mode across reload');
            await waitFor(() => evaluate("getComputedStyle(document.querySelector('main h2.mb-2').closest('div.space-y-6')).opacity === '1'"), 'Appearance tab fade complete');
            if (axe) {
              const appearViolations = await scanAccessibility();
              assert.deepEqual(appearViolations, [], 'Settings Appearance axe violations');
            }
            await click('Security');
            await waitFor(() => evaluate("Boolean(document.querySelector('button[aria-label=\"Show current password\"]'))"), 'accessible Security eye toggle');
            await waitFor(() => evaluate("getComputedStyle(document.querySelector('button[aria-label=\"Show current password\"]').closest('div.space-y-6')).opacity === '1'"), 'Security tab fade complete');
            if (axe) {
              const secViolations = await scanAccessibility();
              assert.deepEqual(secViolations, [], 'Settings Security axe violations');
            }
            await evaluate("[...document.querySelectorAll('.workspace-settings-nav button')].find(b => b.textContent.trim() === 'Account').click()");
            await waitFor(() => evaluate("document.querySelector('#email')?.hasAttribute('readonly')"), 'returned to Account tab');
            console.log('PASS Settings readOnly email, aria-labels, localStorage reload persistence and Security/Appearance axe checks');
          }
          if (name === 'copilot-disabled') {
            await waitFor(() => evaluate("document.body?.innerText.includes('Local Copilot is disabled on this host.')"), 'disabled Copilot notice');
            const status = await evaluate(`fetch('/api/copilot', {method:'POST',headers:{'content-type':'application/json'}, body:JSON.stringify({deploymentId:${JSON.stringify(deployment)}, question:'Summarize this release.'})}).then(r=>r.status)`);
            assert.equal(status, 503);
          }
          if (name === 'dashboard') {
            await waitFor(() => evaluate("document.querySelector('.workspace-overview-metrics')?.getAttribute('aria-busy') === 'false'"), 'hydrated overview');
            await click('New Project');
            await waitFor(() => evaluate("Boolean(document.querySelector('[role=dialog] #overview-repository'))"), 'accessible quick project dialog');
            await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await waitFor(() => evaluate("!document.querySelector('[role=dialog] #overview-repository')"), 'Escape closes project dialog');
            await evaluate("document.querySelector('button[aria-label=Search]').click()");
            await waitFor(() => evaluate("document.activeElement?.getAttribute('aria-label') === 'Command search'"), 'header opens and focuses command search');
            await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
            await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
            await waitFor(() => evaluate("document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.querySelector('strong')?.textContent === 'Projects'"), 'one arrow press advances one result');
            await command('Input.insertText', { text: 'logs' });
            await waitFor(() => evaluate("document.querySelector('[role=option][aria-selected=true] strong')?.textContent === 'Logs Explorer'"), 'command search filters to Logs Explorer');
            const searchShot = await command('Page.captureScreenshot', { format: 'png' });
            await fs.writeFile(path.join(output, 'workspace-command-search.png'), Buffer.from(searchShot.data, 'base64'));
            if (axe) await fs.writeFile(path.join(output, 'workspace-command-axe.json'), JSON.stringify(await scanAccessibility(), null, 2));
            await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await waitFor(() => evaluate("!document.querySelector('input[aria-label=\"Command search\"]')"), 'Escape closes command search');
            await waitFor(() => evaluate("document.activeElement?.getAttribute('aria-label') === 'Search'"), 'command dismissal returns focus to Search');
            await waitFor(() => evaluate(`Boolean(document.querySelector('.workspace-ledger a[href="/dashboard/deployments/${deployment}"]')) && Boolean(document.querySelector('.workspace-ledger a[href="/dashboard/logs?deploymentId=${deployment}"]'))`), 'release ledger opens the seeded deployment and its logs');
          }
          await pause(650);
          const viewports = [];
          for (const width of [1440, 390]) {
            await command('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
            await waitFor(() => evaluate(`innerWidth===${width} && document.documentElement.scrollWidth<=innerWidth+1`), `${name} fits ${width}px`);
            if (name === 'deployment-detail') {
              await waitFor(() => evaluate(`(() => {
                const button = [...document.querySelectorAll('main button')].find(item => item.textContent.trim() === 'Delete');
                if (!button) return false;
                const { x, y, width, height } = button.getBoundingClientRect();
                return button.contains(document.elementFromPoint(x + width - 4, y + height / 2));
              })()`), `deployment Delete control is visible at ${width}px`);
            }
            const shot = await command('Page.captureScreenshot', { format: 'png' });
            await fs.writeFile(path.join(output, `workspace-${name}-${width}.png`), Buffer.from(shot.data, 'base64'));
            const violations = axe && await scanAccessibility();
            viewports.push(axe ? { width, violations } : { width });
          }
          checks.push({ name, route, viewports });
        }
        await fs.writeFile(path.join(output, 'workspace-qa.json'), JSON.stringify(checks, null, 2));
        if (process.env.CLOUDSCALE_ATLAS_WORKSPACE_RECORD === '1') {
          await recordWorkspace(page.webSocketDebuggerUrl, origin, output, deployment);
        }
        await command('Emulation.setEmulatedMedia', { features: [] });
        await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
        console.log('PASS CloudScale account, project, deployment and monitoring screens at desktop and mobile widths');
      }
      await navigate('/dashboard/monitoring');
      await waitFor(() => evaluate("location.pathname === '/dashboard/monitoring' && document.body?.innerText.includes('Recent deployments')"), 'tenant monitoring overview');
      assert.equal(await status('/api/monitoring?range=1h'), 200);
      for (const width of [1440, 1280, 768, 390]) {
        await command('Emulation.setDeviceMetricsOverride', { width, height: 920, deviceScaleFactor: 1, mobile: false });
        await waitFor(() => evaluate(`innerWidth === ${width} && document.documentElement.scrollWidth <= innerWidth + 1`), `${width}px overview without overflow`);
        await waitFor(() => evaluate(`(() => {
          const title = document.querySelector('header h1');
          const sidebar = document.querySelector('#dashboard-navigation');
          return title?.textContent.trim() === 'Monitoring' && title.getBoundingClientRect().top < 40 &&
            getComputedStyle(sidebar).visibility === ${JSON.stringify(width < 1024 ? 'hidden' : 'visible')};
        })()`), `${width}px title position and collapsed mobile navigation`);
        const shot = await command('Page.captureScreenshot', { format: 'png' });
        await fs.writeFile(path.join(evidence, `monitoring-${width}.png`), Buffer.from(shot.data, 'base64'));
      }
      const togglePosition = await evaluate(`(() => {
        const rect = document.querySelector('button[aria-label="Open dashboard navigation"]').getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...togglePosition, button: 'left', clickCount: 1 });
      await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...togglePosition, button: 'left', clickCount: 1 });
      const mobileNavState = () => evaluate(`(() => {
        const toggle = document.querySelector('button[aria-label="Open dashboard navigation"]');
        const close = document.querySelector('button[aria-label="Close dashboard navigation"]');
        return { open: toggle.getAttribute('aria-expanded'), focus: document.activeElement?.getAttribute('aria-label'),
          closeDisplay: getComputedStyle(close).display, closeVisibility: getComputedStyle(close).visibility,
          hit: document.elementFromPoint(${togglePosition.x}, ${togglePosition.y})?.closest('button')?.getAttribute('aria-label') };
      })()`);
      try {
        await waitFor(async () => {
          const state = await mobileNavState();
          return state.open === 'true' && state.closeDisplay !== 'none' && state.closeVisibility === 'visible';
        }, 'mobile navigation opens');
        await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await waitFor(() => evaluate(`document.querySelector('#dashboard-navigation').contains(document.activeElement)`), 'keyboard enters mobile navigation');
      } catch (error) {
        console.error('Mobile navigation state', await mobileNavState());
        throw error;
      }
      await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await waitFor(() => evaluate(`document.activeElement?.getAttribute('aria-expanded') === 'false'`), 'keyboard closes mobile navigation and returns focus');
      await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 920, deviceScaleFactor: 1, mobile: false });
      await navigate('/dashboard/logs');
      await waitFor(() => evaluate("location.pathname === '/dashboard/logs' && !!document.querySelector('details summary')"), 'deployment logs explorer');
      await evaluate("document.querySelector('details summary').click()");
      await waitFor(() => evaluate("Boolean(document.querySelector('details[open] pre'))"), 'expanded log');
      await waitFor(() => evaluate("getComputedStyle(document.querySelector('main > div > div')).opacity === '1'"), 'logs entrance animation settled');
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(evidence, 'logs-1280.png'), Buffer.from(shot.data, 'base64'));
      await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 920, deviceScaleFactor: 1, mobile: false });
      await waitFor(() => evaluate('innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth + 1'), 'mobile logs without overflow');
      const mobileLogShot = await command('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(evidence, 'logs-390.png'), Buffer.from(mobileLogShot.data, 'base64'));
      await click('Live updates');
      await click('Pause updates');
      await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 920, deviceScaleFactor: 1, mobile: false });
      await evaluate(`(() => {
        const level = [...document.querySelectorAll("select")].find(select => [...select.options].some(option => option.value === "error"));
        level.value = "error";
        level.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      await waitFor(() => evaluate("document.body?.innerText.includes('No log entries match')"), 'error filter empty state');
      await evaluate(`document.querySelector('button[aria-label="User menu"]').click()`);
      await click('Sign out');
      await waitFor(() => evaluate("location.pathname === '/'"), 'sign-out completion');
      await denied('/dashboard/monitoring', '/api/monitoring');
      console.log('PASS Phase 7 Chromium monitoring, filters, log detail, four responsive widths and logout');
      return;
    }
    if (suite === 'Phase5Browser') {
      const api = `${projectAPI}/${projectId}/github`;
      await navigate(`/dashboard/projects/${projectId}/settings`);
      await click('GitHub');
      await waitFor(() => evaluate("[...document.querySelectorAll('select option')].some(option => option.value === '101')"), 'installation discovery');
      await evaluate(`(() => {
        const installation = [...document.querySelectorAll('select')].find(select =>
          [...select.options].some(option => option.value === '101'));
        installation.value = "101";
        installation.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await waitFor(() => evaluate("Boolean(document.querySelector('select option[value=\"202\"]'))"), 'repository discovery');
      await evaluate(`(() => {
        const repository = document.querySelector('select:has(option[value="202"])');
        repository.value = "202";
        repository.dispatchEvent(new Event('change', { bubbles: true }));
        [...document.querySelectorAll('label')].find(label => label.textContent.includes('Deploy pushes automatically')).querySelector('input').click();
        [...document.querySelectorAll('label')].find(label => label.textContent.includes('Preview same-repository')).querySelector('input').click();
      })()`);
      await click('Save GitHub settings');
      await waitFor(() => evaluate("document.body?.innerText.includes('GitHub settings saved.')"), 'GitHub settings persisted');
      const connection = await evaluate(`fetch(${JSON.stringify(api)}).then(r => r.json()).then(data => data.connection)`);
      assert.equal(connection.repositoryId, '202');
      assert.equal(connection.productionBranch, 'main');
      assert.equal(connection.autoDeploy, true);
      assert.equal(connection.previews, true);
      await click('Disconnect GitHub');
      await click('Confirm disconnect');
      await waitFor(() => evaluate("document.body?.innerText.includes('GitHub repository disconnected.')"), 'GitHub disconnect');
      assert.equal(await evaluate(`fetch(${JSON.stringify(api)}).then(r => r.json()).then(data => data.connection)`), null);
      console.log('PASS Chromium GitHub installation selection, repository settings and disconnect');
      return;
    }
    await navigate('/dashboard/projects');
    await waitFor(() => evaluate(`location.pathname === '/dashboard/projects' &&
      document.readyState === 'complete' && document.body?.innerText.includes(${JSON.stringify(run)})`), 'fixture project');
    const project = await waitFor(() => evaluate(`fetch('/api/projects', {cache:'no-store'}).then(async response => {
      if (!response.ok) return null;
      const rows = await response.json();
      return rows.find(candidate => candidate.name === ${JSON.stringify(run)}) || null;
    })`), 'authenticated fixture project data');
    assert.ok(project?.id);
    const privateAPI = projectAPI + '/' + project.id;
    assert.equal(await status(privateAPI), 200, 'signed-in owner can retrieve the project');
    console.log('Before cookie removal', await evaluate('location.pathname'), await cookieNames());
    // Leave the authenticated document before clearing cookies. Dashboard requests
    // can refresh the session cookie while the document remains active.
    await command('Page.navigate', { url: 'about:blank' });
    await waitFor(() => evaluate("location.href === 'about:blank'"), 'authenticated document unloading');
    await command('Network.clearBrowserCookies');
    const remaining = await cookieNames();
    console.log('After cookie removal', remaining);
    assert.deepEqual(remaining, []);
    await navigate('/auth/signin');
    await waitFor(() => evaluate("location.pathname === '/auth/signin'"), 'public sign-in page');
    const afterClear = await status(privateAPI);
    console.log('After cookie removal, protected project API returned', afterClear);
    assert.equal(afterClear, 401, 'protected project API after cookie removal');
    await denied('/dashboard/projects/' + project.id, privateAPI);
    console.log('PASS Chromium guest redirect, sign-in, project listing and session removal');
    await navigate('/auth/signin');
    await waitFor(() => evaluate("!!document.querySelector('#password') && !location.search"), 'sign-in form');
    await login();
    const fill = async (id, value) => {
      await evaluate(`document.getElementById(${JSON.stringify(id)}).select()`);
      await command('Input.insertText', { text: value });
    };
    const logout = async () => {
      await navigate('/dashboard/settings');
      await click('Sign Out');
      await waitFor(() => evaluate("location.pathname === '/'"), 'sign-out completion');
      await denied('/dashboard/projects/' + project.id, privateAPI);
      console.log('PASS browser sign-out');
    };
    if (suite === 'BrowserAuth') return await logout();
    await navigate('/dashboard/projects/new');
    const projectSubmit = "document.querySelector('#repository')?.form?.querySelector('button[type=submit]')";
    await waitFor(() => evaluate(`${projectSubmit} && !${projectSubmit}.disabled`), 'interactive new project form');
    await fill('repository', new URL(repository).pathname.replace(/^\/|\/$/g, ''));
    await fill('name', 'x'.repeat(81));
    await fill('branch', branch);
    await evaluate(`${projectSubmit}.click()`);
    await waitFor(() => evaluate("document.body?.innerText.includes('Enter a valid project name')"), 'server validation error');
    await fill('name', run + '-ui');
    await evaluate(`${projectSubmit}.click()`);
    await waitFor(() => evaluate("/^\\/dashboard\\/projects\\/[a-f0-9-]{36}$/.test(location.pathname)"), 'created project');
    const read = path => evaluate(`fetch(${JSON.stringify(path)}, {cache:'no-store'}).then(r=>r.json())`);
    const created = await read('/api/projects/' + await evaluate("location.pathname.split('/').pop()"));
    assert.equal(created.name, run + '-ui');
    let id = created.deployments[0].id;
    const detail = () => '/dashboard/deployments/' + id;
    const deploymentAPI = () => '/api/deployments/' + id + '/status';
    const running = async () => {
      await waitFor(async () => {
        const result = await read(deploymentAPI());
        assert.notEqual(result.status, 'FAILED', 'browser-created deployment failed');
        return result.status === 'RUNNING' && await evaluate("document.body?.innerText.includes('RUNNING') && Boolean(" + button('Stop') + ')');
      }, 'running deployment and visible Stop control', 420000);
    };
    await navigate(detail());
    await running();
    await waitFor(() => evaluate("document.body?.innerText.includes('Validating repository URL')"), 'persisted deployment logs');
    if (bundled.toLowerCase() === 'true') {
      const live = new URL((await read(deploymentAPI())).liveUrl);
      assert.equal(live.hostname, id + '.localhost');
      await command('Page.navigate', { url: live.origin });
      await waitFor(() => evaluate(`location.origin === ${JSON.stringify(live.origin)} && document.body?.innerText.includes('CloudScale Phase 4 fixture')`), 'workload response document');
      const received = await evaluate("fetch('/?phase4-check=proxy', {cache:'no-store'}).then(r=>r.json())");
      assert.deepEqual(received, { receivedCookie: false, receivedAuthorization: false });
      const reachable = await evaluate(`fetch(${JSON.stringify(origin + '/api/health')}, {mode:'no-cors',cache:'no-store'}).then(r=>r.type)`);
      assert.equal(reachable, 'opaque', 'platform reachable from fixture origin');
      const readable = await evaluate(`fetch(${JSON.stringify(origin + privateAPI)}, {credentials:'include'}).then(()=>true,()=>false)`);
      assert.equal(readable, false, 'workload could read platform response');
      await navigate(detail());
      await running();
    }
    await click('Stop');
    await waitFor(async () => (await read(deploymentAPI())).status === 'STOPPED' && await evaluate("document.body?.innerText.includes('STOPPED') && Boolean(" + button('Start') + ')'), 'stopped deployment');
    for (const action of ['Start', 'Restart']) {
      const old = detail();
      await click(action);
      await waitFor(() => evaluate(`location.pathname.startsWith('/dashboard/deployments/') && location.pathname !== ${JSON.stringify(old)}`), action + ' replacement');
      id = await evaluate("location.pathname.split('/').pop()");
      await running();
    }
    await click('Delete');
    await waitFor(async () => await evaluate("location.pathname === '/dashboard'") && await status(deploymentAPI()) === 404, 'deleted deployment');
    await logout();
    console.log('PASS browser deployment controls and API validation');
  } catch (error) {
    testError = error;
    if (!ready) {
      for (const stream of ['stdout', 'stderr']) {
        startupOutput[stream] = startupOutput[stream].replace(/(?:https?|wss?):\/\/\S+/gi, '[URL]').replace(/^.*(?:cookie|credential|authorization|token|password).*$/gim, '[redacted]');
      }
      console.error('Browser startup diagnostics', JSON.stringify({
        executable: resolvedExe, args, pid: browser.pid, exitCode: browser.exitCode,
        signal: browser.signalCode, profile, elapsedMs: Date.now() - launchedAt, ...startupOutput,
      }));
    }
    throw error;
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      // Edge can hand the profile to a child process after the launcher exits.
      // Close the isolated browser over its own DevTools connection first.
      socket.send(JSON.stringify({ id: 2147483647, method: 'Browser.close' }));
      await Promise.race([new Promise(resolve => socket.addEventListener('close', resolve, { once: true })), pause(2000)]);
    }
    socket?.close();
    browser.kill();
    await closed;
    try {
      const location = await fs.realpath(profile);
      const tempRoot = await fs.realpath(os.tmpdir());
      assert.equal(path.dirname(location), tempRoot);
      assert.match(path.basename(location), /^cloudscale-browser-[a-zA-Z0-9]+$/);
      await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    } catch (error) {
      if (!testError) throw error;
      console.error('Browser profile cleanup incomplete:', profile, error.code || error.name);
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
