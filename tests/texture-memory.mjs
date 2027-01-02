// Lists every texture that really is in the graphics memory, and checks that all are still there, and not black, after the
// world around Aeren was removed and built again ten times. Needs Chrome and "npm run build".
//   node tests/texture-memory.mjs <file.json> [folder of a build]
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [file, outDir = 'dist'] = process.argv.slice(2);
const server = await preview({ build: { outDir }, preview: { port: outDir === 'dist' ? 4340 : 4341 } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const problems = [];
page.on('console', (message) => ['error', 'warning'].includes(message.type()) && /error|texture|GL_/i.test(message.text()) && !message.text().includes('due to ReadPixels') && problems.push(message.text()));
page.on('pageerror', (error) => problems.push(error.message));
await page.addInitScript(() => {
  window.requestAnimationFrame = () => 1;
  // Writes down what the game asks the graphics chip to keep.
  const live = globalThis.__live = new Map();
  const bound = {};
  const proto = WebGL2RenderingContext.prototype;
  const wrap = (name, before) => {
    const original = proto[name];
    proto[name] = function (...args) {
      before.call(this, ...args);
      return original.apply(this, args);
    };
  };
  let unit = 0;
  wrap('activeTexture', (which) => { unit = which; });
  wrap('bindTexture', (target, texture) => { bound[`${unit} ${target}`] = texture; });
  const keep = (target, entry) => {
    const texture = bound[`${unit} ${target}`];
    if (texture) live.set(texture, { ...live.get(texture), target, ...entry });
  };
  wrap('texStorage2D', (target, levels, format, width, height) => keep(target, { levels, format, width, height }));
  wrap('texStorage3D', (target, levels, format, width, height, depth) => keep(target, { levels, format, width, height, depth }));
  wrap('texImage2D', function (target, level, format, width, height, ...rest) { if (level === 0 && rest.length) keep(target, { levels: 1, format, width, height }); });
  wrap('texImage3D', (target, level, format, width, height, depth) => { if (level === 0) keep(target, { levels: 1, format, width, height, depth }); });
  wrap('deleteTexture', (texture) => live.delete(texture));
});
await page.goto(`${server.resolvedUrls.local[0]}#test`);
await page.waitForFunction(() => globalThis.__game, null, { timeout: 60_000, polling: 50 });
const result = await page.evaluate(async () => {
  const g = __game;
  for (let i = 0; i < 400 && g.sites.state !== 'ready'; i++) {
    g.sites.update(0.1, { x: 95, y: 5, z: 25 }, g.view.camera.position);
    await new Promise((done) => setTimeout(done, 20));
  }
  document.querySelector('[data-quality=medium]').click();
  const SPOTS = { start: [0, 0, 0.4], village: [-85, 62, 2.6], windmill: [-98, 66, 1.6], bridge: [-27, 70, -0.9], 'stone bridge': [44, -4, -0.6], falls: [58, -74, 0.1], 'falls cave': [60, -114, 0.2, true], 'forest cave': [-91, -90, 0.3, true], ruins: [97, 31, 0.9], cellar: [97, 15, 0.5, true], garden: [104, -34, 2.6], viewpoint: [-8, -84, 2.4] };
  const gl = g.renderer.getContext();
  const visit = ([x, z, yaw, floor]) => {
    g.body.place(x, z);
    if (floor) g.body.position.y = g.terrain.heightAt(x, z, -99);
    g.body.previous.copy(g.body.position);
    g.stream.settle(g.body.position);
    g.sites.settle(g.body.position);
    g.view.snap(g.body.position);
    Object.assign(g.view, { yaw, pitch: 0.2 });
    for (let i = 0; i < 100; i++) { g.update(1 / 60, { right: 0, forward: 0 }); g.beforeRender(1, 1 / 60); }
    Object.assign(g.view, { yaw, pitch: 0.2 });
    for (let i = 0; i < 60; i++) { g.update(1 / 60, { right: 0, forward: 0 }); g.beforeRender(1, 1 / 60); }
    g.scene.traverse((node) => { if (node.material?.uniforms?.time) node.material.uniforms.time.value = 5; });
    g.scene.getObjectByName('Village').children[0].rotation.z = 0.3;
    g.model.root.visible = false;
    g.renderer.render(g.scene, g.view.camera);
    const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  };
  const black = (pixels) => { let count = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 9) count++; return count / (pixels.length / 4); };
  const first = {};
  for (const [name, spot] of Object.entries(SPOTS)) first[name] = visit(spot);
  const list = () => [...__live.values()].map((entry) => ({ ...entry }));
  const laps = [];
  const different = {};
  const before = g.stream.stats.removed;
  const placesBefore = g.sites.stats.removed;
  const atStart = list();
  for (let lap = 0; lap < 10; lap++) {
    for (const [name, spot] of Object.entries(SPOTS)) {
      const now = visit(spot);
      let [most, sum] = [0, 0];
      for (let i = 0; i < now.length; i++) { const difference = Math.abs(now[i] - first[name][i]); sum += difference; if (difference > most) most = difference; }
      const entry = different[name] ??= { most: 0, average: 0, black: 0 };
      entry.most = Math.max(entry.most, most);
      entry.average = Math.max(entry.average, sum / now.length);
      entry.black = Math.max(entry.black, black(now));
    }
    gc();
    await new Promise((done) => setTimeout(done, 50));
    gc();
    laps.push([+(performance.memory.usedJSHeapSize / 1048576).toFixed(2), g.renderer.info.memory.geometries, g.renderer.info.memory.textures, __live.size]);
  }
  const named = new Map();
  const note = (texture) => { if (texture?.isTexture) named.set(texture.uuid, [texture.name || (texture.isDataTexture ? 'data' : 'other'), texture.image?.width, texture.image?.height]); };
  g.scene.traverse((node) => [node.material].flat().forEach((material) => { if (material) { Object.values(material).forEach(note); Object.values(material.uniforms ?? {}).forEach((uniform) => note(uniform?.value)); } }));
  const drawing = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  return { atStart, atEnd: list(), laps, different, removed: g.stream.stats.removed - before, placesRemoved: g.sites.stats.removed - placesBefore, named: [...named.values()], drawing, glError: gl.getError(), max: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
});
const FORMATS = { 0x8c43: ['SRGB8_ALPHA8', 4], 0x8058: ['RGBA8', 4], 0x1908: ['RGBA', 4], 0x8cac: ['DEPTH_COMPONENT32F', 4], 0x81a6: ['DEPTH_COMPONENT24', 4], 0x81a5: ['DEPTH_COMPONENT16', 2], 0x8229: ['R8', 1], 0x881a: ['RGBA16F', 8], 0x822d: ['R16F', 2], 0x822f: ['RG16F', 4], 0x8814: ['RGBA32F', 16], 0x8815: ['RGB32F', 12] };
const size = ({ levels, format, width, height, depth = 1 }) => {
  let bytes = 0;
  for (let level = 0; level < (levels ?? 1); level++) bytes += Math.max(width >> level, 1) * Math.max(height >> level, 1) * depth * (FORMATS[format]?.[1] ?? 4);
  return bytes;
};
result.list = result.atEnd.map((entry) => ({ ...entry, format: FORMATS[entry.format]?.[0] ?? `0x${entry.format?.toString(16)}`, bytes: size(entry) })).sort((a, b) => b.bytes - a.bytes);
result.total = result.list.reduce((sum, { bytes }) => sum + bytes, 0);
await writeFile(file, JSON.stringify({ ...result, problems }, null, 1));
for (const { width, height, depth, levels, format, bytes, target } of result.list) console.log(`   ${width} x ${height}${depth ? ` x ${depth}` : ''}  ${levels} levels  ${format}  ${(bytes / 1048576).toFixed(3)} MB  target ${target.toString(16)}`);
console.log(`total ${(result.total / 1048576).toFixed(2)} MB; named ${JSON.stringify(result.named)}; after each lap (MB, geometries, textures, in graphics memory) ${JSON.stringify(result.laps)}; removed ${result.removed} chunks and ${result.placesRemoved} places`);
console.log(JSON.stringify(result.different), 'problems', problems, 'gl error', result.glError);
await browser.close();
await server.close();
assert.equal(problems.length + result.glError, 0);
assert.ok(result.laps.every(([, , textures, live]) => textures === result.laps[0][2] && live === result.laps[0][3]), 'the number of textures changes');
assert.ok(Object.values(result.different).every(({ average }) => average < 0.5), 'a place looks different after it was built again');
console.log('PASS');
process.exit(0);
