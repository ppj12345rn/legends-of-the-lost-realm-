// Compares smaller textures with the originals, one texture at a time, in pictures from close by. Needs Chrome and "npm run build".
//   node tests/textures.mjs <folder with 1024-<name>.png and 512-<name>.png> <output folder> [other size than 512]
// Both pictures of a pair come from the same page at the same moment; only the texture is exchanged between them.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [folder, output, size = '512'] = process.argv.slice(2);
const TEXTURES = ['ranger_texture', 'knight_texture', 'hexagons_medieval', 'dungeon_texture', 'forest_texture'];
await mkdir(output, { recursive: true });
const server = await preview({ preview: { port: 4330 + (+size % 97) } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const problems = [];
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('pageerror', (error) => problems.push(error.message));
await page.route('**/compare/*.png', async (route) => route.fulfill({ contentType: 'image/png', body: await readFile(`${folder}/${new URL(route.request().url()).pathname.split('/').pop()}`) }));
await page.addInitScript(() => { window.requestAnimationFrame = () => 1; });
await page.goto(`${server.resolvedUrls.local[0]}#test`);
await page.waitForFunction(() => globalThis.__game, null, { timeout: 60_000, polling: 50 });

const views = await page.evaluate(async ([names, size]) => {
  const g = __game;
  for (let i = 0; i < 400 && g.sites.state !== 'ready'; i++) {
    g.sites.update(0.1, { x: 95, y: 5, z: 25 }, g.view.camera.position);
    await new Promise((done) => setTimeout(done, 20));
  }
  g.setQuality({ shadowSize: 1024, grass: true, view: 70 });
  // As many pixels as the High setting shows, where a texture is stretched the most.
  g.renderer.setPixelRatio(2);
  const load = async (name) => createImageBitmap(await (await fetch(`compare/${name}.png`)).blob(), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const images = {};
  for (const name of names) images[name] = [await load(`1024-${name}`), await load(`${size}-${name}`)];
  const find = () => {
    const found = new Map();
    const look = (material) => { if (material?.map?.name) found.set(material.map.uuid, material.map); };
    g.scene.traverse((node) => [node.material].flat().forEach(look));
    [...g.stream.materials, ...g.sites.materials].forEach(look);
    for (const thing of [g.stream.materials, g.sites.materials].flat()) for (const uniform of Object.values(thing.uniforms ?? {})) if (uniform?.value?.isTexture && uniform.value.name) found.set(uniform.value.uuid, uniform.value);
    return [...found.values()];
  };
  const use = (name, which) => {
    for (const texture of find().filter((one) => one.name === name)) {
      texture.dispose();
      texture.image = images[name][which];
      texture.needsUpdate = true;
    }
  };
  const draw = () => {
    g.renderer.render(g.scene, g.view.camera);
    const canvas = new OffscreenCanvas(g.renderer.domElement.width, g.renderer.domElement.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(g.renderer.domElement, 0, 0);
    return [canvas, context.getImageData(0, 0, canvas.width, canvas.height).data];
  };
  const go = (x, z, floor) => {
    g.body.place(x, z);
    if (floor) g.body.position.y = g.terrain.heightAt(x, z, -99);
    g.body.previous.copy(g.body.position);
    g.stream.settle(g.body.position);
    g.sites.settle(g.body.position);
    g.view.snap(g.body.position);
    for (let i = 0; i < 60; i++) { g.update(1 / 60, { right: 0, forward: 0 }); g.beforeRender(1, 1 / 60); }
  };
  /** Looks at a point from `away` units, a little from above. Aeren only shows when it is about Aeren. */
  const look = ([x, y, z], yaw, pitch, away, aeren) => {
    const { camera } = g.view;
    camera.position.set(x + Math.sin(yaw) * Math.cos(pitch) * away, y + Math.sin(pitch) * away, z + Math.cos(yaw) * Math.cos(pitch) * away);
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld(true);
    g.model.root.visible = Boolean(aeren);
  };
  globalThis.__compare = { names, use, draw, go, look };
  g.goTo = go;
  const list = [];
  const add = (name, at, floor, target, yaw, pitch, away, aeren) => list.push({ name, at, floor, target, yaw, pitch, away, aeren });
  for (const [name, yaw, high, away] of [['face', 0.3, 1.75, 1.3], ['front', 0.5, 1.2, 2.6], ['back', 3.4, 1.2, 2.6], ['side', 1.8, 1.0, 2.2], ['legs', 0.4, 0.5, 1.3]]) add(`aeren-${name}`, [0, 0], false, [0, high, 0, 'ground'], yaw, 0.15, away, true);
  const seen = new Set();
  for (const { model, x, z, turn, size, scale } of [...g.village.BUILDINGS, ...g.village.DECORATIONS]) {
    if (seen.has(model)) continue;
    seen.add(model);
    const big = Boolean(size);
    const reach = big ? (model.includes('well') ? 3 : Math.max(size[0], size[1]) * 0.55 + 2.2) : 2.2;
    add(model, [x + Math.sin(turn) * (reach + 1), z + Math.cos(turn) * (reach + 1)], false, [x, big ? 2 : 0.5, z, 'ground'], turn + 0.25, 0.12, reach, false);
    if (big) add(`${model}-roof`, [x + Math.sin(turn) * (reach + 1), z + Math.cos(turn) * (reach + 1)], false, [x, 4.5, z, 'ground'], turn + 0.9, 0.5, reach, false);
  }
  const CAVE = { 'chest-cave': true, 'chest-falls': true, 'chest-cellar': true };
  for (const thing of g.interactions.all) {
    const { id, position, x = position?.x, z = position?.z } = thing;
    add(id, [x + 1.6, z + 1.6], CAVE[id], [x, id === 'altar' ? 4.6 : 0.8, z, CAVE[id] ? 'floor' : 'ground'], id.startsWith('chest') ? 0.2 : 0.8, 0.25, id === 'altar' ? 4 : 2, false);
  }
  const plants = new Set();
  for (let x = -130; x < 130; x += 9) {
    for (let z = -130; z < 130; z += 9) {
      for (const prop of JSON.parse(g.props(x, z))) {
        const model = prop.model ?? prop.name;
        if (plants.has(model) || Math.hypot(x, z) > 130) continue;
        plants.add(model);
        const tree = prop.kind === 'tree';
        add(`plant-${model}`, [prop.x + 3, prop.z + 3], false, [prop.x, tree ? 2.6 : 0.6, prop.z, 'ground'], 0.8, 0.15, tree ? 3.6 : 2.4, false);
      }
    }
  }
  return list;
}, [TEXTURES, size]);

const report = [];
for (const view of views) {
  const results = await page.evaluate(async ({ view: { at, floor, target, yaw, pitch, away, aeren } }) => {
    const g = __game;
    const { names, use, draw, go, look } = __compare;
    go(...at, floor);
    const [x, high, z, level] = target;
    look([x, g.terrain.heightAt(x, z, level === 'floor' ? -99 : undefined) + high, z], yaw, pitch, away, aeren);
    const base = [draw()][0];
    const url = async (canvas) => { const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text); };
    const compare = (a, b) => {
      let [sum, most, over3, over8, over16, spot] = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < a.length; i += 4) {
        const difference = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        sum += difference;
        if (difference > most) [most, spot] = [difference, i / 4];
        over3 += difference > 3;
        over8 += difference > 8;
        over16 += difference > 16;
      }
      return { mean: sum / (a.length / 4), most, spot: [spot % base[0].width, Math.floor(spot / base[0].width)], over3, over8, over16, pixels: a.length / 4 };
    };
    const again = compare(base[1], draw()[1]);
    const out = { again, black: base[1].reduce((sum, value, i, all) => (i % 4 === 0 && value + all[i + 1] + all[i + 2] < 6 ? sum + 1 : sum), 0) };
    for (const name of names) {
      use(name, 1);
      out[name] = compare(base[1], draw()[1]);
      use(name, 0);
    }
    for (const name of names) use(name, 1);
    const all = draw();
    out.all = compare(base[1], all[1]);
    for (const name of names) use(name, 0);
    return { out, before: await url(base[0]), after: await url(all[0]) };
  }, { view });
  await writeFile(`${output}/${view.name}-1024.png`, Buffer.from(results.before, 'base64'));
  await writeFile(`${output}/${view.name}-${size}.png`, Buffer.from(results.after, 'base64'));
  report.push({ name: view.name, ...results.out });
}
await writeFile(`${output}/report.json`, JSON.stringify(report, null, 1));
for (const name of [...TEXTURES, 'all', 'again']) {
  const top = report.reduce((a, b) => (b[name].over8 > a[name].over8 ? b : a));
  const most = report.reduce((a, b) => (b[name].most > a[name].most ? b : a));
  console.log(`${name}: in ${report.filter((one) => one[name].mean > 0).length} of ${report.length} pictures; largest average ${Math.max(...report.map((one) => one[name].mean)).toFixed(3)}; most pixels over 8 of 255: ${top[name].over8} (${((top[name].over8 / top[name].pixels) * 100).toFixed(3)}%) in ${top.name}; largest single pixel ${most[name].most} in ${most.name}`);
}
console.log('errors', problems.length, problems.slice(0, 3));
await browser.close();
await server.close();
process.exit(0);
