// Run against a local Next.js app using the existing Studio browser installation.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || "D:/Codex-Creative-Studio/tools";
const home = path.join(studio, "..");
const base = new URL(process.env.CLOUDSCALE_QA_URL || "http://127.0.0.1:3491");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname), "Use a local instance.");
const output = process.env.CLOUDSCALE_ATLAS_OUTPUT || "D:/CloudScale-workspace/test-artifacts/third-frontend/public";
const browserCache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(home, "runtimes/playwright-browsers");
process.env.PLAYWRIGHT_BROWSERS_PATH = browserCache;
const { chromium, firefox } = require(path.join(studio, "node_modules/playwright"));
const axe = path.join(studio, "node_modules/axe-core/axe.min.js");
const actions = ["Connect", "Build", "Deploy", "Observe", "Understand", "Recover"];
const viewports = [[1440, 960], [1280, 720], [768, 1024], [390, 844], [320, 760]];
const names = (process.env.CLOUDSCALE_ATLAS_BROWSERS || "edge,firefox").split(",").map(name => name.trim());
const recording = process.env.CLOUDSCALE_ATLAS_RECORD !== "0";
const engines = {
  edge: [chromium, { channel: "msedge", args: ["--enable-unsafe-swiftshader"] }],
  firefox: [firefox, {}],
};

function watch(page, { scriptsDisabled = false } = {}) {
  const evidence = { pageErrors: [], consoleErrors: [], responses: [], failures: [], expected: [] };
  page.on("pageerror", error => evidence.pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") evidence.consoleErrors.push(message.text());
  });
  page.on("response", response => {
    const address = new URL(response.url());
    if (address.origin === base.origin && response.status() >= 400) {
      evidence.responses.push({ path: address.pathname, status: response.status() });
    }
  });
  page.on("requestfailed", request => {
    const address = new URL(request.url());
    const error = request.failure()?.errorText || "";
    if (address.origin !== base.origin || /abort/i.test(error)) return;
    const failure = { path: address.pathname, error };
    const disabledChunk = scriptsDisabled && error === "csp" && /^\/_next\/static\/.*\.js$/.test(address.pathname);
    evidence[disabledChunk ? "expected" : "failures"].push(failure);
  });
  return evidence;
}

