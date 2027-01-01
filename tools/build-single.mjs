// Builds the whole game into one HTML file that opens without a server, for the ZIP package.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const output = fileURLToPath(new URL('../dist/', import.meta.url));
const target = fileURLToPath(new URL('../dist-single/', import.meta.url));
await build({ define: { __CHECK_UPDATES__: 'false' }, build: { outDir: output, emptyOutDir: true } });

let html = await readFile(`${output}index.html`, 'utf8');
const script = html.match(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/);
const style = html.match(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/);
const manifest = JSON.parse(await readFile(`${output}assets/manifest.json`, 'utf8'));
const files = {};
for (const { file } of Object.values(manifest.models)) {
  files[file] = (await readFile(`${output}assets/${file}`)).toString('base64');
}
const data = JSON.stringify({ manifest, files }).replaceAll('<', '\\u003c');
const code = (await readFile(output + script[1], 'utf8')).replaceAll('</script', '<\\/script');
const css = await readFile(output + style[1], 'utf8');

html = html
  .replace(script[0], '')
  .replace(style[0], () => `<style>${css}</style>`)
  .replace('</body>', () => `<script type="application/json" id="embedded-assets">${data}</script>\n<script type="module">${code}</script>\n</body>`);
await mkdir(target, { recursive: true });
await writeFile(`${target}index.html`, html);
