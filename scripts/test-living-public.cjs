const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || 'D:/Codex-Creative-Studio/tools';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(studio, '../runtimes/playwright-browsers');
const { chromium, firefox } = require(path.join(studio, 'node_modules/playwright'));
const axe = path.join(studio, 'node_modules/axe-core/axe.min.js');
const base = new URL(process.env.CLOUDSCALE_QA_URL || 'http://127.0.0.1:3494');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Run against a local instance.');
const output = path.resolve(process.env.CLOUDSCALE_LIVING_OUTPUT || 'D:/CloudScale-workspace/test-artifacts/living-infrastructure/public-qa');
const requested = (process.env.CLOUDSCALE_LIVING_BROWSERS || 'edge,firefox').split(',');
const recording = process.env.CLOUDSCALE_LIVING_RECORD !== '0';
const smoke = process.env.CLOUDSCALE_LIVING_SMOKE === '1';
const engines = { edge: [chromium, { channel: 'msedge', args: ['--enable-unsafe-swiftshader'] }], firefox: [firefox, {}] };
const sizes = [[320, 568], [320, 760], [360, 800], [390, 844], [430, 932], [768, 1024], [844, 390], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]];
const markers = ['Git revision', 'Image layers', 'Runtime container', 'Telemetry relay', 'Evidence module', 'Approval circuit'];
const stages = ['Connect', 'Build', 'Deploy', 'Observe', 'Understand', 'Recover'];
const showcase = ['Deployments', 'Monitoring', 'Logs', 'Copilot'];
const scene = 'canvas.living-canvas';
const visibleScene = `${scene}[data-scene-state="ready"]`;
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const hash = data => createHash('sha256').update(data).digest('hex');

function collect(page, noScript = false) {
  const diagnostics = { errors: [], warnings: [], badStatus: [], failedRequests: [] };
  page.on('pageerror', error => diagnostics.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') diagnostics.errors.push(message.text());
    if (message.type() === 'warning') diagnostics.warnings.push(message.text());
  });
  page.on('response', response => {
    const address = new URL(response.url());
    if (address.origin === base.origin && response.status() >= 400) {
      diagnostics.badStatus.push({ path: address.pathname, status: response.status() });
    }
  });
  page.on('requestfailed', request => {
    const address = new URL(request.url());
    const error = request.failure()?.errorText || '';
    if (address.origin === base.origin && !/abort/i.test(error) &&
      !(noScript && error === 'csp' && /^\/_next\/static\/.*\.js$/.test(address.pathname))) {
      diagnostics.failedRequests.push({ path: address.pathname, error });
    }
  });
  return diagnostics;
}

function assertDiagnostics(diagnostics) {
  assert.deepEqual(diagnostics.errors, [], 'Console and uncaught exceptions');
  assert.deepEqual(diagnostics.badStatus, [], 'Unexpected own-origin HTTP errors');
  assert.deepEqual(diagnostics.failedRequests, [], 'Unexpected own-origin network errors');
}

async function open(page, waitForFonts = true) {
  page.setDefaultTimeout(12000);
  const response = await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  await page.locator('#living-title').waitFor();
  if (waitForFonts) await page.waitForFunction(() => document.fonts.status === 'loaded');
}

async function ready(page) {
  await page.locator(visibleScene).waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('.living-sequence').dataset.mode === 'interactive');
}

const screen = (page, name, options) => page.screenshot({ path: path.join(output, `${name}.png`), ...options });

function scroll(page, top, behavior = 'instant') {
  return page.evaluate(({ top, behavior }) => window.scrollTo({ top, behavior }), { top, behavior });
}

function positions(page) {
  return page.locator('[data-living-chapter]').evaluateAll(articles => articles.map(article => {
    const bounds = article.getBoundingClientRect();
    const sequence = article.closest('.living-sequence');
    const height = sequence.querySelector('.living-sticky').clientHeight;
    return Math.round(bounds.top + scrollY + bounds.height * 0.42 - height * (sequence.dataset.layout === 'compact' ? 0.78 : 0.58));
  }));
}

function waitForProgress(page, value) {
  return page.waitForFunction(target => {
    const root = document.querySelector('.living-sequence');
    return Math.abs(Number(root.dataset.progress) - target) < 0.009;
  }, value);
}