async function scan(page) {
  await page.addScriptTag({ path: axe });
  return page.evaluate(async () => {
    const result = await window.axe.run({
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return result.violations.map(({ id, impact, nodes }) => ({
      id, impact, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    }));
  });
}

const readyImage = (page, selector, timeout = 3000) => page.locator(selector).evaluate(
  (element, milliseconds) => new Promise(resolve => {
    if (element.naturalWidth) { resolve(true); return; }
    element.addEventListener("load", () => resolve(true), { once: true });
    element.addEventListener("error", () => resolve(false), { once: true });
    setTimeout(() => resolve(Boolean(element.naturalWidth)), milliseconds);
  }), timeout,
);
const stageControl = (page, action) => page.getByRole("group", { name: "Explore deployment stages" })
  .getByRole("button", { name: action, exact: true });
const shot = (page, filename, options = {}) =>
  page.screenshot({ path: path.join(output, filename), ...options });
const digest = image => createHash("sha256").update(image).digest("hex");

async function sampleFrames(page, stage) {
  const frames = await page.evaluate(async selected => {
    if (selected !== null) document.querySelectorAll(".atlas-stage-controls button")[selected].click();
    return new Promise(resolve => {
      const values = [];
      let previous = 0;
      function sample(now) {
        if (previous) values.push(now - previous);
        previous = now;
        if (values.length < 120) requestAnimationFrame(sample);
        else resolve(values.slice(10).sort((a, b) => a - b));
      }
      requestAnimationFrame(sample);
    });
  }, stage);
  return { medianMs: frames[54], p95Ms: frames[104], count: frames.length };
}

async function open(page, { fonts = true } = {}) {
  page.setDefaultTimeout(12000);
  const response = await page.goto(base.href, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200);
  await page.locator("#atlas-title").waitFor();
  if (fonts) await page.waitForFunction(() => document.fonts.status === "loaded", null, { timeout: 5000 });
}

async function factsAtWidth(browser, name, width, height) {
  const compact = width <= 390;
  const context = await browser.newContext({
    viewport: { width, height }, reducedMotion: compact ? "reduce" : "no-preference",
    hasTouch: compact, deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    const diagnostics = watch(page);
    await open(page);
    const hero = await page.locator("#atlas-title").innerText();
    const overflow = await page.evaluate(() => ({
      width: innerWidth, document: document.documentElement.scrollWidth,
      broad: Array.from(document.querySelectorAll("main *"))
        .filter(el => el.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(el).position !== "fixed")
        .slice(0, 12).map(el => el.tagName.toLowerCase() + "." + (el.className.baseVal || el.className || "")),
    }));
    const checks = { hero, fits: overflow.document <= width, overflow, diagnostics };
    if (width === 1280) {
      const rail = await stageControl(page, "Recover").boundingBox();
      checks.firstViewRail = { top: rail.y, bottom: rail.y + rail.height };
    }
    const volume = page.locator(".atlas-volume");
    await volume.scrollIntoViewIfNeeded();
    const canvas = page.locator("canvas[data-scene-state]");
    if (compact) {
      checks.posterLoaded = await readyImage(page, ".atlas-fallback img");
      checks.reducedCanvasCount = await canvas.count();
      await stageControl(page, "Understand").focus();
      await page.keyboard.press("Space");
      await page.waitForFunction(() => {
        const poster = document.querySelector(".atlas-fallback img");
        return document.querySelector(".atlas-volume").dataset.stage === "4" &&
          poster?.complete && poster.naturalWidth > 0 && poster.currentSrc.endsWith("/stage-4-600.webp");
      });
      checks.reducedAsset = await page.locator(".atlas-fallback img").evaluate(img => img.currentSrc);
      await stageControl(page, "Connect").click();
    } else {
      await canvas.waitFor({ timeout: 18000 });
      await page.waitForFunction(() => ["ready", "fallback"].includes(document.querySelector("canvas")?.dataset.sceneState), null, { timeout: 18000 });
      checks.graphics = await canvas.evaluate(el => ({ state: el.dataset.sceneState, quality: el.dataset.sceneQuality, width: el.width, height: el.height }));
    }
    if (width === 390) {
      const navigation = page.locator(".release-mobile-menu summary");
      await navigation.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("navigation", { name: "Mobile navigation" }).waitFor();
      await page.keyboard.press("Escape");
      checks.mobileEscapeRestoresFocus = await navigation.evaluate(el => !el.closest("details").open && el === document.activeElement);
      await navigation.click();
      await page.getByRole("navigation", { name: "Mobile navigation" })
        .getByRole("link", { name: "Workspace" }).click();
      checks.mobileDestination = new URL(page.url()).hash;
      checks.mobileMenuCloses = await navigation.evaluate(el => !el.closest("details").open);
    }
    if (width === 1440 || width === 390) {
      checks.firstView = await page.evaluate(() => performance.getEntriesByType("resource")
        .filter(entry => entry.name.startsWith(location.origin)).reduce((bytes, entry) => ({
          scripts: bytes.scripts + (entry.name.endsWith(".js") ? entry.transferSize : 0),
          styles: bytes.styles + (entry.name.endsWith(".css") ? entry.transferSize : 0),
          media: bytes.media + (/\.(webp|woff2)$/.test(entry.name) ? entry.transferSize : 0),
        }), { scripts: 0, styles: 0, media: 0 }));
      const showcase = page.getByRole("group", { name: "Explore workspace views" });
      checks.showcase = {};
      for (const [view, image] of [["Deployments", "deployment"], ["Monitoring", "monitoring"], ["Copilot", "copilot"]]) {
        await showcase.getByRole("button", { name: view, exact: true }).click();
        checks.showcase[view] = await readyImage(page, '.atlas-showcase-screen img[src$="' + image + '.webp"]');
        await page.locator(".atlas-showcase-screen").screenshot({ path: path.join(output, `${name}-showcase-${image}-${width}.png`), animations: "disabled" });
      }
      await showcase.getByRole("button", { name: "Deployments", exact: true }).click();
      assert.ok(await readyImage(page, '.atlas-showcase-screen img[src$="deployment.webp"]'));
      checks.axe = await scan(page);
    }
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo({ top: 0, behavior: "instant" }); });
    if (width === 1440 || width === 390) await shot(page, name + "-hero-" + width + ".png", { animations: "disabled" });
    await shot(page, name + "-" + width + ".png", { fullPage: true, animations: "disabled" });
    if (width === 1440) {
      const deploy = page.getByRole("link", { name: "Deploy a project", exact: true });
      await deploy.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(url => url.pathname === "/auth/register");
      await page.getByRole("heading", { name: "Create an account", exact: true }).waitFor();
      await page.getByLabel("Email", { exact: true }).waitFor();
      checks.primaryCta = new URL(page.url()).pathname;
    }
    return checks;
  } finally {
    await context.close();
  }
}

async function graphicsAndFallback(browser, name) {
  const videos = name === "edge" && recording ? { dir: output, size: { width: 1280, height: 800 } } : undefined;
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, recordVideo: videos });
  const result = {};
  let video;
  try {
    const page = await context.newPage();
    video = page.video();
    await page.addInitScript(() => {
      if (!PerformanceObserver.supportedEntryTypes.includes("event")) return;
      window.atlasEventTimings = [];
      new PerformanceObserver(list => window.atlasEventTimings.push(...list.getEntries()
        .filter(entry => entry.interactionId).map(entry => entry.duration)))
        .observe({ type: "event", buffered: true, durationThreshold: 16 });
    });
    result.diagnostics = watch(page);
    await open(page);
    const volume = page.locator(".atlas-volume");
    await volume.scrollIntoViewIfNeeded();
    const canvas = page.locator('canvas[data-scene-state="ready"]');
    await canvas.waitFor({ timeout: 20000 });
    result.hardware = await canvas.evaluate(el => {
      const context = el.getContext("webgl2");
      const renderer = context.getExtension("WEBGL_debug_renderer_info");
      return {
        renderer: renderer ? context.getParameter(renderer.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER),
        width: el.width, height: el.height, quality: el.dataset.sceneQuality,
      };
    });
    const frames = [];
    for (const [index, action] of actions.entries()) {
      const control = stageControl(page, action);
      await control.focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(i => document.querySelector(".atlas-volume").dataset.stage === String(i), index);
      assert.equal(await control.getAttribute("aria-pressed"), "true");
      await page.mouse.move(5, 5);
      await page.waitForTimeout(1000);
      frames.push(digest(await canvas.screenshot({ path: path.join(output, name + "-stage-" + index + ".png") })));
    }
    result.stageFrames = new Set(frames).size;
    await canvas.hover({ position: { x: 120, y: 110 } });
    await page.waitForTimeout(850);
    result.pointerChangesScene = digest(await canvas.screenshot({ path: path.join(output, name + "-pointer.png") })) !== frames.at(-1);
    result.suspendsOffscreen = await canvas.evaluate(async el => {
      const gl = el.getContext("webgl2");
      const draw = gl.drawArrays;
      let calls = 0;
      gl.drawArrays = function (...args) { calls++; return draw.apply(this, args); };
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
      await new Promise(resolve => setTimeout(resolve, 250));
      const observed = calls;
      await new Promise(resolve => setTimeout(resolve, 500));
      return calls === observed;
    });
    result.idleFrameTime = await sampleFrames(page, null);
    await volume.scrollIntoViewIfNeeded();
    result.suspendsWhenHidden = await canvas.evaluate(async el => {
      const gl = el.getContext("webgl2");
      const draw = gl.drawArrays;
      let calls = 0;
      gl.drawArrays = function (...args) { calls++; return draw.apply(this, args); };
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      const observed = calls;
      await new Promise(resolve => setTimeout(resolve, 250));
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
      return calls === observed;
    });
    result.simulatesContextLoss = await canvas.evaluate(el => {
      const extension = el.getContext("webgl2").getExtension("WEBGL_lose_context");
      if (!extension) return false;
      window.qaContextLoss = extension;
      extension.loseContext();
      return true;
    });
    if (result.simulatesContextLoss) {
      await page.locator('canvas[data-scene-state="lost"]').waitFor();
      await page.waitForFunction(() => document.querySelector(".atlas-volume").dataset.ready === "false");
      await page.evaluate(() => window.qaContextLoss.restoreContext());
      await canvas.waitFor({ timeout: 20000 });
      await page.waitForFunction(() => document.querySelector(".atlas-volume").dataset.ready === "true");
      result.contextRestored = true;
    }
    result.frameTime = await sampleFrames(page, 1);
    result.finalQuality = await canvas.getAttribute("data-scene-quality");
    result.sampledInteractionDurationsMs = await page.evaluate(() => window.atlasEventTimings ?? null);
    if (video) {
      await page.getByRole("link", { name: "Explore the release" }).scrollIntoViewIfNeeded();
      await page.getByRole("link", { name: "Explore the release" }).click();
      await page.waitForTimeout(700);
      for (const section of [".atlas-workflow-list", ".atlas-showcase", ".atlas-showcase-meta"]) {
        await page.locator(section).evaluate(element => element.scrollIntoView({ behavior: "smooth", block: "center" }));
        await page.waitForTimeout(950);
      }
    }
  } finally {
    await context.close();
    if (video) {
      const raw = await video.path();
      await fs.rename(raw, path.join(output, "relay-atlas-interaction.webm"));
    }
  }

  const noGraphics = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await noGraphics.newPage();
    result.noWebGLDiagnostics = watch(page);
    await page.addInitScript(() => {
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === "webgl2" ? null : context.call(this, type, ...args);
      };
    });
    await open(page);
    await page.locator(".atlas-volume").scrollIntoViewIfNeeded();
    await page.locator('canvas[data-scene-state="fallback"]').waitFor({ timeout: 20000 });
    await stageControl(page, "Recover").click();
    assert.ok(await readyImage(page, ".atlas-fallback img"));
    result.noWebGLAsset = await page.locator(".atlas-fallback img").evaluate(img => img.currentSrc);
    await shot(page, name + "-without-webgl.png");
  } finally {
    await noGraphics.close();
  }

  const noScript = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  try {
    const page = await noScript.newPage();
    result.noScriptDiagnostics = watch(page, { scriptsDisabled: true });
    await open(page, { fonts: false });
    const anchor = page.getByRole("link", { name: "Explore the release" });
    await anchor.click();
    const poster = page.locator(".atlas-fallback img");
    await poster.waitFor({ state: "visible" });
    const imageUrl = await poster.evaluate(el => el.currentSrc || el.src);
    const image = await page.request.get(imageUrl, { timeout: 5000 });
    result.noScript = {
      anchor: new URL(page.url()).hash,
      poster: image.ok() && image.headers()["content-type"]?.startsWith("image/"),
      canvasCount: await page.locator("canvas").count(),
      workflow: await page.locator(".atlas-workflow-list li").count(),
      signIn: await page.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    };
    await shot(page, name + "-without-js.png", { fullPage: true, animations: "disabled" });
  } finally {
    await noScript.close();
  }
  return result;
}

