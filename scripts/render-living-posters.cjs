const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const { join, resolve } = require("node:path");
const sharp = require("sharp");
const ts = require("typescript");

const root = resolve(__dirname, "..");
const studio = process.env.CLOUDSCALE_STUDIO_TOOLS || "D:/Codex-Creative-Studio/tools";
const { chromium } = require(join(studio, "node_modules/playwright"));
const evidence = resolve(process.env.CLOUDSCALE_LIVING_GRAPHICS_EVIDENCE || "D:/CloudScale-workspace/test-artifacts/living-infrastructure/graphics");
const production = join(root, "apps/web/public/living");
const source = join(root, "apps/web/src/components/third");

const markup = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Living Infrastructure posters</title>
<style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>
<script type="module">
import { infrastructureRenderer, writeStageWeights } from './infrastructure-renderer.js';
const canvas = document.querySelector('canvas');
const renderer = infrastructureRenderer(canvas, { look: 'living' });
const weights = new Float32Array(6);
window.renderAvailable = Boolean(renderer);
window.renderChapter = index => {
  writeStageWeights(index, weights);
  renderer.resize(innerWidth, innerHeight, 1, false);
  renderer.draw({ stages: weights, pointerX: 0, pointerY: 0, time: 0.58, aspect: innerWidth / innerHeight });
};
</script></html>`;

async function main() {
  await mkdir(evidence, { recursive: true });
  await mkdir(production, { recursive: true });
  const modules = new Map();
  for (const name of ["infrastructure-shaders", "infrastructure-geometry", "infrastructure-renderer"]) {
    const input = await readFile(join(source, `${name}.ts`), "utf8");
    const { outputText } = ts.transpileModule(input, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    modules.set(`/${name}.js`, outputText.replace(/from "(\.\/[\w-]+)";/g, 'from "$1.js";'));
  }

  const server = createServer((request, response) => {
    const module = modules.get(request.url);
    if (module) response.writeHead(200, { "Content-Type": "text/javascript" }).end(module);
    else response.writeHead(200, { "Content-Type": "text/html" }).end(markup);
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
    const files = [];
    const errors = [];
    for (const viewport of [{ width: 1200, height: 850 }, { width: 600, height: 610 }]) {
      const page = await browser.newPage({ viewport });
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.waitForFunction(() => typeof window.renderAvailable === "boolean");
      if (!await page.evaluate(() => window.renderAvailable)) throw new Error("The poster browser could not initialize WebGL2.");
      const canvas = page.locator("canvas");
      for (let index = 0; index < 6; index++) {
        await page.evaluate(chapter => window.renderChapter(chapter), index);
        const image = await canvas.screenshot({ omitBackground: true });
        const name = `stage-${index}-${viewport.width}`;
        const webp = await sharp(image).webp({ quality: 79, alphaQuality: 84, effort: 6 }).toBuffer();
        const meta = await sharp(webp).metadata();
        if (!meta.hasAlpha || meta.width !== viewport.width || meta.height !== viewport.height) {
          throw new Error(`Poster geometry or alpha is invalid for ${name}.`);
        }
        await writeFile(join(evidence, `poster-${name}.png`), image);
        await writeFile(join(production, `${name}.webp`), webp);
        files.push({ file: `${name}.webp`, ...viewport, bytes: webp.length });
      }
      await page.close();
    }
    if (errors.length) throw new Error(errors.join("\n"));
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    await writeFile(join(evidence, "living-posters.json"), JSON.stringify({ browser: browser.version(), files, bytes, errors }, null, 2));
    console.log(`Rendered ${files.length} transparent posters (${bytes} bytes total).`);
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