async function waitForScrollSettle(page, targetY, targetProgress) {
  await page.waitForFunction(({ y, p }) => {
    const root = document.querySelector('.living-sequence');
    return Math.abs(scrollY - y) <= 2 && Math.abs(Number(root.dataset.progress) - p) < 0.004;
  }, { y: targetY, p: targetProgress }, { timeout: 12000 });
  await page.evaluate(() => new Promise(resolve => {
    let prevY = scrollY;
    let prevP = document.querySelector('.living-sequence').dataset.progress;
    let stable = 0;
    function tick() {
      const y = scrollY;
      const p = document.querySelector('.living-sequence').dataset.progress;
      if (Math.abs(y - prevY) < 0.25 && p === prevP) stable++;
      else stable = 0;
      prevY = y;
      prevP = p;
      if (stable >= 4) resolve();
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }));
}

async function decodeShowcaseImage(image) {
  await image.waitFor({ state: 'visible', timeout: 8000 });
  for (let attempt = 0; attempt < 30; attempt++) {
    const loaded = await image.evaluate(async element => {
      if (!element.complete || !element.naturalWidth) return null;
      try { await element.decode(); } catch { /* Firefox can reject decode during rapid src swap; naturalWidth confirms paint. */ }
      return { source: new URL(element.currentSrc || element.src).pathname, width: element.naturalWidth };
    });
    if (loaded) return loaded;
    await delay(80);
  }
  assert.fail('Showcase capture image failed to load');
}

function sample(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.living-sequence');
    const annotation = root.querySelector('.living-annotation');
    const point = annotation.querySelector('circle');
    const line = annotation.querySelector('polyline');
    const label = annotation.querySelector('.living-callout');
    const styles = getComputedStyle(annotation);
    const rect = ({ left, right, top, bottom, width, height }) => ({ left, right, top, bottom, width, height });
    const linePoints = line.getAttribute('points')?.split(' ').map(point => point.split(',').map(Number));
    return {
      progress: Number(root.dataset.progress),
      stage: Number(root.dataset.stage), y: scrollY,
      label: label.querySelector('.living-callout-name').textContent,
      phase: label.querySelector('.living-callout-phase').textContent,
      detail: label.querySelector('.living-callout-detail').textContent,
      opacity: Number(styles.opacity), reveal: Number(line.getAttribute('stroke-dashoffset')),
      labelRect: rect(label.getBoundingClientRect()),
      sceneRect: rect(root.querySelector('.living-canvas').getBoundingClientRect()),
      viewport: [innerWidth, innerHeight],
      point: [Number(point.getAttribute('cx')), Number(point.getAttribute('cy'))],
      linePoints, lineStart: linePoints?.[0],
      atmosphereTransform: getComputedStyle(root.querySelector('.living-light')).transform,
    };
  });
}

async function scans(page) {
  await page.addScriptTag({ path: axe });
  return page.evaluate(async () => {
    const result = await window.axe.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  });
}

async function withPage(browser, options, run, videoName) {
  const context = await browser.newContext({
    ...options,
    ...(videoName && recording && { recordVideo: { dir: output, size: options.viewport } }),
  });
  const page = await context.newPage();
  try { return await run(page, context); }
  finally {
    const video = page.video();
    await context.close();
    if (video) {
      await video.saveAs(path.join(output, `${videoName}.webm`));
      await video.delete();
    }
  }
}

