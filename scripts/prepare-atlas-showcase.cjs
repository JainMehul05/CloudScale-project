const { mkdir } = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const evidence = path.resolve(process.argv[2] || 'D:/CloudScale-workspace/test-artifacts/third-frontend');
const production = path.resolve(__dirname, '../apps/web/public/atlas');
const captures = [
  ['deployment', 'private/failed-deployment', 385],
  ['monitoring', 'workspace/workspace-monitoring', 287],
  ['copilot', 'private/copilot', 319],
];

async function main() {
  await mkdir(production, { recursive: true });
  for (const [name, source, mobileTop] of captures) {
    for (const [width, height, suffix] of [[1260, 740, ''], [390, 468, '-mobile']]) {
      const input = path.join(evidence, source + (suffix ? '-390.png' : '-1440.png'));
      const image = sharp(input);
      const meta = await image.metadata();
      const cropWidth = suffix ? Math.min(width, meta.width) : meta.width;
      const cropHeight = Math.min(Math.round(cropWidth * height / width), meta.height);
      await image.extract({
        left: Math.max(0, Math.floor((meta.width - cropWidth) / 2)),
        top: suffix ? Math.min(mobileTop, meta.height - cropHeight) : 0, width: cropWidth, height: cropHeight,
      }).resize(width, height, { fit: 'contain', background: '#0b121d' }).webp({ quality: 84 })
        .toFile(path.join(production, name + suffix + '.webp'));
    }
  }
  console.log('Published six optimized fixture captures to the Atlas asset directory.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
