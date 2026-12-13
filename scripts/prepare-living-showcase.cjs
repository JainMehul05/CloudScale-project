const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const evidence = path.resolve(process.argv[2] || 'D:/CloudScale-workspace/test-artifacts/living-infrastructure');
const production = path.resolve(__dirname, '../apps/web/public/living');
const investigation = process.env.CLOUDSCALE_LIVING_PRIVATE_EVIDENCE || path.join(evidence, 'private');
const screens = [
  ['deployment', path.join(investigation, 'failed-deployment'), 385],
  ['monitoring', path.join(evidence, 'workspace/workspace-monitoring'), 280],
  ['logs', path.join(evidence, 'workspace/workspace-logs'), 138],
  ['copilot', path.join(investigation, 'copilot'), 310],
];

async function main() {
  await Promise.all(screens.flatMap(([, capture]) => [1440, 390].map(viewport =>
    fs.access(`${capture}-${viewport}.png`))));
  await fs.mkdir(production, { recursive: true });
  for (const [name, capture, mobileTop] of screens) {
    for (const [width, height, suffix, viewport] of [[1260, 740, '', 1440], [390, 468, '-mobile', 390]]) {
      const image = sharp(`${capture}-${viewport}.png`);
      const meta = await image.metadata();
      const cropWidth = suffix ? Math.min(width, meta.width) : meta.width;
      const cropHeight = Math.min(Math.round(cropWidth * height / width), meta.height);
      await image.extract({
        left: Math.max(0, Math.floor((meta.width - cropWidth) / 2)),
        top: suffix ? Math.min(mobileTop, meta.height - cropHeight) : 0,
        width: cropWidth,
        height: cropHeight,
      }).resize(width, height, { fit: 'contain', background: '#181a15' }).webp({ quality: 84 })
        .toFile(path.join(production, `${name}${suffix}.webp`));
    }
  }
  console.log('Prepared eight CloudScale local fixture images.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
