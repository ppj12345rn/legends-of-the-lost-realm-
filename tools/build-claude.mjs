// Builds the game for a Claude artifact page, which cannot serve GLB files:
// the models are stored as base64 text and the manifest says so.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const output = fileURLToPath(new URL('../dist-claude/', import.meta.url));
await build({ define: { __CHECK_UPDATES__: 'false' }, build: { outDir: output, emptyOutDir: true } });

const assets = `${output}assets/`;
const manifest = JSON.parse(await readFile(`${assets}manifest.json`, 'utf8'));
for (const model of Object.values(manifest.models)) {
  const data = (await readFile(assets + model.file)).toString('base64');
  await rm(assets + model.file);
  model.file = model.file.replace(/\.glb$/, '.json');
  model.encoding = 'base64';
  await writeFile(assets + model.file, JSON.stringify({ data }));
}
await writeFile(`${assets}manifest.json`, JSON.stringify(manifest));