async function viewportCheck(browser, engine, [width, height]) {
  return withPage(browser, { viewport: { width, height }, hasTouch: width < 500 }, async page => {
    const diagnostics = collect(page);
    await open(page);
    await ready(page);
    const evidence = { diagnostics, stages: [] };
    const targets = await positions(page);
    assert.equal(targets.length, 6);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px document overflows`);
    await screen(page, `${engine}-hero-${width}${width === 320 ? `x${height}` : ''}`);
    if ([390, 1440].includes(width)) evidence.axe = await scans(page);
    for (const index of smoke ? [1, 4, 5] : [0, 1, 2, 3, 4, 5]) {
      await scroll(page, targets[index] + 3);
      await waitForProgress(page, index / 5);
      await page.waitForFunction(i => Number(document.querySelector('.living-sequence').dataset.stage) === i, index);
      await page.waitForFunction(i => Number(document.querySelector('.living-callout').dataset.chapter) === i, index);
      await page.waitForFunction(() => Number(document.querySelector('.living-annotation').style.opacity) >= 0.995);
      const state = await sample(page);
      evidence.stages.push(state);
      if ([390, 844, 1440].includes(width) || height === 568) {
        const viewportName = width === 320 ? `${width}x${height}` : width;
        await screen(page, `${engine}-stage-${viewportName}-${index + 1}`);
      }
      assert.match(state.label, new RegExp(escapePattern(markers[index])));
      assert.equal(state.phase, stages[index]);
      assert.ok(state.detail.length > 30, 'The component needs a concise function description');
      assert.deepEqual(state.lineStart, state.point, `${width}px stage ${index} callout line detached`);
      assert.ok(state.opacity >= 0.9, `${width}px stage ${index} callout hidden`);
      assert.ok(state.reveal < 0.1, `${width}px stage ${index} leader has not finished drawing`);
      const { left, right, top, bottom } = state.labelRect;
      assert.ok(left >= -1 && right <= width + 1 && top >= -1 && bottom <= height + 1,
        `${width}px stage ${index} clipped label ${JSON.stringify(state.labelRect)}`);
      assert.ok(state.sceneRect.width >= width - 1 && state.sceneRect.height >= height - 1, 'The scene covers the viewport');
      assert.ok(state.point[0] > 0 && state.point[0] < width && state.point[1] > 0 && state.point[1] < height, 'The projected surface is in frame');
      for (let segment = 1; segment < state.linePoints.length; segment++) {
        const [x, y] = state.linePoints[segment - 1];
        const [endX, endY] = state.linePoints[segment];
        for (let step = 0; step <= 1; step += 0.02) {
          const screenX = state.sceneRect.left + x + step * (endX - x);
          const screenY = state.sceneRect.top + y + step * (endY - y);
          assert.ok(screenX <= left + 1 || screenX >= right - 1 || screenY <= top + 1 || screenY >= bottom - 1,
            `${width}×${height} stage ${index} leader crosses its label`);
        }
      }
    }
    if ([390, 1440].includes(width)) {
      await page.getByRole('heading', { name: /Operate from/ }).scrollIntoViewIfNeeded();
      const tabs = page.getByRole('group', { name: 'Explore workspace views' });
      const modeSwitch = page.getByRole('group', { name: 'Showcase display mode' });
      evidence.showcase = [];
      for (const name of showcase) {
        const tab = tabs.getByRole('button', { name });
        await tab.click();
        assert.equal(await tab.getAttribute('aria-pressed'), 'true');
        await modeSwitch.getByRole('button', { name: 'Interactive' }).click();
        await screen(page, `${engine}-showcase-interactive-${name.toLowerCase()}-${width}`);
        if (name === 'Deployments') {
          await page.getByRole('list', { name: 'Select deployment stage' }).getByRole('button', { name: /Build/ }).click();
          assert.match(await page.locator('.ps-stage-detail').textContent(), /docker\.build/);
        } else if (name === 'Monitoring') {
          await page.getByRole('group', { name: 'Time window' }).getByRole('button', { name: '24h' }).click();
          assert.equal(await page.getByRole('group', { name: 'Time window' }).getByRole('button', { name: '24h' }).getAttribute('aria-pressed'), 'true');
        } else if (name === 'Logs') {
          await page.getByRole('group', { name: 'Severity filter' }).getByRole('button', { name: 'ERROR' }).click();
          assert.equal(await page.locator('.ps-log-list li[data-level="ERROR"]').count(), 1);
          await page.getByRole('group', { name: 'Severity filter' }).getByRole('button', { name: 'ALL' }).click();
        } else if (name === 'Copilot') {
          await page.getByRole('button', { name: 'Approve preview' }).click();
          assert.match(await page.locator('.ps-approval-outcome').textContent(), /Simulated approval recorded/);
          await page.getByRole('button', { name: 'Reset recovery preview' }).click();
        }
        await modeSwitch.getByRole('button', { name: 'Capture' }).click();
        const image = page.locator('.living-showcase-screen img');
        evidence.showcase.push(await decodeShowcaseImage(image));
        await screen(page, `${engine}-showcase-${name.toLowerCase()}-${width}`);
        await modeSwitch.getByRole('button', { name: 'Interactive' }).click();
      }
      await modeSwitch.getByRole('button', { name: 'Capture' }).click();
      const magnify = page.getByRole('button', { name: 'Magnify workspace view' });
      await magnify.click();
      assert.ok(await page.locator('.premium-screen-viewport').evaluate(node => node.scrollWidth > node.clientWidth));
      await page.getByRole('button', { name: 'Fit workspace view' }).click();
      await modeSwitch.getByRole('button', { name: 'Interactive' }).click();
      await tabs.getByRole('button', { name: 'Deployments' }).click();
      await screen(page, `${engine}-showcase-${width}`);
      await scroll(page, 0);
      await screen(page, `${engine}-full-${width}`, { fullPage: true });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('.living-sequence[data-mode="static"]').waitFor();
      for (const image of await page.locator('.living-chapter-poster img').all()) {
        await image.scrollIntoViewIfNeeded();
        await decodeShowcaseImage(image);
      }
      await scroll(page, 0);
      await screen(page, `${engine}-static-full-${width}`, { fullPage: true });
    }
    if (evidence.axe) assert.deepEqual(evidence.axe, [], 'Tagged axe findings');
    assertDiagnostics(diagnostics);
    return evidence;
  });
}

async function publicJourney(browser, engine) {
  return withPage(browser, { viewport: { width: 1440, height: 900 } }, async page => {
    const diagnostics = collect(page);
    await open(page);
    await ready(page);
    const targets = await positions(page);
    const result = { diagnostics, midpoints: [], hashes: [] };
    await page.mouse.move(8, 94);
    await delay(250);
    const initial = await sample(page);
    await page.mouse.move(1370, 620);
    await page.waitForFunction(previous => getComputedStyle(document.querySelector('.living-light')).transform !== previous, initial.atmosphereTransform);
    await page.waitForFunction(previous => {
      const point = document.querySelector('.living-annotation circle');
      return Math.hypot(Number(point.getAttribute('cx')) - previous[0], Number(point.getAttribute('cy')) - previous[1]) > 1;
    }, initial.point);
    result.pointer = { before: initial, after: await sample(page) };
    await screen(page, `${engine}-pointer-environment`);

    const motion = page.getByRole('button', { name: 'Pause ambient motion' });
    const ambient = () => page.locator('.living-sweep').evaluate(el => ({ scale: getComputedStyle(el).scale, state: getComputedStyle(el).animationPlayState }));
    const idle = await ambient();
    const fieldPixels = () => page.locator('.premium-field').evaluate(canvas => canvas.toDataURL());
    const fieldBefore = await fieldPixels();
    await delay(620);
    assert.notEqual((await ambient()).scale, idle.scale, 'Visible idle atmosphere remains static');
    assert.notEqual(await fieldPixels(), fieldBefore, 'Reactive field must animate while idle');
    await motion.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Resume ambient motion' }).waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const paused = await ambient();
    const pausedPixels = await fieldPixels();
    await delay(250);
    assert.equal(paused.state, 'paused');
    assert.deepEqual(await ambient(), paused);
    assert.equal(await fieldPixels(), pausedPixels, 'Field must pause with ambient motion');
    await page.keyboard.press('Enter');
    await motion.waitFor();
    assert.equal((await ambient()).state, 'running');
    result.ambient = { idle, paused, running: await ambient() };
    await page.evaluate(() => { document.activeElement?.blur(); });
    await page.mouse.move(80, 310);

    result.renderer = await page.locator(visibleScene).evaluate(canvas => {
      const gl = canvas.getContext('webgl2');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return { name: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        quality: canvas.dataset.sceneQuality, pixelWidth: canvas.width, pixelHeight: canvas.height };
    });
    result.frameTime = await page.evaluate(target => new Promise(resolve => {
      const frames = [];
      let previous = 0;
      function tick(now) {
        if (previous) frames.push(now - previous);
        previous = now;
        if (frames.length < 100) requestAnimationFrame(tick);
        else {
          frames.sort((a, b) => a - b);
          resolve({ samples: frames.length, medianMs: frames[49], p95Ms: frames[94], over32Ms: frames.filter(value => value > 32).length });
        }
      }
      scrollTo({ top: target, behavior: 'smooth' });
      requestAnimationFrame(tick);
    }), targets[2]);
    await scroll(page, 0);
    await waitForScrollSettle(page, 0, 0);
    await page.mouse.move(0, 0);
    const forwardTarget = Math.round((targets[2] * 2 + targets[3]) / 3);
    await scroll(page, forwardTarget);
    await waitForScrollSettle(page, forwardTarget, (2 + 1 / 3) / 5);
    const forward = await sample(page);

    for (const [index, from] of targets.slice(0, -1).entries()) {
      const middle = (from + targets[index + 1]) / 2;
      await scroll(page, middle, 'smooth');
      await waitForScrollSettle(page, middle, (index + 0.5) / 5);
      const state = await sample(page);
      result.midpoints.push(state);
      result.hashes.push(hash(await screen(page, `${engine}-intermediate-${index + 1}`)));
      await delay(180);
    }
    assert.equal(new Set(result.hashes).size, 5, 'All interpolated frames render distinctly');
    await scroll(page, targets.at(-1));
    await waitForScrollSettle(page, targets.at(-1), 1);
    await scroll(page, forwardTarget, 'smooth');
    await waitForScrollSettle(page, forwardTarget, (2 + 1 / 3) / 5);
    result.reverse = await sample(page);
    assert.equal(result.reverse.label, forward.label);
    assert.ok(Math.hypot(...result.reverse.point.map((coordinate, i) => coordinate - forward.point[i])) <= 1.5,
      'Opposite scroll directions should resolve to the same projected anchor');
    await scroll(page, targets[0]);
    await waitForProgress(page, 0);
    await page.keyboard.press('PageDown');
    await page.waitForFunction(from => scrollY > from + 100, targets[0]);
    await page.evaluate(() => new Promise(resolve => {
      let last = scrollY;
      let stable = 0;
      const tick = () => {
        if (Math.abs(scrollY - last) <= 1) { if (++stable >= 4) return resolve(); } else stable = 0;
        last = scrollY;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    result.keyboard = await sample(page);

    await scroll(page, targets[3]);
    await waitForProgress(page, 0.6);
    await page.getByRole('link', { name: 'Deploy a project', includeHidden: true }).evaluate(link => location.assign(link.href));
    await page.waitForURL(/\/auth\/(register|clerk\/sign-up)/);
    await page.getByRole('heading', { name: /Create (an|your) account/ }).waitFor();
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await ready(page);
    await waitForProgress(page, 0.6);
    result.history = await sample(page);
    await scroll(page, 0);
    const hover = page.getByRole('link', { name: 'Deploy a project' });
    const icon = () => hover.locator('svg').evaluate(node => getComputedStyle(node).transform);
    const parseShift = value => {
      if (!value || value === 'none') return 0;
      const m = value.match(/matrix\(([^)]+)\)/);
      if (!m) return NaN;
      const parts = m[1].split(',').map(Number);
      return Math.hypot(parts[4] || 0, parts[5] || 0);
    };
    const resting = await icon();
    await hover.hover();
    await delay(300);
    const hovered = await icon();
    assert.ok(Math.abs(parseShift(hovered) - parseShift(resting)) > 0.5, 'Hover should move CTA arrow');
    await page.mouse.move(8, 8);
    await delay(400);
    const returned = await icon();
    assert.ok(Math.abs(parseShift(returned) - parseShift(resting)) < 0.05, `CTA arrow should return cleanly (${returned})`);
    result.hover = { resting, hovered, returned };
    await page.getByRole('link', { name: 'Follow a release' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForURL('**/#connect');
    result.anchor = new URL(page.url()).hash;
    await scroll(page, Number.MAX_SAFE_INTEGER);
    await page.waitForFunction(() => window.innerHeight + scrollY >= document.documentElement.scrollHeight - 2);
    await page.waitForFunction(() => document.querySelector('.living-canvas').getBoundingClientRect().bottom <= 0);
    result.unpinned = true;
    await scroll(page, 0);
    await page.getByRole('link', { name: 'Deploy a project' }).click();
    await page.waitForURL(/\/auth\/(register|clerk\/sign-up)/);
    await page.getByRole('heading', { name: /Create (an|your) account/ }).waitFor();
    result.cta = new URL(page.url()).pathname;
    assertDiagnostics(diagnostics);
    return result;
  }, engine === 'edge' ? 'living-scroll-narrative' : undefined);
}

async function mobileJourney(browser) {
  return withPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async (page, context) => {
    const diagnostics = collect(page);
    await open(page);
    await ready(page);
    const devtools = await context.newCDPSession(page);
    const touch = async (type, points) => devtools.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: 200, y: 758 }]);
    for (let y = 710; y > 120; y -= 44) {
      await touch('touchMove', [{ x: 200, y }]);
      await delay(19);
    }
    await touch('touchEnd', []);
    await page.waitForFunction(() => scrollY > 420);
    await page.waitForFunction(() => Number(document.querySelector('.living-sequence').dataset.progress) > 0.01);
    const afterSwipe = await sample(page);
    await scroll(page, 0);
    const menu = page.locator('.release-mobile-menu summary');
    await menu.tap();
    await page.getByRole('navigation', { name: 'Mobile navigation' }).waitFor();
    const axeFindings = await scans(page);
    await screen(page, 'edge-mobile-menu');
    await page.keyboard.press('Escape');
    assert.equal(await menu.evaluate(el => document.activeElement === el && !el.parentElement.open), true);
    await menu.tap();
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Lifecycle' }).tap();
    await page.waitForURL('**/#connect');
    await menu.evaluate(el => el.parentElement.open).then(value => assert.equal(value, false));
    await devtools.detach();
    assert.deepEqual(axeFindings, [], 'Tagged axe findings with mobile menu open');
    assertDiagnostics(diagnostics);
    return { afterSwipe, hash: new URL(page.url()).hash, axeFindings, diagnostics };
  }, 'living-touch-scroll');
}

async function fallback(browser, engine, kind) {
  const options = { viewport: { width: 390, height: 844 },
    ...(kind === 'reduced' ? { reducedMotion: 'reduce' } : {}),
    ...(kind === 'no-js' ? { javaScriptEnabled: false } : {}) };
  return withPage(browser, options, async page => {
    const diagnostics = collect(page, kind === 'no-js');
    if (kind === 'save-data') await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { saveData: true }) });
    });
    if (kind === 'no-webgl') await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (mode, ...args) {
        return mode === 'webgl2' ? null : getContext.call(this, mode, ...args);
      };
    });
    await open(page, kind !== 'no-js');
    const reason = { reduced: 'reduced-motion', 'save-data': 'save-data', 'no-webgl': 'fallback', 'no-js': 'initial' }[kind];
    await page.locator(`.living-sequence[data-scene-status="${reason}"]`).waitFor();
    if (kind !== 'no-webgl') assert.equal(await page.locator(scene).count(), 0);
    assert.equal(await page.locator('.living-sequence').getAttribute('data-mode'), 'static');
    async function loadedPoster(image) {
      await image.scrollIntoViewIfNeeded();
      for (let attempt = 0; attempt < 25; attempt++) {
        const asset = await image.evaluate(element => element.complete && element.naturalWidth ? new URL(element.currentSrc).pathname : null);
        if (asset) return asset;
        await delay(100);
      }
      assert.fail(`${engine} ${kind} fallback poster did not paint`);
    }
    const source = await loadedPoster(page.locator('.living-hero-poster img'));
    await scroll(page, 0);
    await screen(page, `${engine}-${kind}-hero`);
    const images = [];
    for (const article of await page.locator('[data-living-chapter]').all()) {
      images.push(await loadedPoster(article.locator('img')));
      assert.equal(await article.locator('h2').isVisible(), true);
    }
    assert.equal(new Set(images).size, 6);
    await screen(page, `${engine}-${kind}-chapter`);
    if (kind === 'no-js') {
      await scroll(page, 0);
      await screen(page, `${engine}-${kind}-full`, { fullPage: true });
    }
    assertDiagnostics(diagnostics);
    return { source, images, reason, diagnostics };
  });
}

async function motionChoiceCheck(browser, engine) {
  const viewport = engine === 'edge' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  return withPage(browser, { viewport, reducedMotion: 'reduce' }, async page => {
    const diagnostics = collect(page);
    await open(page);
    const enable = page.getByRole('button', { name: 'Enable scroll animation' });
    const restore = page.getByRole('button', { name: 'Restore reduced motion' });
    await enable.focus();
    await screen(page, `${engine}-motion-choice-static`);
    await page.keyboard.press('Enter');
    await ready(page);
    await restore.waitFor();
    const targets = await positions(page);
    await page.evaluate(() => document.activeElement.blur());
    await scroll(page, targets[1] + 3);
    await waitForProgress(page, 0.2);
    await page.waitForFunction(() => {
      const root = document.querySelector('.living-sequence');
      return root.dataset.stage === '1' && root.querySelector('.living-callout').dataset.chapter === '1' &&
        Number(root.querySelector('.living-annotation').style.opacity) >= 0.99;
    });
    const build = await sample(page);
    assert.equal(build.label, 'Image layers');
    assert.deepEqual(build.lineStart, build.point);
    await screen(page, `${engine}-motion-choice-build`);
    await scroll(page, targets[0] + 3);
    await waitForProgress(page, 0);
    await page.waitForFunction(() => document.querySelector('.living-callout').dataset.chapter === '0');
    await scroll(page, 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready(page);
    await restore.waitFor();
    const choice = await page.locator('.living-sequence').evaluate(root => ({
      systemReduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      ambient: root.dataset.motion,
    }));
    assert.deepEqual(choice, { systemReduced: true, ambient: 'off' });
    await restore.click();
    await enable.waitFor();
    await page.waitForFunction(() => document.querySelector('.living-sequence').dataset.sceneStatus === 'reduced-motion');
    assert.equal(await page.locator(scene).count(), 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await enable.waitFor();
    assert.equal(await page.locator(scene).count(), 0);
    assertDiagnostics(diagnostics);
    return { build, choice, restoredOnReload: true, diagnostics };
  });
}

async function graphicsLifecycle(browser) {
  return withPage(browser, { viewport: { width: 1440, height: 900 } }, async page => {
    await page.addInitScript(() => {
      const prototype = WebGL2RenderingContext.prototype;
      const methods = ['Buffer', 'Program', 'Shader', 'VertexArray'];
      window.livingQA = { resources: Object.fromEntries(methods.map(name => [name, 0])), draws: 0 };
      for (const suffix of methods) {
        const create = prototype[`create${suffix}`], remove = prototype[`delete${suffix}`];
        const allocated = new WeakSet();
        prototype[`create${suffix}`] = function (...args) {
          const value = create.apply(this, args);
          if (value) { allocated.add(value); window.livingQA.resources[suffix]++; }
          return value;
        };
        prototype[`delete${suffix}`] = function (value) {
          if (value && allocated.delete(value)) window.livingQA.resources[suffix]--;
          return remove.call(this, value);
        };
      }
      const original = prototype.drawArrays;
      prototype.drawArrays = function (...args) { window.livingQA.draws++; return original.apply(this, args); };
      const uniforms = prototype.uniform4fv;
      prototype.uniform4fv = function (location, data, ...args) {
        if (data.length === 24) window.livingQA.assemblies = Array.from(data);
        return uniforms.call(this, location, data, ...args);
      };
      const getContext = HTMLCanvasElement.prototype.getContext;
      let failures = 2;
      HTMLCanvasElement.prototype.getContext = function (mode, ...args) {
        if (mode === 'webgl2' && failures > 0) {
          failures--;
          return null;
        }
        return getContext.call(this, mode, ...args);
      };
    });
    await open(page);
    await ready(page);
    const result = { cycles: [], transientContextRecovered: true };
    const canvas = await page.locator(scene).elementHandle();
    const targets = await positions(page);
    const snapshot = () => page.evaluate(() => window.livingQA);
    const overview = await snapshot();
    assert.ok(overview.assemblies.every(value => value === 0), 'Overview uses the assembled model');
    await delay(240);
    assert.equal((await snapshot()).draws, overview.draws, 'A settled interactive scene should not keep drawing');
    const motions = [
      [0, 1, 1.25], [1, 1, 1.35], [2, 0, 0.80],
      [3, 3, 1.25], [4, 1, 1.30], [5, 1, 1.40],
    ];
    result.uploadedMotion = [];
    for (const [index, axis, minimum] of motions) {
      await scroll(page, targets[index] + 3);
      await waitForProgress(page, index / 5);
      await page.waitForFunction(({ index, axis, minimum }) => window.livingQA.assemblies[index * 4 + axis] > minimum,
        { index, axis, minimum });
      result.uploadedMotion.push((await snapshot()).assemblies);
    }
    await scroll(page, 0);
    await page.waitForFunction(() => window.livingQA.assemblies.every(value => value === 0));
    for (let cycle = 0; cycle < 3; cycle++) {
      const before = await snapshot();
      assert.ok(before.resources.Buffer > 0);
      await scroll(page, Number.MAX_SAFE_INTEGER);
      await page.waitForFunction(() => document.querySelector('.living-canvas').getBoundingClientRect().bottom <= 0);
      await delay(150);
      const offscreen = await snapshot();
      await delay(250);
      assert.deepEqual(await snapshot(), offscreen);
      assert.deepEqual(offscreen.resources, before.resources);
      const states = await page.evaluate(async top => {
        scrollTo({ top, behavior: 'instant' });
        const root = document.querySelector('.living-sequence');
        const states = [];
        for (let i = 0; i < 18; i++) {
          await new Promise(requestAnimationFrame);
          states.push(root.dataset.mode);
        }
        return states;
      }, targets[cycle + 1]);
      assert.ok(states.every(mode => mode === 'interactive'), 'Returning to the lifecycle flashes its static poster');
      assert.ok(await canvas.evaluate(element => document.querySelector('.living-canvas') === element));
      assert.ok((await snapshot()).draws > offscreen.draws);
      result.cycles.push({ before, offscreen, resumed: await snapshot(), states });
    }
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => document.querySelector('.living-sequence').dataset.motion === 'off');
    const hidden = await snapshot();
    await delay(280);
    assert.equal((await snapshot()).draws, hidden.draws);
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(count => window.livingQA.draws > count, hidden.draws);
    result.hiddenSuspended = true;
    result.canSimulateContextLoss = await page.locator(visibleScene).evaluate(canvas => {
      const extension = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      if (!extension) return false;
      window.livingQAContext = extension;
      extension.loseContext();
      return true;
    });
    if (result.canSimulateContextLoss) {
      await page.locator(`${scene}[data-scene-state="lost"]`).waitFor();
      assert.equal(await page.locator('.living-sequence').getAttribute('data-mode'), 'static');
      await page.evaluate(() => window.livingQAContext.restoreContext());
      await ready(page);
      result.contextRestored = true;
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator(scene).waitFor({ state: 'detached' });
    assert.ok(Object.values((await snapshot()).resources).every(value => value === 0));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await ready(page);
    result.preferenceDisposal = true;
    return result;
  });
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  const report = { url: base.href, browsers: {}, failures: [] };
  async function check(engine, title, run) {
    process.stdout.write(`${engine} ${title}\n`);
    try { return await run(); }
    catch (error) {
      report.failures.push({ engine, title, message: error.message, stack: error.stack });
      console.error(error.message);
    }
  }
  for (const name of requested) {
    assert.ok(engines[name], `Unsupported browser ${name}`);
    const [engine, launchOptions] = engines[name];
    const browser = await engine.launch(launchOptions);
    try {
      const data = report.browsers[name] = { version: browser.version(), viewports: {} };
      for (const viewport of smoke ? sizes.filter(([width]) => [390, 1440].includes(width)) : sizes) {
        data.viewports[viewport.join('x')] = await check(name, `viewport ${viewport.join('×')}`, () => viewportCheck(browser, name, viewport));
      }
      data.journey = await check(name, 'scroll, pointer, ambient, navigation and hover', () => publicJourney(browser, name));
      if (name === 'edge') {
        data.mobile = await check(name, 'touch and mobile navigation', () => mobileJourney(browser));
        data.graphics = await check(name, 'offscreen, background, context recovery and disposal', () => graphicsLifecycle(browser));
      }
      for (const kind of ['reduced', 'save-data', 'no-webgl', 'no-js']) data[kind] = await check(name, kind, () => fallback(browser, name, kind));
      data.motionChoice = await check(name, 'tab-scoped opt-in for scroll animation', () => motionChoiceCheck(browser, name));
    } finally { await browser.close(); }
  }
  await fs.writeFile(path.join(output, 'living-public-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Recorded ${Object.keys(report.browsers).length} browser(s) and ${report.failures.length} failures.`);
  if (report.failures.length) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
