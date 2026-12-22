import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ref = path.join(root, 'reference');
const source = path.join(ref, 'src/components');
const specs = [
  ['cds', 'CDs', 'cdManifest.js', 'CD_MANIFEST', 'cds', 'cd-', 32],
  ['cameras', 'Cameras', 'manifest.js', 'CAMERAS_MANIFEST', 'cameras', 'cam-', 48],
  ['flowers', 'Flowers', 'manifest.js', 'FLOWERS_MANIFEST', 'flowers', 'flower-', 26],
  ['scraps', 'Scraps', 'manifest.js', 'SCRAPS_MANIFEST', 'scraps', 'scrap-', 22],
  ['alphabets', 'Alphabets', 'manifest.js', 'ALPHABETS_MANIFEST', 'alphabets', 'abc-', 14],
  ['christmas', 'Christmas', 'manifest.js', 'CHRISTMAS_MANIFEST', 'christmas', 'xmas-', 34],
  ['jk', 'JK', 'manifest.js', 'JK_MANIFEST', 'jk', 'jk-', 40],
  ['coffee', 'Coffee', 'manifest.js', 'COFFEE_MANIFEST', 'coffee', 'cof-', 22],
  ['songs', 'Songs', 'manifest.js', 'SONGS_MANIFEST', 'songs', 'song-', 34],
];
const pathFor = (...parts) => path.join(root, ...parts);
const parse = (pack, file, constant) => {
  const text = fs.readFileSync(path.join(source, pack, file), 'utf8');
  const context = {};
  vm.runInNewContext(`${text}\nglobalThis.result = ${constant};`, context);
  return JSON.parse(JSON.stringify(context.result));
};
const all = [];
for (const [id, label, file, constant, assetDir, prefix, width] of specs) {
  const assets = pathFor('reference', 'assets', assetDir);
  let entries = parse(id === 'cds' ? 'cds' : id, file, constant);
  if (id === 'flowers') {
    const text = fs.readFileSync(path.join(source, 'flowers/bouquets.js'), 'utf8');
    const context = { FLOWERS_MANIFEST: entries };
    vm.runInNewContext(text, context);
    entries = context.FLOWERS_MANIFEST;
  }
  const packDir = pathFor('sticker-packs', 'packs', id);
  const localDir = pathFor('apps', 'web', 'public', 'packs', id);
  fs.mkdirSync(packDir, { recursive: true }); fs.mkdirSync(localDir, { recursive: true });
  const manifestItems = entries.map(entry => {
    const imageName = path.basename(entry.src);
    const original = path.join(assets, imageName);
    if (!fs.existsSync(original)) throw new Error(`Sticker asset missing: ${original}`);
    fs.copyFileSync(original, path.join(packDir, imageName)); fs.copyFileSync(original, path.join(localDir, imageName));
    // Preserve explicit manifest `w` only so StickerTray can apply the > 2.5 tall-strip rule (w = 8) to items without one.
    const item = { ...entry, packId: id, src: `packs/${id}/${imageName}` };
    if (entry.w != null) item.width = entry.w;
    else delete item.width;
    return item;
  });
  const manifestJson = JSON.stringify({ id, label, version: 1, defaultWidth: width, items: manifestItems }, null, 2);
  fs.writeFileSync(path.join(packDir, 'manifest.json'), manifestJson);
  fs.writeFileSync(path.join(localDir, 'manifest.json'), manifestJson);
  all.push({ id, label, version: 1, count: manifestItems.length, defaultWidth: width, manifest: `packs/${id}/manifest.json` });
}
const indexJson = JSON.stringify({ packs: all }, null, 2);
fs.writeFileSync(pathFor('sticker-packs', 'index.json'), indexJson);
fs.mkdirSync(pathFor('apps', 'web', 'public', 'packs'), { recursive: true });
fs.writeFileSync(pathFor('apps', 'web', 'public', 'packs', 'index.json'), indexJson);
