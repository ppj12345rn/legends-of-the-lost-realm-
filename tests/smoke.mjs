// Opens the production build in an iPhone-sized Chrome window and checks that it runs.
// Needs Chrome: set CHROME_PATH if it is not at /usr/bin/google-chrome. Run "npm run build" first.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const url = process.env.GAME_URL;
const server = url ? null : await preview({ preview: { port: 4179 } });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const problems = [];
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && !message.text().includes('GPU stall') && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('response', (response) => response.status() >= 400 && problems.push(`${response.status()} ${response.url()}`));
  const target = url ?? server.resolvedUrls.local[0];

  await page.goto(target);
  await page.waitForFunction(() => /FPS/.test(document.getElementById('status').textContent), null, { timeout: 30_000 });
  await mkdir('test-output', { recursive: true });
  await page.screenshot({ path: 'test-output/landscape.png' });
  console.log(await page.locator('#status').textContent());
  assert.ok(await page.locator('#loading').isHidden());

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  const size = await page.evaluate(() => { const c = document.getElementById('game'); return [c.width / c.height, innerWidth / innerHeight]; });
  assert.ok(Math.abs(size[0] - size[1]) < 0.01, `canvas ${size[0]} does not match screen ${size[1]}`);
  assert.ok(await page.locator('#rotate').isVisible(), 'no rotate notice');
  await page.locator('#rotate-skip').tap();
  assert.ok(await page.locator('#rotate').isHidden());
  assert.deepEqual(problems, []);

  // An old copy of the page opens the new release once, and never keeps reloading.
  let loads = 0;
  page.on('load', () => loads++);
  await page.route('**/version.json*', (route) => route.fulfill({ json: { build: 'newer' } }));
  await page.goto(target);
  await page.waitForURL(/build=newer/);
  await page.waitForFunction(() => /FPS/.test(document.getElementById('status').textContent), null, { timeout: 30_000 });
  assert.ok(loads <= 2, `loaded ${loads} times`);
  // Without an answer the game still starts.
  await page.route('**/version.json*', (route) => route.abort());
  await page.goto(target);
  await page.waitForFunction(() => /FPS/.test(document.getElementById('status').textContent), null, { timeout: 30_000 });

  // A missing model must show the error screen, not a blank page.
  await page.route('**/forest.glb*', (route) => route.abort());
  await page.reload();
  await page.locator('#error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#error-text').textContent(), /forest\.glb/);
  console.log('Smoke test passed');
} finally {
  await browser.close();
  await server?.close();
}