async function touchGraphics(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    const diagnostics = watch(page);
    await open(page);
    await page.locator(".atlas-volume").scrollIntoViewIfNeeded();
    const canvas = page.locator('canvas[data-scene-state="ready"]');
    await canvas.waitFor({ timeout: 20000 });
    await stageControl(page, "Build").tap();
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(2800);
    const box = await canvas.boundingBox();
    const cdp = await context.newCDPSession(page);
    const x = Math.round(box.x + box.width * 0.5), y = Math.round(box.y + box.height * 0.5);
    await canvas.evaluate(el => { el.dataset.qaTouchMoves = "0"; el.addEventListener("pointermove", event => {
      if (event.pointerType === "touch") el.dataset.qaTouchMoves = String(Number(el.dataset.qaTouchMoves) + 1);
    }); });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const delta of [18, 42, 78, 102]) await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [{ x: x + delta, y }],
    });
    await page.waitForTimeout(300);
    const touchMoves = Number(await canvas.getAttribute("data-qa-touch-moves"));
    const quality = await canvas.getAttribute("data-scene-quality");
    await shot(page, "edge-touch-inspection.png");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    return { touchMoves, quality, diagnostics };
  } finally {
    await context.close();
  }
}

async function pixelBudget(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 3 });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const prototype = WebGL2RenderingContext.prototype;
      window.qaResources = {};
      for (const type of ["Buffer", "VertexArray", "Program", "Shader"]) {
        const create = prototype["create" + type], remove = prototype["delete" + type];
        const objects = window.qaResources[type] = new Set();
        prototype["create" + type] = function (...args) {
          const resource = create.apply(this, args);
          if (resource) objects.add(resource);
          return resource;
        };
        prototype["delete" + type] = function (resource) {
          objects.delete(resource);
          return remove.call(this, resource);
        };
      }
    });
    await open(page);
    await page.locator(".atlas-volume").scrollIntoViewIfNeeded();
    const canvas = page.locator('canvas[data-scene-state="ready"]');
    await canvas.waitFor({ timeout: 20000 });
    const measured = await canvas.evaluate(el => ({
      devicePixelRatio, width: el.width, height: el.height, ratio: el.width / el.clientWidth,
      pixels: el.width * el.height, quality: el.dataset.sceneQuality,
    }));
    const cycles = [];
    for (let i = 0; i < 3; i++) {
      const getResources = () => page.evaluate(() => Object.fromEntries(
        Object.entries(window.qaResources).map(([type, objects]) => [type, objects.size])));
      const mounted = await getResources();
      await page.emulateMedia({ reducedMotion: "reduce" });
      await canvas.waitFor({ state: "detached" });
      const remaining = await getResources();
      cycles.push({ mounted, remaining });
      if (i < 2) {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await canvas.waitFor({ timeout: 20000 });
      }
    }
    return { ...measured, cycles };
  } finally {
    await context.close();
  }
}

