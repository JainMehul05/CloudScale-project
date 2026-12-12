const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const { join, resolve } = require("node:path");
const { gzipSync } = require("node:zlib");
const sharp = require("sharp");
const ts = require("typescript");

const root = resolve(__dirname, "..");
const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || "D:/Codex-Creative-Studio/tools";
const { chromium } = require(join(studio, "node_modules/playwright"));
const evidence = resolve(process.env.CLOUDSCALE_GRAPHICS_EVIDENCE || "D:/CloudScale-workspace/test-artifacts/third-frontend/graphics");
const production = join(root, "apps/web/public/atlas");
const source = join(root, "apps/web/src/components/third");

const markup = `<!doctype html><html lang="en"><meta charset="utf-8"><title>CloudScale Atlas poster render</title>
<style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>
<script type="module">
import { infrastructureRenderer } from './infrastructure-renderer.js';
const canvas = document.querySelector('canvas');
const renderer = infrastructureRenderer(canvas);
window.renderAvailable = !!renderer;
window.renderStage = (index, pointerX = 0, time = 0.55, low = false) => {
  const stages = new Float32Array(6);
  stages[index] = 1;
  renderer.resize(innerWidth, innerHeight, devicePixelRatio, low);
  renderer.draw({ stages, pointerX, pointerY: 0, time, aspect: innerWidth / innerHeight });
};
</script></html>`;

async function main() {
  await mkdir(evidence, { recursive: true });
  await mkdir(production, { recursive: true });
  const modules = new Map();
  for (const name of ["infrastructure-shaders", "infrastructure-geometry", "infrastructure-renderer"]) {
    const input = await readFile(join(source, name + ".ts"), "utf8");
    const { outputText } = ts.transpileModule(input, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    modules.set("/" + name + ".js", outputText.replace(/from "(\.\/[\w-]+)";/g, 'from "$1.js";'));
  }

  const server = createServer((request, response) => {
    if (modules.has(request.url)) {
      response.writeHead(200, { "Content-Type": "text/javascript" }).end(modules.get(request.url));
    } else {
      response.writeHead(200, { "Content-Type": "text/html" }).end(markup);
    }
  });
  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", ready);
  });
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.CLOUDSCALE_CHROMIUM_CHANNEL || "msedge",
      args: ["--enable-webgl", "--enable-unsafe-swiftshader"],
    });
    const page = await browser.newPage({ viewport: { width: 1200, height: 540 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.waitForFunction(() => typeof window.renderAvailable === "boolean");
    if (!await page.evaluate(() => window.renderAvailable)) throw new Error("The poster browser could not initialize WebGL2.");

    const files = [];
    const canvas = page.locator("canvas");
    for (let stage = 0; stage < 6; stage++) {
      await page.evaluate(index => window.renderStage(index), stage);
      const png = await canvas.screenshot({ omitBackground: true });
      await writeFile(join(evidence, "poster-" + stage + ".png"), png);
      for (const width of [600, 1200]) {
        const file = `stage-${stage}-${width}.webp`;
        const output = await sharp(png).resize({ width }).webp({ quality: 77, alphaQuality: 80, effort: 6 }).toBuffer();
        await writeFile(join(production, file), output);
        files.push({ file, bytes: output.length });
      }
    }
    if (errors.length) throw new Error(errors.join("\n"));
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const gzipBytes = gzipSync([...modules.values()].join("\n")).length;
    await writeFile(join(evidence, "posters.json"), JSON.stringify({
      browser: browser.version(), files, bytes, gzipBytes, errors,
    }, null, 2));
    console.log(`Rendered ${files.length} WebP assets (${bytes} bytes total) with ${browser.version()}.`);
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