async function main() {
  await fs.mkdir(output, { recursive: true });
  const report = { tested: base.href, viewports: [], graphics: {}, issues: [] };
  function issue(name, check, detail) { report.issues.push({ name, check, detail }); }
  const inspectDiagnostics = (name, check, diagnostics) => {
    if (diagnostics && ["pageErrors", "consoleErrors", "responses", "failures"].some(key => diagnostics[key].length)) {
      issue(name, check + " diagnostics", diagnostics);
    }
  };
  for (const name of names) {
    assert.ok(engines[name], "Unknown browser " + name);
    const [engine, options] = engines[name];
    let browser;
    try {
      browser = await engine.launch(options);
      for (const [width, height] of viewports) {
        console.log("Checking " + name + " at " + width + "x" + height);
        try {
          const checks = await factsAtWidth(browser, name, width, height);
          report.viewports.push({ name, version: browser.version(), width, height, ...checks });
          if (!checks.fits) issue(name, width + "px viewport", checks.overflow);
          if (checks.firstViewRail?.bottom > height) issue(name, "short laptop stage controls", checks.firstViewRail);
          if (width <= 390 && (!checks.posterLoaded || checks.reducedCanvasCount !== 0 || !checks.reducedAsset?.endsWith("/stage-4-600.webp"))) issue(name, width + "px reduced motion", checks);
          if (width === 390 && (!checks.mobileEscapeRestoresFocus || checks.mobileDestination !== "#capabilities" || !checks.mobileMenuCloses)) issue(name, "mobile navigation", checks);
          if (checks.showcase && Object.values(checks.showcase).some(loaded => !loaded)) issue(name, width + "px fixture showcase assets", checks.showcase);
          if (checks.axe?.length) issue(name, width + "px axe", checks.axe);
          inspectDiagnostics(name, width + "px", checks.diagnostics);
        } catch (error) { issue(name, width + "px viewport", String(error)); }
      }
      try {
        console.log("Checking " + name + " graphics and fallbacks");
        const graphics = await graphicsAndFallback(browser, name);
        report.graphics[name] = graphics;
        if (graphics.stageFrames !== 6 || !graphics.pointerChangesScene || !graphics.suspendsOffscreen || !graphics.suspendsWhenHidden ||
          (graphics.simulatesContextLoss && !graphics.contextRestored)) issue(name, "WebGL interaction", graphics);
        if (!graphics.noWebGLAsset?.endsWith("/stage-5-1200.webp") ||
          graphics.noScript?.anchor !== "#atlas" || !graphics.noScript?.poster ||
          graphics.noScript?.canvasCount !== 0 || graphics.noScript?.workflow !== 6 ||
          graphics.noScript?.signIn !== "/auth/signin") issue(name, "graphics or JS fallback", graphics);
        for (const key of ["diagnostics", "noWebGLDiagnostics", "noScriptDiagnostics"]) inspectDiagnostics(name, key, graphics[key]);
      } catch (error) { issue(name, "WebGL interaction", String(error)); }
      if (name === "edge") try {
        const touch = await touchGraphics(browser);
        report.touch = touch;
        if (!touch.touchMoves || touch.quality !== "reduced") issue(name, "mobile touch inspection", touch);
        inspectDiagnostics(name, "mobile touch", touch.diagnostics);
      } catch (error) { issue(name, "mobile touch inspection", String(error)); }
      if (name === "edge") try {
        const budget = await pixelBudget(browser);
        report.highDensity = budget;
        if (budget.devicePixelRatio !== 3 || budget.ratio > 1.45 || budget.pixels > 1120000) issue(name, "high-density pixel budget", budget);
        if (budget.cycles.some(cycle => !cycle.mounted.Buffer || Object.values(cycle.remaining).some(Boolean))) issue(name, "graphics resource disposal", budget.cycles);
      } catch (error) { issue(name, "high-density pixel budget", String(error)); }
    } catch (error) {
      issue(name, "browser launch", String(error));
    } finally {
      if (browser) await browser.close();
    }
  }
  await fs.writeFile(path.join(output, "public-report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ viewports: report.viewports.length, graphics: Object.keys(report.graphics), issues: report.issues }, null, 2));
  if (report.issues.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
