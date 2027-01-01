// Plays the production build in Chrome at iPhone size with real multi-touch input.
// Run "npm run build" first. Pictures go to test-output.
// "touch", "world", "water", "village", "places" or "objects" as an argument runs only that part, so all can run at the same time.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const OUTPUT = 'test-output';
const part = process.argv[2] ?? 'all';
const only = process.argv[3];
const server = await preview({ preview: { port: { world: 4192, water: 4193, village: 4194, places: 4195, objects: 4196 }[part] ?? 4182 } });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 750, height: 324 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const touch = await page.context().newCDPSession(page);
const problems = [];
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('pageerror', (error) => problems.push(error.message));

let failed = 0;
let section = 'touch';
async function check(name, run) {
  if (part !== 'all' && part !== section && section !== 'end') return;
  if (only && !name.includes(only)) return;
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}  ${error.message.split('\n').slice(0, 4).join(' ')}`);
  }
}

/** Fingers as { id: [x, y] }. Sends the change from the previous set, like a phone does. */
const touches = (type, fingers) =>
  touch.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, [x, y]]) => ({ id: Number(id), x, y })) });
const wait = (ms) => page.waitForTimeout(ms);
const read = () =>
  page.evaluate(() => {
    const { body, model, view, controls } = __game;
    return { x: body.position.x, y: body.position.y, z: body.position.z, speed: body.speed, jumps: body.jumps, grounded: body.grounded, state: model.state, yaw: view.yaw, pitch: view.pitch, distance: view.distance, move: { ...controls.move } };
  });
const reset = (x = 0, z = 0) => page.evaluate(([px, pz]) => { __game.controls.releaseAll(); __game.body.place(px, pz); }, [x, z]);

await mkdir(OUTPUT, { recursive: true });
await page.goto(`${server.resolvedUrls.local[0]}#test`);
await page.waitForFunction(() => globalThis.__game, null, { timeout: 40_000 });
await wait(500);

const STICK = [110, 220];
const JUMP = await page.locator('#jump').evaluate((button) => {
  const box = button.getBoundingClientRect();
  return [box.x + box.width / 2, box.y + box.height / 2];
});

await check('a light push walks', async () => {
  await reset();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 30] });
  await wait(900);
  const state = await read();
  await touches('touchEnd', {});
  assert.equal(state.state, 'Walking_A');
  assert.ok(state.speed > 0.8 && state.speed < 1.8, `speed ${state.speed}`);
  return `${state.speed.toFixed(2)} units per second`;
});

await check('a full push runs, away from the camera', async () => {
  await reset();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await wait(900);
  const state = await read();
  await page.screenshot({ path: `${OUTPUT}/running.png` });
  await touches('touchEnd', {});
  assert.equal(state.state, 'Running_A');
  assert.ok(Math.abs(state.speed - 4.6) < 0.1, `speed ${state.speed}`);
  assert.ok(state.z > 1 && Math.abs(state.x) < 0.3, `moved to ${state.x}, ${state.z}`);
  await wait(500);
  assert.equal((await read()).state, 'Idle_A');
});

await check('dragging the right side turns the camera only', async () => {
  await reset();
  const before = await read();
  await touches('touchStart', { 1: [480, 120] });
  await touches('touchMove', { 1: [560, 150] });
  const after = await read();
  await touches('touchEnd', {});
  assert.ok(Math.abs(after.yaw - before.yaw) > 0.3 && after.pitch > before.pitch);
  assert.equal(after.speed, 0);
});

await check('the camera turns a full circle', async () => {
  const start = (await read()).yaw;
  for (let i = 0; i < 4; i++) {
    await touches('touchStart', { 1: [400, 100] });
    await touches('touchMove', { 1: [680, 100] });
    await touches('touchEnd', {});
  }
  assert.ok(Math.abs((await read()).yaw - start) > Math.PI * 2);
});

await check('pinching zooms in and out', async () => {
  await touches('touchStart', { 1: [500, 120] });
  await touches('touchStart', { 1: [500, 120], 2: [560, 120] });
  await touches('touchMove', { 1: [440, 120], 2: [640, 120] });
  await touches('touchEnd', {});
  await wait(600);
  const near = (await read()).distance;
  await touches('touchStart', { 1: [400, 120] });
  await touches('touchStart', { 1: [400, 120], 2: [660, 120] });
  await touches('touchMove', { 1: [500, 120], 2: [540, 120] });
  await touches('touchEnd', {});
  await wait(900);
  const far = (await read()).distance;
  assert.ok(near < 3.2 && far > 8, `${near} to ${far}`);
  return `${near.toFixed(1)} to ${far.toFixed(1)} units`;
});

await check('lifting one pinch finger does not jolt the camera', async () => {
  await touches('touchStart', { 1: [420, 120] });
  await touches('touchStart', { 1: [420, 120], 2: [600, 120] });
  await touches('touchMove', { 1: [430, 125], 2: [590, 120] });
  await wait(150);
  const before = (await read()).yaw;
  // Lifts only the first finger.
  await touches('touchEnd', { 1: [430, 125] });
  await touches('touchMove', { 2: [592, 120] });
  await wait(150);
  const after = (await read()).yaw;
  await touches('touchEnd', {});
  assert.ok(Math.abs(after - before) < 0.03, `turned ${after - before}`);
  assert.notEqual(after, before);
});

await check('joystick, camera and Jump work at the same time', async () => {
  await reset();
  const before = await read();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await touches('touchStart', { 1: [STICK[0], STICK[1] - 70], 2: [450, 100] });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70], 2: [500, 100] });
  await touches('touchStart', { 1: [STICK[0], STICK[1] - 70], 2: [500, 100], 3: JUMP });
  await wait(180);
  const during = await read();
  await touches('touchEnd', {});
  assert.equal(during.jumps, before.jumps + 1);
  assert.ok(!during.grounded && during.speed > 2 && during.yaw !== before.yaw);
  assert.equal(during.distance.toFixed(2), before.distance.toFixed(2), 'the joystick finger counted as a pinch');
});

await check('the joystick keeps working when the thumb slides to the right side', async () => {
  await reset();
  const { yaw } = await read();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [520, 220] });
  await wait(400);
  const state = await read();
  await touches('touchEnd', {});
  assert.ok(state.speed > 3 && state.yaw === yaw);
});

await check('a cancelled touch stops Aeren', async () => {
  await reset();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await wait(400);
  await touches('touchCancel', {});
  await wait(500);
  const state = await read();
  assert.deepEqual([state.speed, state.move.right, state.move.forward], [0, 0, 0]);
});

await check('leaving the page releases every input', async () => {
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await page.evaluate(() => dispatchEvent(new Event('blur')));
  await wait(500);
  const state = await read();
  await touches('touchEnd', {});
  assert.equal(state.speed, 0);
});

await check('the page does not scroll or zoom', async () => {
  await touches('touchStart', { 1: [400, 250] });
  await touches('touchMove', { 1: [400, 20] });
  await touches('touchEnd', {});
  assert.deepEqual(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale]), [0, 0, 1]);
});

await check('rotating the phone releases input and fits the screen', async () => {
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await page.setViewportSize({ width: 390, height: 700 });
  await wait(700);
  const aspect = await page.evaluate(() => [__game.view.camera.aspect, innerWidth / innerHeight, __game.body.speed]);
  await touches('touchEnd', {});
  await page.setViewportSize({ width: 750, height: 324 });
  await wait(300);
  assert.ok(Math.abs(aspect[0] - aspect[1]) < 0.02);
  assert.equal(aspect[2], 0);
});

await check('settings change sensitivity and graphics', async () => {
  const turn = async () => {
    const { yaw } = await read();
    await touches('touchStart', { 1: [420, 110] });
    await touches('touchMove', { 1: [520, 110] });
    await wait(150);
    await touches('touchEnd', {});
    return Math.abs((await read()).yaw - yaw);
  };
  const normal = await turn();
  await page.locator('#settings-open').tap();
  await page.screenshot({ path: `${OUTPUT}/settings.png` });
  await page.locator('#sensitivity').fill('200');
  const graphics = {};
  for (const level of ['low', 'high', 'medium']) {
    await page.locator(`[data-quality=${level}]`).tap();
    await wait(700);
    graphics[level] = await page.evaluate(() => [document.getElementById('game').width, __game.renderer.info.render.triangles]);
  }
  await page.locator('#settings-close').tap();
  const fast = await turn();
  assert.ok(Math.abs(fast / normal - 2) < 0.1, `turned ${normal} and ${fast}`);
  assert.deepEqual([graphics.low[0], graphics.medium[0], graphics.high[0]], [750, 1125, 1500]);
  assert.ok(graphics.low[1] < graphics.medium[1] * 0.7);
  return `${Math.round(graphics.low[1] / 1000)}k triangles on Low, ${Math.round(graphics.medium[1] / 1000)}k on Medium`;
});

await check('the game stops in the background and continues afterwards', async () => {
  const setHidden = (hidden) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const frame = () => page.evaluate(() => __game.renderer.info.render.frame);
  await setHidden(true);
  const before = await frame();
  await wait(500);
  assert.equal(await frame(), before);
  await setHidden(false);
  await wait(500);
  assert.ok((await frame()) > before);
});

await check('lost graphics memory is restored', async () => {
  await page.evaluate(() => {
    const extension = __game.renderer.getContext().getExtension('WEBGL_lose_context');
    extension.loseContext();
    setTimeout(() => extension.restoreContext(), 600);
  });
  await wait(300);
  assert.ok(await page.locator('#notice').isVisible());
  await wait(1500);
  assert.ok(await page.locator('#notice').isHidden());
  const image = await page.screenshot({ path: `${OUTPUT}/restored.png` });
  assert.ok(image.length > 100_000, 'the picture is nearly empty');
});

await check('with real touches, a house stops Aeren and the camera still turns', async () => {
  const goal = await page.evaluate(() => {
    const { body, view, village, stream, controls } = __game;
    controls.releaseAll();
    const house = village.BUILDINGS.find(({ model }) => model === 'building_home_A_blue');
    const direction = { x: 0, z: 0 };
    view.toWorld(0, 1, direction);
    body.place(house.x - direction.x * 7, house.z - direction.z * 7);
    stream.settle(body.position);
    view.snap(body.position);
    return { x: house.x, z: house.z };
  });
  await wait(300);
  const before = await read();
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70] });
  await wait(1800);
  const stopped = await read();
  await touches('touchStart', { 1: [STICK[0], STICK[1] - 70], 2: [520, 120] });
  await touches('touchMove', { 1: [STICK[0], STICK[1] - 70], 2: [600, 120] });
  await wait(300);
  const turned = await read();
  await page.screenshot({ path: `${OUTPUT}/village.png` });
  await touches('touchEnd', {});
  const distance = (state) => Math.hypot(state.x - goal.x, state.z - goal.z);
  assert.ok(distance(before) > 6.5 && distance(stopped) < 5.5 && distance(stopped) > 2, `${distance(before)} then ${distance(stopped)}`);
  assert.ok(Math.abs(turned.yaw - stopped.yaw) > 0.2, 'the camera did not turn');
  return `stopped ${distance(stopped).toFixed(1)} units from the middle of the house`;
});

// From here the tests step the game directly, which is exact and much faster than real time.
section = 'world';
// The gate of the ruins starts closed. Part "objects" tests it. Until then the way is open, as the roads need it.
await page.evaluate(() => { __game.interactions.get('lever').act(); __game.gate.update(5, __game.body.position); });
await page.evaluate(() => {
  __game.loop.stop();
  const STEP = 1 / 60;
  const { body, model } = __game;
  __game.run = (seconds, x, z, onStep = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      body.update(STEP, x, z);
      model.update(STEP, body);
      onStep(i);
    }
  };
  __game.random = ((seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(42);
});

await check('20 minutes of random running and jumping never breaks collision', async () => {
  const result = await page.evaluate(() => {
    const { body, collision, random, stream } = __game;
    let stuck = 0;
    let { rescues } = body;
    const worst = { under: 0, inside: 0, leap: 0 };
    for (let walk = 0; walk < 300; walk++) {
      // Half in the Phase 1 clearing, half anywhere in the new world.
      const reach = walk % 2 ? 20 : 118;
      body.place((random() * 2 - 1) * reach, (random() * 2 - 1) * reach);
      stream.settle(body.position);
      collision.resolve(body.position, 0.38);
      for (let leg = 0; leg < 4; leg++) {
        const turn = random() * 7;
        __game.run(1, Math.cos(turn), Math.sin(turn), () => {
          if (random() < 0.03) body.requestJump();
          const { x, y, z } = body.position;
          const under = collision.groundAt(x, z, y) - y;
          if (under > worst.under) [worst.under, worst.underAt] = [under, `${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}, grounded ${body.grounded}, before ${body.previous.toArray().map((value) => value.toFixed(2))}`];
          const before = { x, y, z };
          collision.resolve(before, 0.38);
          if (body.rescues !== rescues) stream.settle(body.position);
          // Stepping off a ledge eases Aeren out over a few steps. Staying inside longer is a failure.
          const inside = Math.hypot(before.x - x, before.z - z) > 0.02;
          stuck = body.grounded && inside ? stuck + 1 : 0;
          if (stuck > worst.inside) [worst.inside, worst.insideAt] = [stuck, `${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`];
          if (body.rescues === rescues) worst.leap = Math.max(worst.leap, Math.hypot(x - body.previous.x, z - body.previous.z));
          rescues = body.rescues;
        });
      }
    }
    return worst;
  });
  assert.ok(result.under < 0.01, `sank ${result.under.toFixed(2)} at ${result.underAt}`);
  assert.ok(result.inside <= 6, `inside an obstacle for ${result.inside} steps at ${result.insideAt}`);
  assert.ok(result.leap < 0.25, JSON.stringify(result));
  return `longest overlap ${result.inside} steps of 1/60 s`;
});

await check('the edge of the world cannot be crossed', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, map } = __game;
    let furthest = -99;
    let highest = 0;
    let rescued = 0;
    for (let i = 0; i < 96; i++) {
      const angle = (i / 96) * Math.PI * 2;
      const [x, z] = [Math.cos(angle), Math.sin(angle)];
      let start = 90;
      while (map.naturalRim(x * (start + 1), z * (start + 1)) < -8) start++;
      body.place(x * start, z * start);
      const from = body.position.y;
      const before = body.rescues;
      for (let second = 0; second < 7 && body.rescues === before; second++) {
        stream.settle(body.position);
        __game.run(1, x, z, (step) => step % 40 === 0 && body.requestJump());
        if (body.rescues === before) {
          furthest = Math.max(furthest, map.rimDistance(body.position.x, body.position.z));
          if (body.grounded) highest = Math.max(highest, body.position.y - from);
        }
      }
      rescued += body.rescues - before;
      if (body.rescues > before && map.naturalRim(body.position.x, body.position.z) > 2) return { furthest: 99, rescued };
    }
    return { furthest, highest, rescued };
  });
  assert.ok(result.furthest < 9.5, `got ${result.furthest} past the rim`);
  assert.ok(result.highest < 6.5, `climbed ${result.highest}`);
  assert.ok(result.rescued > 10, `only ${result.rescued} falls into the gorge were rescued`);
  return `96 directions; furthest ${result.furthest.toFixed(1)} past the rim, hidden stop at 10, highest climb ${result.highest.toFixed(1)}; ${result.rescued} falls into the gorge returned to safe ground`;
});

await check('every road can be walked from end to end', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, map } = __game;
    const times = {};
    for (const [name, points] of Object.entries(map.roadPoints)) {
      for (const way of [points, [...points].reverse()]) {
        body.place(way[0].x, way[0].z);
        stream.settle(body.position);
        let steps = 0;
        for (const point of way) {
          for (;;) {
            const [dx, dz] = [point.x - body.position.x, point.z - body.position.z];
            const distance = Math.hypot(dx, dz);
            if (distance < 1) break;
            __game.run(1 / 60, dx / distance, dz / distance);
            stream.update(body.position);
            if (++steps > 6000) return { stuck: `${name} at ${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}` };
          }
        }
        times[name] = Math.round(steps / 60);
      }
    }
    return { times };
  });
  assert.ok(!result.stuck, `stuck on ${result.stuck}`);
  return `seconds at a run: ${JSON.stringify(result.times)}`;
});

await check('the world loads ahead of the player and leaves nothing behind', async () => {
  const lap = () => page.evaluate(() => {
    const { body, stream, collision, map, renderer, scene, view } = __game;
    const names = ['ruins', 'loop', 'grove', 'village'];
    const way = names.flatMap((name) => (name === 'ruins' ? map.roadPoints[name] : [...map.roadPoints[name]].reverse()));
    const most = { chunks: 0, geometries: 0, late: 0 };
    stream.stats.slowest = 0;
    body.place(way[0].x, way[0].z);
    stream.settle(body.position);
    for (const point of way) {
      for (let guard = 0; guard < 900; guard++) {
        const [dx, dz] = [point.x - body.position.x, point.z - body.position.z];
        const distance = Math.hypot(dx, dz);
        if (distance < 1) break;
        // 30 frames a second, the slowest speed that is acceptable.
        __game.run(2 / 60, dx / distance, dz / distance);
        stream.update(body.position);
        if (!stream.isReady(body.position, 12)) most.late++;
        if (guard % 15 === 0) {
          view.update(0.5, body.position);
          renderer.render(scene, view.camera);
        }
        most.chunks = Math.max(most.chunks, stream.size);
        most.geometries = Math.max(most.geometries, renderer.info.memory.geometries);
      }
    }
    body.place(0, 0);
    stream.settle(body.position);
    renderer.render(scene, view.camera);
    return { ...most, slowest: stream.stats.slowest, left: renderer.info.memory.geometries, groups: collision.size, size: stream.size };
  });
  const heap = async () => {
    await touch.send('HeapProfiler.collectGarbage');
    return (await touch.send('Runtime.getHeapUsage')).usedSize / 1e6;
  };
  const first = await lap();
  const heapFirst = await heap();
  const second = await lap();
  const third = await lap();
  const heapLast = await heap();
  const text = `3 laps: at most ${third.chunks} of 256 chunks, ${third.geometries} geometries; after each lap ${first.left}, ${second.left}, ${third.left}; memory ${heapFirst.toFixed(1)} then ${heapLast.toFixed(1)} MB; slowest piece ${third.slowest.toFixed(0)} ms`;
  assert.equal(first.late + second.late + third.late, 0, 'the ground ahead was missing');
  assert.ok(third.left <= first.left + 2 && third.groups === first.groups && third.size === first.size, text);
  assert.ok(heapLast < heapFirst + 2, text);
  assert.ok(third.slowest < 40, text);
  return text;
});

await check('a jump rises about 1.6 units, and cannot be repeated in the air', async () => {
  const jump = await page.evaluate(() => {
    const { body } = __game;
    body.place(0, 0);
    const from = body.position.y;
    const jumps = body.jumps;
    let top = 0;
    let air = 0;
    body.requestJump();
    __game.run(1.5, 0, 0, (i) => {
      if (i === 20) body.requestJump();
      top = Math.max(top, body.position.y - from);
      if (!body.grounded) air++;
    });
    return { top, air: air / 60, count: body.jumps - jumps };
  });
  assert.ok(jump.top > 1.4 && jump.top < 1.8, `height ${jump.top}`);
  assert.equal(jump.count, 1);
  return `${jump.top.toFixed(2)} units, ${jump.air.toFixed(2)} s in the air`;
});

await check('the camera stays above ground and out of trees and rocks', async () => {
  const result = await page.evaluate(async () => {
    const { body, view, collision, random, stream } = __game;
    let low = 1;
    let blocked = 0;
    for (let i = 0; i < 3000; i++) {
      if (i % 10 === 0) {
        const reach = i % 20 ? 20 : 115;
        body.place((random() * 2 - 1) * reach, (random() * 2 - 1) * reach);
        stream.settle(body.position);
        collision.resolve(body.position, 0.38);
        body.position.y = collision.groundAt(body.position.x, body.position.z, body.position.y);
        for (let settle = 0; settle < 90; settle++) view.update(1 / 30, body.position);
      }
      view.rotate((random() - 0.5) * 2, (random() - 0.5) * 1.2);
      view.update(1 / 30, body.position);
      const eye = view.camera.position;
      low = Math.min(low, eye.y - collision.groundAt(eye.x, eye.z, -Infinity));
      const head = { x: body.position.x, y: body.position.y + 1.5, z: body.position.z };
      if (collision.clearFraction(head, eye) < 0.98) blocked++;
    }
    return { low, blocked };
  });
  assert.ok(result.low > 0.3, `lowest ${result.low}`);
  assert.ok(result.blocked <= 30, `view blocked ${result.blocked} of 3000 times`);
  return `view blocked ${result.blocked} of 3000 times`;
});

await check('animations follow the movement in the right order', async () => {
  const order = await page.evaluate(() => {
    const { body, model } = __game;
    const seen = [];
    const note = () => seen.at(-1) !== model.state && seen.push(model.state);
    body.place(0, 0);
    __game.run(0.5, 0, 0, note);
    __game.run(1, 0.5, 0.2, note);
    __game.run(1, 1, 0.2, note);
    __game.run(0.6, 0, 0, note);
    body.requestJump();
    __game.run(2, 0, 0, note);
    return seen;
  });
  assert.deepEqual(order, ['Idle_A', 'Walking_A', 'Running_A', 'Walking_A', 'Idle_A', 'Jump_Start', 'Jump_Idle', 'Jump_Land', 'Idle_A'].filter((state, i) => !(i === 3 && order[3] === 'Idle_A')));
});

await check('feet do not slide, and poses never snap', async () => {
  const result = await page.evaluate(() => {
    const { body, model } = __game;
    const bones = [];
    model.root.traverse((node) => node.isBone && bones.push(node));
    const toes = bones.filter((bone) => bone.name.startsWith('toes'));
    const Vector = body.position.constructor;
    const spot = (bone) => bone.getWorldPosition(new Vector());

    function slide(push) {
      body.place(-6, 6.5);
      body.facing = Math.PI / 2;
      __game.run(1, push, 0);
      const moves = [];
      let last = null;
      __game.run(1.2, push, 0, () => {
        model.place(body, 1);
        model.root.updateMatrixWorld(true);
        const now = toes.map((bone) => spot(bone));
        if (last) {
          const low = now[0].y < now[1].y ? 0 : 1;
          moves.push((now[low].x - last[low].x) * 60);
        }
        last = now;
      });
      moves.sort((a, b) => a - b);
      return moves[Math.floor(moves.length / 2)] / body.speed;
    }

    let snap = 0;
    let snapAt = '';
    let previous = null;
    const watch = () => {
      const now = bones.map((bone) => bone.quaternion.clone());
      if (previous) now.forEach((q, i) => {
        const turn = (q.angleTo(previous[i]) * 180) / Math.PI;
        if (turn > snap) [snap, snapAt] = [turn, `${bones[i].name} in ${model.state}, ${body.speed.toFixed(1)}`];
      });
      previous = now;
    };
    const walk = slide(0.6);
    const run = slide(1);
    body.place(0, 0);
    __game.run(0.5, 0, 0, watch);
    for (const [seconds, x, z, jump] of [[0.6, 0.5, 0], [0.6, 1, 0], [0.4, -1, 0], [0.3, 0, 0], [1.4, 0, 0, 1], [0.5, 0, 1], [1.2, 0, 1, 1], [0.6, 0, 0], [0.2, 0, 0, 1], [1.5, 0, 0]]) {
      if (jump) body.requestJump();
      __game.run(seconds, x, z, watch);
    }
    return { walk, run, snap, snapAt };
  });
  // KayKit's own walk swings the lower leg 30 degrees per step at normal speed, and it plays up to twice as fast.
  const text = `slide ${(result.walk * 100).toFixed(0)}% walking, ${(result.run * 100).toFixed(0)}% running; largest turn in one step ${result.snap.toFixed(0)} degrees, ${result.snapAt}`;
  assert.ok(Math.abs(result.walk) < 0.2 && Math.abs(result.run) < 0.2 && result.snap < 60, text);
  return text;
});

/** Draws 144 views from every spot, always the same ones, and fails when one is too heavy. */
async function checkBudget(spots) {
  const worst = await page.evaluate((list) => {
    const { body, view, renderer, scene, stream, sites, model } = __game;
    const most = { calls: 0, triangles: 0, over: 0 };
    // The number of draw calls does not depend on the size of the picture.
    const ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(0.1);
    for (const [x, z, y] of list) {
      body.place(x, z);
      if (y !== undefined) body.position.y = y;
      body.previous.copy(body.position);
      stream.settle(body.position);
      sites.settle(body.position);
      view.snap(body.position);
      model.place(body, 1);
      for (const distance of [6, 10]) {
        view.zoom(distance / view.distance);
        for (const pitch of [0.05, 0.3]) {
          for (let turn = 0; turn < 36; turn++) {
            Object.assign(view, { yaw: (turn * Math.PI) / 18, pitch });
            for (let k = 0; k < (turn ? 4 : 40); k++) view.update(1 / 30, body.position);
            __game.beforeRender(1, 0);
            renderer.render(scene, view.camera);
            const { calls, triangles } = renderer.info.render;
            if (calls > 100) most.over++;
            if (calls > most.calls) [most.calls, most.busiest] = [calls, `${x.toFixed(0)}, ${z.toFixed(0)}, yaw ${turn * 10}°, distance ${distance}`];
            if (triangles > most.triangles) [most.triangles, most.where] = [triangles, `${x.toFixed(0)}, ${z.toFixed(0)}`];
          }
        }
      }
      // Waits for the drawing. Otherwise it piles up, and the page does not answer for a long time afterwards.
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    renderer.setPixelRatio(ratio);
    return most;
  }, spots);
  const text = `${worst.calls} draw calls, ${Math.round(worst.triangles / 1000)}k triangles at most, in ${spots.length * 144} views, ${worst.over} of them over 100 calls; heaviest at ${worst.where}, most calls at ${worst.busiest}`;
  assert.ok(worst.calls <= 100 && worst.triangles <= 150_000, text);
  return text;
}

await check('the scene stays within the drawing budget', async () => {
  const roads = await page.evaluate(() => Object.values(__game.map.roadPoints).flatMap((points) => [points[10], points[20], points[30], points[40]].map(({ x, z }) => [x, z])));
  return checkBudget([[0, 0], [10, 10], [-15, -12], ...roads, [-118, 0], [-110, -50], [115, 60], [-60, 115]]);
});

section = 'water';

/** Walks straight between two spots given beside a bridge: `s` along it, `side` across it. */
await page.evaluate(() => {
  __game.beside = ({ x, z, turn }, s, side) => ({ x: x + Math.cos(turn) * s + Math.sin(turn) * side, z: z - Math.sin(turn) * s + Math.cos(turn) * side });
  __game.standAt = ({ x, z }, feet = Infinity) => {
    const { body, stream, collision, heightAt } = __game;
    body.place(x, z);
    stream.settle(body.position);
    body.position.y = collision.groundAt(x, z, Math.min(feet, heightAt(x, z) + 6));
    body.previous.copy(body.position);
  };
});

await check('both bridges can be crossed in both directions, dry', async () => {
  const result = await page.evaluate(() => {
    const { body, map, beside, standAt } = __game;
    const report = {};
    for (const [name, bridge] of Object.entries(map.CROSSINGS)) {
      for (const way of [-1, 1]) {
        for (const lane of [-0.8, 0, 0.8]) {
          standAt(beside(bridge, way * 17, lane));
          const goal = beside(bridge, -way * 17, lane);
          const { rescues } = body;
          let [wet, top] = [0, -99];
          for (let i = 0; i < 900; i++) {
            const [dx, dz] = [goal.x - body.position.x, goal.z - body.position.z];
            const distance = Math.hypot(dx, dz);
            if (distance < 0.5) break;
            __game.run(1 / 60, dx / distance, dz / distance);
            wet = Math.max(wet, body.depth);
            top = Math.max(top, body.position.y - bridge.level);
          }
          const left = Math.hypot(goal.x - body.position.x, goal.z - body.position.z);
          if (left > 0.6 || wet > 0 || body.rescues !== rescues) return { failed: `${name}, way ${way}, lane ${lane}: ${left.toFixed(1)} left, depth ${wet.toFixed(2)}` };
          report[name] = top;
        }
      }
    }
    return report;
  });
  assert.ok(!result.failed, result.failed);
  return `decks ${result.stone.toFixed(1)} and ${result.wood.toFixed(1)} units above the water`;
});

await check('railings hold, and the wooden bridge can be walked under', async () => {
  const result = await page.evaluate(() => {
    const { body, map, beside, standAt } = __game;
    for (const [name, bridge] of Object.entries(map.CROSSINGS)) {
      for (const s of [-6, -3, 0, 3, 6]) {
        for (const way of [-1, 1]) {
          standAt(beside(bridge, s, 0));
          const end = beside(bridge, s, way);
          const start = beside(bridge, s, 0);
          __game.run(3, end.x - start.x, end.z - start.z);
          if (body.position.y < bridge.level + 0.8) return { failed: `fell off the ${name} bridge at ${s}` };
        }
      }
    }
    const { wood } = map.CROSSINGS;
    let highest = -99;
    for (const way of [-1, 1]) {
      for (const lane of [-2, 2]) {
        standAt(beside(wood, lane, way * 9));
        const { rescues } = body;
        const goal = beside(wood, lane, -way * 9);
        for (let i = 0; i < 900; i++) {
          const [dx, dz] = [goal.x - body.position.x, goal.z - body.position.z];
          const distance = Math.hypot(dx, dz);
          if (distance < 0.5) break;
          if (i % 30 === 0) body.requestJump();
          __game.run(1 / 60, dx / distance, dz / distance);
          const [fromX, fromZ] = [body.position.x - wood.x, body.position.z - wood.z];
          const across = fromX * Math.sin(wood.turn) + fromZ * Math.cos(wood.turn);
          if (Math.abs(across) < 1.6) highest = Math.max(highest, body.position.y - wood.level);
        }
        if (Math.hypot(goal.x - body.position.x, goal.z - body.position.z) > 0.6 || body.rescues !== rescues) return { failed: `stuck under the bridge, way ${way}, lane ${lane}` };
      }
    }
    return { highest };
  });
  assert.ok(!result.failed, result.failed);
  assert.ok(result.highest < 0.3, `went through the deck, ${result.highest}`);
  return `jumping under it never lifts the feet above ${result.highest.toFixed(1)}; the deck is at 2.1`;
});

await check('deep water returns the player to dry ground nearby', async () => {
  const result = await page.evaluate(() => {
    const { body, map, stream, standAt } = __game;
    let furthest = 0;
    let times = 0;
    for (let i = 6; i < map.riverPoints.length - 50; i += 5) {
      const [a, b] = [map.riverPoints[i], map.riverPoints[i + 1]];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      // Beside the pool, 12 units from the river can still be in the pool.
      if (map.riverDepth(a.x, a.z) < 1.69 || a.z < -76) continue;
      for (const way of [-1, 1]) {
        const [nx, nz] = [(-(b.z - a.z) / length) * way, ((b.x - a.x) / length) * way];
        standAt({ x: a.x + nx * 12, z: a.z + nz * 12 });
        const { rescues } = body;
        const from = body.position.clone();
        for (let k = 0; k < 300 && body.rescues === rescues; k++) __game.run(1 / 60, -nx, -nz);
        // The bridge itself is a way across.
        if (Object.values(map.CROSSINGS).some(({ x, z }) => Math.hypot(x - a.x, z - a.z) < 8)) continue;
        if (body.rescues === rescues) return { failed: `no rescue at ${a.x.toFixed(0)}, ${a.z.toFixed(0)} from side ${way}; stands at ${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}` };
        if (map.riverDistance(body.position.x, body.position.z) < 8.5) return { failed: 'put back into the river' };
        stream.settle(body.position);
        furthest = Math.max(furthest, body.position.distanceTo(from));
        times++;
      }
    }
    return { furthest, times };
  });
  assert.ok(!result.failed, result.failed);
  assert.ok(result.furthest < 15 && result.times > 40, JSON.stringify(result));
  return `${result.times} falls, never moved further than ${result.furthest.toFixed(1)} units`;
});

await check('shallow water slows the player but can be crossed', async () => {
  const result = await page.evaluate(() => {
    const { body, map, beside, standAt } = __game;
    const { wood } = map.CROSSINGS;
    standAt(beside(wood, -12, 6));
    const { rescues } = body;
    let slowest = 9;
    __game.run(1, Math.cos(wood.turn), -Math.sin(wood.turn));
    const dry = body.speed;
    for (let i = 0; i < 480; i++) {
      __game.run(1 / 60, Math.cos(wood.turn), -Math.sin(wood.turn));
      if (body.depth > 0.5) slowest = Math.min(slowest, body.speed);
    }
    return { dry, slowest, crossed: map.riverDistance(body.position.x, body.position.z), rescued: body.rescues - rescues };
  });
  assert.ok(result.rescued === 0 && result.crossed > 8 && result.slowest < result.dry * 0.75, JSON.stringify(result));
  return `${result.dry.toFixed(1)} on land, ${result.slowest.toFixed(1)} in the water`;
});

await check('the camera never goes under water or into a bridge', async () => {
  const result = await page.evaluate(() => {
    const { body, view, map, collision, standAt, beside, random } = __game;
    let low = 9;
    let blocked = 0;
    for (let i = 0; i < 1500; i++) {
      if (i % 15 === 0) {
        const bridge = i % 2 ? map.CROSSINGS.stone : map.CROSSINGS.wood;
        const under = i % 4 === 0;
        standAt(beside(bridge, (random() * 2 - 1) * (under ? 4 : 14), (random() * 2 - 1) * (under ? 7 : 1)), under ? bridge.level : Infinity);
        for (let settle = 0; settle < 90; settle++) view.update(1 / 30, body.position);
      }
      view.rotate((random() - 0.5) * 2, (random() - 0.5) * 1.2);
      view.update(1 / 30, body.position);
      const eye = view.camera.position;
      if (map.riverDistance(eye.x, eye.z) < 6) low = Math.min(low, eye.y - map.riverLevel(eye.x, eye.z));
      if (collision.clearFraction({ x: body.position.x, y: body.position.y + 1.5, z: body.position.z }, eye) < 0.97) blocked++;
    }
    return { low, blocked };
  });
  assert.ok(result.low > 0.2 && result.blocked <= 30, JSON.stringify(result));
  return `view blocked ${result.blocked} of 1500 times`;
});

section = 'village';

await check('every door in Willowbrook can be reached along its path', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, village } = __game;
    for (const [number, lane] of village.LANES.entries()) {
      for (const way of [lane, [...lane].reverse()]) {
        body.place(way[0][0], way[0][1]);
        stream.settle(body.position);
        for (const [x, z] of way.slice(1)) {
          let left = 99;
          for (let i = 0; i < 900 && left > 0.5; i++) {
            const [dx, dz] = [x - body.position.x, z - body.position.z];
            left = Math.hypot(dx, dz);
            __game.run(1 / 60, dx / left, dz / left);
          }
          if (left > 0.5) return { failed: `path ${number}, ${left.toFixed(1)} units from ${x.toFixed(0)}, ${z.toFixed(0)}` };
        }
      }
    }
    return { paths: village.LANES.length };
  });
  assert.ok(!result.failed, result.failed);
  return `${result.paths} paths, both ways`;
});

await check('no building can be entered, from any side, running or jumping', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, village } = __game;
    let tries = 0;
    // The rooms behind the walls, as left, right, back and front. Porches and market stalls are open.
    const rooms = {
      building_home_A_blue: [-1.6, 1.6, -2, 1.5], building_home_B_blue: [-2.5, 2.5, -2, 1.3], building_tavern_yellow: [-2.5, 0, -2.5, 1],
      building_market_yellow: [-2.8, 2.8, -4.5, -1], building_blacksmith_blue: [-3.8, -1.8, -2, 0], building_windmill_blue: [-1.5, 1.5, -1.5, 1], building_well_blue: [-0.8, 0.8, -0.8, 0.8],
    };
    for (const { model, x, z, size, turn } of village.BUILDINGS) {
      const [west, east, north, south] = rooms[model];
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      for (let i = 0; i < 32; i++) {
        const angle = (i / 32) * Math.PI * 2;
        const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
        const start = Math.max(size[0], size[1]) * 0.75 + 1.5;
        if (village.insideBuilding(x + dx * start, z + dz * start, 0.6)) continue;
        body.place(x + dx * start, z + dz * start);
        stream.settle(body.position);
        let entered = false;
        __game.run(5, -dx, -dz, (step) => {
          if (i % 2 && step % 50 === 0) body.requestJump();
          const [ox, oz] = [body.position.x - x, body.position.z - z];
          const [side, front] = [ox * cos - oz * sin, ox * sin + oz * cos];
          entered ||= side > west && side < east && front > north && front < south && body.position.y < 5;
        });
        tries++;
        if (entered) return { failed: `${model} entered from ${Math.round((angle * 180) / Math.PI)} degrees, height ${body.position.y.toFixed(1)}` };
      }
    }
    return { tries };
  });
  assert.ok(!result.failed, result.failed);
  return `${result.tries} tries`;
});

await check('the well is solid from every side, and no larger than it looks', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, village } = __game;
    const { x, z } = village.BUILDINGS.find(({ model }) => model === 'building_well_blue');
    let [nearest, furthest] = [99, 0];
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      body.place(x + dx * 6, z + dz * 6);
      stream.settle(body.position);
      let closest = 99;
      __game.run(2.5, -dx, -dz, (step) => {
        if (i % 2 && step % 50 === 0) body.requestJump();
        closest = Math.min(closest, Math.hypot(body.position.x - x, body.position.z - z));
      });
      nearest = Math.min(nearest, closest);
      furthest = Math.max(furthest, closest);
    }
    return { nearest, furthest };
  });
  const text = `stopped ${result.nearest.toFixed(2)} to ${result.furthest.toFixed(2)} units from its middle, running and jumping from 48 sides`;
  assert.ok(result.nearest > 1.4 && result.furthest < 3.2, text);
  return text;
});

await check('ten minutes of random running in the village never ends inside a wall', async () => {
  const result = await page.evaluate(() => {
    const { body, collision, stream, village, random } = __game;
    const worst = { inside: 0, crossed: 0, under: 0, leap: 0 };
    let stuck = 0;
    for (let walk = 0; walk < 150; walk++) {
      let [x, z] = [0, 0];
      do [x, z] = [village.VILLAGE.x + (random() * 2 - 1) * 34, village.VILLAGE.z + (random() * 2 - 1) * 34];
      while (village.insideBuilding(x, z, 1) || village.nearDecoration(x, z, 0.5));
      body.place(x, z);
      stream.settle(body.position);
      collision.resolve(body.position, 0.38);
      for (let leg = 0; leg < 4; leg++) {
        const turn = random() * 7;
        __game.run(1, Math.cos(turn), Math.sin(turn), () => {
          if (random() < 0.03) body.requestJump();
          const { position, previous } = body;
          const chest = ({ x: px, y, z: pz }) => ({ x: px, y: y + 1, z: pz });
          // A surface between two steps means that something was walked through.
          // Jumping through leaves is fine, so spots under trees do not count.
          const underTree = village.PLANTS.some(([, kind, tx, tz]) => kind === 'tree' && Math.hypot(tx - position.x, tz - position.z) < 4);
          if (!underTree && village.insideBuilding(position.x, position.z, 1) && collision.clearFraction(chest(previous), chest(position)) < 1) worst.crossed++;
          worst.under = Math.max(worst.under, collision.groundAt(position.x, position.z, position.y) - position.y);
          worst.leap = Math.max(worst.leap, Math.hypot(position.x - previous.x, position.z - previous.z));
          const pushed = { x: position.x, y: position.y, z: position.z };
          collision.resolve(pushed, 0.38);
          stuck = body.grounded && Math.hypot(pushed.x - position.x, pushed.z - position.z) > 0.02 ? stuck + 1 : 0;
          if (stuck > worst.inside) [worst.inside, worst.insideAt] = [stuck, `${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}`];
        });
      }
    }
    return worst;
  });
  assert.ok(result.crossed === 0 && result.inside <= 6 && result.under < 0.01 && result.leap < 0.25, JSON.stringify(result));
  return `longest overlap ${result.inside} steps of 1/60 s`;
});

await check('the steps of the raised houses can be climbed without jumping', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, village } = __game;
    const heights = [];
    for (const { model, x, z, turn } of village.BUILDINGS) {
      const steps = village.STEPS[model];
      if (!steps) continue;
      const [left, right, front, back] = steps;
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      const spot = (side, forward) => [x + cos * side + sin * forward, z - sin * side + cos * forward];
      const middle = (left + right) / 2;
      const ground = spot(middle, front + 2);
      body.place(...ground);
      stream.settle(body.position);
      const from = body.position.y;
      const [tx, tz] = spot(middle, back - 1);
      const length = Math.hypot(tx - ground[0], tz - ground[1]);
      const way = [(tx - ground[0]) / length, (tz - ground[1]) / length];
      __game.run(2, ...way);
      const up = body.position.y - from;
      __game.run(2.5, -way[0], -way[1]);
      heights.push({ model, up, down: body.position.y - from });
    }
    return heights;
  });
  for (const { model, up, down } of result) assert.ok(up > 1.55 && Math.abs(down) < 0.3, `${model}: up ${up.toFixed(2)}, down ${down.toFixed(2)}`);
  return `${result.length} doors, ${result[0].up.toFixed(1)} units up`;
});

await check('the camera stays out of the houses', async () => {
  const result = await page.evaluate(() => {
    const { body, view, collision, stream, village, random } = __game;
    let blocked = 0;
    for (let i = 0; i < 2000; i++) {
      if (i % 20 === 0) {
        const { x, z, size } = village.BUILDINGS[(i / 20) % village.BUILDINGS.length];
        const angle = random() * 7;
        const reach = Math.max(size[0], size[1]) * 0.5 + 1.4 + random() * 2;
        body.place(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach);
        stream.settle(body.position);
        collision.resolve(body.position, 0.38);
        for (let settle = 0; settle < 90; settle++) view.update(1 / 30, body.position);
      }
      view.rotate((random() - 0.5) * 2, (random() - 0.5) * 1.2);
      view.update(1 / 30, body.position);
      if (collision.clearFraction({ x: body.position.x, y: body.position.y + 1.5, z: body.position.z }, view.camera.position) < 0.97) blocked++;
    }
    return blocked;
  });
  assert.ok(result <= 20, `blocked ${result} of 2000`);
  return `view blocked ${result} of 2000 times`;
});

await check('distant buildings use light models', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, village } = __game;
    const count = () => {
      let [full, light] = [0, 0];
      for (const mesh of stream.group.children) {
        // Far buildings are joined with the ground they stand on.
        if (mesh.material === __game.villageMaterial) full += mesh.geometry.index.count / 3;
        else if (mesh.geometry.userData.shown === 3) light += mesh.geometry.userData.groups[2].count / 3;
      }
      return { full, light };
    };
    const at = (x, z) => { body.place(x, z); stream.settle(body.position); return count(); };
    return { away: at(40, -40), outside: at(-36, 22), inside: at(village.VILLAGE.x, village.VILLAGE.z + 6) };
  });
  assert.ok(result.inside.full > 15_000, JSON.stringify(result));
  assert.ok(result.outside.full < 2_500 && result.outside.light > 2_000 && result.outside.light < 9_000, JSON.stringify(result));
  assert.ok(result.away.full + result.away.light === 0, JSON.stringify(result));
  return `${result.inside.full} triangles in the square, ${result.outside.full + result.outside.light} seen from the road, none from far away`;
});

await check('the village stays within the drawing budget', async () => {
  const spots = await page.evaluate(() => {
    const { VILLAGE, insideBuilding } = __game.village;
    const list = [];
    for (let dx = -36; dx <= 36; dx += 9) for (let dz = -36; dz <= 36; dz += 9) if (!insideBuilding(VILLAGE.x + dx, VILLAGE.z + dz, 0.5)) list.push([VILLAGE.x + dx, VILLAGE.z + dz]);
    return list;
  });
  return checkBudget(spots);
});

section = 'places';

/** Waits for the models of the caves and ruins, then stands at a spot, on the floor of a hollow if there is one. */
await page.evaluate(() => {
  __game.enter = (x, z, below = true) => {
    const { body, stream, sites, terrain, view } = __game;
    body.place(x, z);
    if (below) body.position.y = terrain.heightAt(x, z, -99);
    body.previous.copy(body.position);
    stream.settle(body.position);
    sites.settle(body.position);
    view.snap(body.position);
  };
  /** Distance the camera is inside rock, or a wall between it and Aeren. Empty when the view is fine. */
  __game.cameraProblem = () => {
    const { view, terrain, model } = __game;
    const { camera } = view;
    const corner = camera.position.clone();
    for (const [sx, sy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      corner.set(sx, sy, -1).unproject(camera);
      const ground = terrain.heightAt(corner.x, corner.z, corner.y);
      if (corner.y < ground - 0.02) return `in rock by ${(ground - corner.y).toFixed(2)} (camera ${camera.position.toArray().map((value) => value.toFixed(1))}, ${view.shownDistance.toFixed(2)} away)`;
    }
    const head = { ...model.root.position, x: model.root.position.x, y: model.root.position.y + 1.5, z: model.root.position.z };
    for (let i = 1; i < 20; i++) {
      const t = i / 20;
      const [x, y, z] = ['x', 'y', 'z'].map((axis) => head[axis] + (camera.position[axis] - head[axis]) * t);
      if (y < terrain.heightAt(x, z, y) - 0.25) return 'rock between';
    }
    return '';
  };
});

await check('the models of the caves and ruins are fetched only when Aeren comes near', async () => {
  const before = await page.evaluate(() => {
    const names = () => performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /ruins/.test(name)).length;
    __game.body.place(0, 0);
    for (let i = 0; i < 30; i++) __game.sites.update(1 / 60, __game.body.position, __game.view.camera.position);
    const start = names();
    __game.body.place(70, 10);
    __game.sites.update(1 / 60, __game.body.position, __game.view.camera.position);
    return start;
  });
  await page.waitForFunction(() => __game.sites.state === 'ready', null, { timeout: 20_000 });
  assert.equal(before, 0, 'they were fetched at the start');
});

/** Ways through every place. `true` after a spot means it lies under a roof. */
const WAYS = {
  'forest cave, hall': [[-86.5, -64], [-87, -74], [-88, -81, true], [-91, -88, true], [-94, -91.5, true], [-97, -95, true]],
  'forest cave, branch': [[-94, -96.5, true], [-88, -96, true], [-83.5, -95.9, true], [-77.5, -95.5, true], [-75, -91, true], [-75.5, -88, true]],
  'through the gate into the courtyard': [[74, 14], [80, 18], [84, 19], [92, 22.5], [97, 25], [97.5, 34], [98, 42]],
  'down to the room under the ruins': [[97.5, 33.5], [99, 34.6], [103, 34.6], [103, 31], [103, 24], [103, 20, true], [103, 15, true], [96, 13.5, true], [93.5, 15.5, true]],
  'north gap towards the garden': [[97.5, 25], [97.3, 16], [97, 11], [98.5, 5], [102.5, -3]],
  'hidden garden': [[102.5, -3], [104, -11], [104, -17], [104.2, -20, true], [104, -25], [104, -30], [108.4, -37], [106, -41.5]],
  'cave behind the waterfall': [[47, -89], [47.6, -98], [50, -105], [50.4, -111], [51, -116, true], [55, -118, true], [60, -117, true], [61, -111, true], [60.7, -108, true]],
};

for (const [name, way] of Object.entries(WAYS)) {
  await check(`Aeren and the camera get through: ${name}`, async () => {
    const result = await page.evaluate((list) => {
      const { body, view, enter, run, model, cameraProblem, beforeRender } = __game;
      const near = ({ x, z }) => ['layout'].map(() => __game.props(x, z));
      const report = { problems: [], closest: 99, longest: 0, jump: 0, hidden: 0, frames: 0 };
      for (const points of [list, [...list].reverse()]) {
        enter(points[0][0], points[0][1], points[0][2]);
        const rescues = body.rescues;
        for (let k = 0; k < 60; k++) beforeRender(1, 1 / 30);
        const from = view.camera.position.clone();
        for (const [x, z, inside] of points.slice(1)) {
          let time = 0;
          while (Math.hypot(x - body.position.x, z - body.position.z) > 0.35 && time < 12) {
            const [dx, dz] = [x - body.position.x, z - body.position.z];
            const length = Math.hypot(dx, dz);
            // The camera trails behind, as it does when somebody plays.
            const want = Math.atan2(-dx, -dz);
            view.yaw += Math.atan2(Math.sin(want - view.yaw), Math.cos(want - view.yaw)) * 0.03;
            from.copy(view.camera.position);
            run(1 / 60, dx / length, dz / length);
            beforeRender(1, 1 / 60);
            time += 1 / 60;
            report.frames++;
            const problem = cameraProblem();
            if (problem) report.problems.push(`${problem} at ${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}`);
            report.closest = Math.min(report.closest, view.shownDistance);
            const jump = from.distanceTo(view.camera.position);
            if (jump > report.jump) [report.jump, report.jumpAt] = [jump, `${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}`];
            if (!model.root.visible) report.hidden++;
          }
          if (time >= 12) return { stuck: `stuck at ${body.position.x.toFixed(1)}, ${body.position.y.toFixed(1)}, ${body.position.z.toFixed(1)} on the way to ${x}, ${z}; beside ${[...new Set(near(body.position))].join(', ')}` };
          if (inside && !__game.terrain.hollowOf(body.position.x, body.position.z, body.position.y + 1)) return { stuck: `not inside at ${x}, ${z}` };
        }
        if (body.rescues !== rescues) return { stuck: 'was taken back' };
      }
      return report;
    }, way);
    assert.ok(!result.stuck, result.stuck);
    assert.equal([...new Set(result.problems)].slice(0, 6).join('; '), '');
    assert.ok(result.hidden < result.frames * 0.02, `Aeren was hidden in ${result.hidden} of ${result.frames} frames`);
    assert.ok(result.jump < 0.85, `the camera jumped ${result.jump.toFixed(2)} units in one frame at ${result.jumpAt}`);
    return `both ways; camera at least ${result.closest.toFixed(1)} away, at most ${result.jump.toFixed(2)} units of movement in a frame`;
  });
}

await check('the camera moves smoothly through the tunnel of the hidden garden, however it is held', async () => {
  const result = await page.evaluate((way) => {
    const { body, view, enter, run, cameraProblem, beforeRender } = __game;
    const report = { jump: 0, problems: [], passes: 0 };
    const [pitch, distance] = [view.pitch, view.distance];
    for (const points of [way, [...way].reverse()]) {
      for (const turn of [-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4, Math.PI]) {
        for (const tilt of [0.1, 0.32, 0.7]) {
          enter(...points[0]);
          view.pitch = tilt;
          // Held still while Aeren walks, so every bit of movement comes from the camera itself.
          view.yaw = Math.atan2(points[0][0] - points[1][0], points[0][1] - points[1][1]) + turn;
          for (let k = 0; k < 90; k++) beforeRender(1, 1 / 30);
          const from = view.camera.position.clone();
          for (const [x, z] of points.slice(1)) {
            for (let time = 0; time < 360 && Math.hypot(x - body.position.x, z - body.position.z) > 0.35; time++) {
              const [dx, dz] = [x - body.position.x, z - body.position.z];
              const length = Math.hypot(dx, dz);
              from.copy(view.camera.position);
              run(1 / 60, dx / length, dz / length);
              beforeRender(1, 1 / 60);
              const jump = from.distanceTo(view.camera.position);
              const spot = `${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)}, turned ${turn.toFixed(1)}, tilt ${tilt}`;
              if (jump > report.jump) [report.jump, report.jumpAt] = [jump, spot];
              const problem = cameraProblem();
              if (problem) report.problems.push(`${problem} at ${spot}`);
            }
            if (Math.hypot(x - body.position.x, z - body.position.z) > 0.35) report.problems.push(`stuck on the way to ${x}, ${z}`);
          }
          report.passes++;
        }
      }
    }
    [view.pitch, view.distance] = [pitch, distance];
    return report;
  }, [[104, -11], [104, -17], [104.2, -20], [104, -25], [104, -30]]);
  assert.equal(result.problems.slice(0, 4).join('; '), '');
  assert.ok(result.jump < 0.6, `the camera jumped ${result.jump.toFixed(2)} units at ${result.jumpAt}`);
  return `${result.passes} passes in and out; at most ${result.jump.toFixed(2)} units of movement in a frame`;
});

await check('the corner with the barrel in the forest cave holds nobody', async () => {
  const result = await page.evaluate(() => {
    const { body, enter, run, collision, terrain } = __game;
    const report = { spots: 0, worst: 16, closed: 0, touched: 0, reached: 99 };
    const directions = Array.from({ length: 16 }, (_, k) => [Math.sin((k * Math.PI) / 8), Math.cos((k * Math.PI) / 8)]);
    if (__game.sites.state !== 'ready') throw new Error('the barrel is not there yet: run the whole part');
    enter(-75, -89);
    const spot = body.position.clone();
    for (let x = -73.6; x <= -70.4; x += 0.15) {
      for (let z = -92; z <= -88; z += 0.15) {
        spot.set(x, terrain.heightAt(x, z, -99), z);
        const pushed = spot.clone();
        collision.resolve(pushed, 0.38, 1, spot.clone());
        if (Math.hypot(pushed.x - x, pushed.z - z) > 0.02 || spot.y > 3) continue;
        report.spots++;
        let ways = 0;
        for (const [dx, dz] of directions) {
          enter(x, z);
          run(0.8, dx, dz);
          if (Math.hypot(body.position.x - x, body.position.z - z) > 1.5) ways++;
        }
        report.worst = Math.min(report.worst, ways);
        if (!ways) report.closed++;
      }
    }
    // Walking and jumping at the corner from every side of the room must never end inside it.
    for (const jump of [false, true]) {
      for (const [dx, dz] of directions) {
        enter(-71.7 - dx * 2.2, -90 - dz * 2.2);
        if (!terrain.hollowOf(body.position.x, body.position.z, body.position.y + 1) || body.position.y > 3) continue;
        run(1.5, dx, dz, (step) => jump && step % 30 === 0 && body.requestJump());
        report.touched++;
        const { x, z } = body.position;
        report.reached = Math.min(report.reached, Math.hypot(x + 71.4, z + 90.6));
        let out = 0;
        const from = body.position.clone();
        for (const [ox, oz] of directions) {
          body.position.copy(from);
          body.previous.copy(from);
          body.velocity.set(0, 0, 0);
          run(0.8, ox, oz);
          if (Math.hypot(body.position.x - from.x, body.position.z - from.z) > 1.5) out++;
        }
        if (!out) report.closed++;
        report.worst = Math.min(report.worst, out);
      }
    }
    return report;
  });
  assert.equal(result.closed, 0, JSON.stringify(result));
  return `${result.spots} spots and ${result.touched} runs at it, 16 directions each; at least ${result.worst} ways out everywhere; closest to the old gap ${result.reached.toFixed(1)}`;
});

await check('nobody gets out through the walls, and the camera stays inside, however one moves and looks', async () => {
  const result = await page.evaluate(() => {
    const { body, view, enter, run, terrain, cameraProblem, beforeRender, hollows } = __game;
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const report = { problems: [], steps: 0, visited: {}, bad: 0 };
    for (const hollow of hollows.HOLLOWS) {
      const start = { cave: [-93, -91], cellar: [97, 13], falls: [60, -115], garden: [104, -20] }[hollow.name];
      const cells = new Set();
      for (let round = 0; round < 40; round++) {
        enter(...start);
        for (let leg = 0; leg < 12; leg++) {
          const angle = random() * Math.PI * 2;
          const turn = (random() - 0.5) * 0.09;
          view.pitch = -0.3 + random() * 1.5;
          view.zoom(0.5 + random() * 1.5);
          if (random() < 0.3) body.requestJump();
          for (let i = 0; i < 40; i++) {
            view.yaw += turn;
            const { rescues } = body;
            run(1 / 60, Math.sin(angle), Math.cos(angle));
            // As in the game: after a fall into deep water the camera comes along at once.
            if (body.rescues !== rescues) view.snap(body.position);
            beforeRender(1, 1 / 60);
            report.steps++;
            const { x, y, z } = body.position;
            cells.add(`${Math.round(x)},${Math.round(z)}`);
            const ground = terrain.heightAt(x, z, y + 0.3);
            // Inside, the only way out is a mouth, where there is no roof.
            if (y < ground - 0.3) report.problems.push(`Aeren in rock at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
            const { distance } = hollows.hollowAt(hollow, x, z);
            if (terrain.hollowOf(x, z, y + 1) && distance > 0.9) report.problems.push(`Aeren up the wall at ${x.toFixed(1)}, ${z.toFixed(1)}`);
            const problem = cameraProblem();
            if (problem) {
              report.bad++;
              report.problems.push(`camera ${problem} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
            }
          }
        }
      }
      report.visited[hollow.name] = cells.size;
    }
    return report;
  });
  assert.equal(result.problems.length, 0, `${result.problems.length} problems: ${[...new Set(result.problems)].filter((_, i, all) => i % Math.ceil(all.length / 12) === 0).join("; ")}`);
  return `${result.steps} steps, square units visited: ${Object.entries(result.visited).map(([name, count]) => `${name} ${count}`).join(', ')}`;
});

await check('walls, pillars and barrels stop Aeren from every side', async () => {
  const result = await page.evaluate(() => {
    const { enter, body, run, sitesPlan, terrain } = __game;
    const report = { tries: 0, problems: [] };
    for (const site of sitesPlan.SITES) {
      for (const list of [site.above, site.below]) {
        for (const [model, x, z, { solid, y, scale = 1 }] of list) {
          if (!['wall', 'rock'].includes(solid) || (y ?? 0) > 6) continue;
          const below = list === site.below;
          for (let k = 0; k < 8; k++) {
            const angle = (k / 8) * Math.PI * 2;
            const [sx, sz] = [x + Math.sin(angle) * 2.6, z + Math.cos(angle) * 2.6];
            // Only spots where somebody could stand.
            if (below && !terrain.hollowOf(sx, sz, terrain.heightAt(sx, sz, -99))) continue;
            enter(sx, sz, below);
            run(0.3, 0, 0);
            const wide = Math.hypot(body.position.x - x, body.position.z - z);
            if (wide < 1.2) continue;
            const length = wide;
            report.tries++;
            run(1.6, (x - body.position.x) / length, (z - body.position.z) / length);
            const left = Math.hypot(body.position.x - x, body.position.z - z);
            const low = model.startsWith('rock') || (Array.isArray(scale) && scale[1] < 0.6);
            if (left < 0.3 && !low) report.problems.push(`${model} at ${x}, ${z} from ${Math.round(angle * 57)}`);
          }
        }
      }
    }
    return report;
  });
  assert.deepEqual(result.problems.slice(0, 5), [], `${result.problems.length} of ${result.tries}`);
  return `${result.tries} tries`;
});

await check('light, haze and camera change smoothly at every entrance', async () => {
  const result = await page.evaluate(() => {
    const { body, enter, run, beforeRender, scene, view } = __game;
    const most = { light: 0, fog: 0, distance: 0 };
    for (const [x, z, toX, toZ] of [[-87, -68, -88, -82], [103, 31, 103, 17], [50.4, -108, 50.8, -116], [104, -13, 104.2, -24]]) {
      for (const [ax, az, bx, bz] of [[x, z, toX, toZ], [toX, toZ, x, z]]) {
        enter(ax, az);
        view.yaw = Math.atan2(ax - bx, az - bz);
        for (let i = 0; i < 90; i++) beforeRender(1, 1 / 60);
        const length = Math.hypot(bx - ax, bz - az);
        for (let i = 0; i < (length / 4.6) * 60; i++) {
          const before = [__game.indoors, scene.fog.far, view.distance];
          run(1 / 60, (bx - ax) / length, (bz - az) / length);
          beforeRender(1, 1 / 60);
          most.light = Math.max(most.light, Math.abs(__game.indoors - before[0]));
          most.fog = Math.max(most.fog, Math.abs(scene.fog.far - before[1]));
          most.distance = Math.max(most.distance, Math.abs(view.distance - before[2]));
        }
      }
    }
    return most;
  });
  assert.ok(result.light < 0.05 && result.fog < 1 && result.distance < 0.1, JSON.stringify(result));
  return `at most ${(result.light * 100).toFixed(1)}% of the change in one frame`;
});

await check('caves and ruins load and unload without gaps or leaks', async () => {
  const result = await page.evaluate(() => {
    const { body, stream, sites, renderer, scene, view, collision, beforeRender, enter } = __game;
    const lap = [[20, 0], [70, 10], [95, 30], [104, -30], [60, -84], [50, -108], [0, -60], [-60, -40], [-88, -80], [-92, -92], [-60, 0], [0, 0]];
    const report = { missing: 0, memory: [], slowest: 0 };
    enter(0, 0);
    sites.stats.slowest = 0;
    for (let round = 0; round < 3; round++) {
      for (let i = 1; i < lap.length; i++) {
        const [[ax, az], [bx, bz]] = [lap[i - 1], lap[i]];
        const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3);
        for (let k = 0; k < steps; k++) {
          body.place(ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps);
          beforeRender(1, 1 / 60);
          if (!sites.isReady(body.position)) report.missing++;
        }
        renderer.render(scene, view.camera);
      }
      report.memory.push([renderer.info.memory.geometries, collision.size, sites.group.children.length].join('/'));
    }
    report.slowest = sites.stats.slowest;
    report.stream = stream.size;
    return report;
  });
  assert.equal(new Set(result.memory).size, 1, result.memory.join(' then '));
  assert.ok(result.missing < 40, `collision was missing in ${result.missing} frames`);
  return `3 laps, geometries/collision/meshes ${result.memory[0]} after each; longest piece of work ${result.slowest.toFixed(0)} ms`;
});

await check('the caves and ruins stay within the drawing budget', async () => {
  await page.evaluate(() => {
    const { body } = __game;
    const place = body.place.bind(body);
    // Every spot is tried on the floor of the hollow, and with everything built.
    body.place = (x, z) => {
      place(x, z);
      body.position.y = __game.terrain.heightAt(x, z, -99);
      body.previous.copy(body.position);
      __game.sites.settle(body.position);
    };
  });
  return checkBudget([[-87, -70], [-88, -82], [-93, -92], [-82, -96], [-75, -89], [76, 15], [86, 19], [95, 25], [98, 35], [103, 28], [103, 16], [94, 14], [98, 4], [104, -12], [104, -26], [108, -38], [97, -40], [47, -90], [50, -110], [60, -116]]);
});

section = 'objects';
// A fresh start: everything is closed and asleep again.
await page.goto('about:blank');
await page.goto(`${server.resolvedUrls.local[0]}#test`);
await page.waitForFunction(() => globalThis.__game, null, { timeout: 40_000 });
await wait(500);

/** Aeren beside a thing, `away` from its edge in direction `angle`, looking at it unless `look` adds a turn. */
await page.evaluate(() => {
  const g = __game;
  g.settleAt = async (x, z, feet) => {
    g.body.place(x, z);
    g.stream.settle(g.body.position);
    for (let i = 0; i < 200 && Math.hypot(x, z) > 62 && g.sites.state !== 'ready'; i++) {
      g.sites.update(0.1, g.body.position, g.view.camera.position);
      await new Promise((done) => setTimeout(done, 20));
    }
    g.sites.settle(g.body.position);
    if (feet !== undefined) g.body.position.y = g.collision.groundAt(x, z, feet + 0.3);
    g.body.previous.copy(g.body.position);
  };
  g.stepAll = (seconds, right = 0, forward = 0) => {
    for (let i = 0; i < seconds * 60; i++) {
      g.update(1 / 60, { right, forward });
      g.beforeRender(1, 1 / 60);
    }
  };
  g.standBy = async (id, away = 0.7, angle = null, look = 0) => {
    const thing = g.interactions.get(id);
    const from = angle ?? thing.front ?? 0;
    const distance = thing.size + away;
    await g.settleAt(thing.x + Math.sin(from) * distance, thing.z + Math.cos(from) * distance, thing.y);
    g.body.facing = from + Math.PI + look;
    g.view.snap(g.body.position);
    g.view.yaw = from;
    g.stepAll(0.1);
    return g.interactions.target?.id ?? null;
  };
});
const actionAt = () => page.locator('#action').evaluate((button) => {
  const box = button.getBoundingClientRect();
  return [box.x + box.width / 2, box.y + box.height / 2];
});
const readable = () => page.evaluate(() => (document.getElementById('message').hidden ? null : document.getElementById('message').innerText));
/** Stands by a thing with the game running, until the button is ready. */
const standBy = async (...args) => {
  await page.evaluate(async (list) => { __game.controls.releaseAll(); __game.signs.close(); await __game.standBy(...list); }, args);
  await page.evaluate(() => __game.loop.start());
  await page.locator('#action').waitFor({ state: 'visible', timeout: 5000 });
  await wait(400);
};
const uses = () => page.evaluate(() => __game.interactions.uses);

await check('the Action button is there only close by, in front and on the ground', async () => {
  const result = await page.evaluate(async () => {
    const wrong = [];
    let reached = 0;
    for (const { id, front = 0, single } of __game.interactions.all) {
      if (single) continue;
      if (await __game.standBy(id) !== id) wrong.push(`${id} not in front`);
      let sides = 0;
      for (let k = 0; k < 16; k++) if (await __game.standBy(id, 0.8, front + (k * Math.PI) / 8) === id) sides++;
      if (sides < 5) wrong.push(`${id} from ${sides} sides only`);
      reached += sides;
      if (await __game.standBy(id, 0.7, null, Math.PI) === id) wrong.push(`${id} behind the back`);
      if (await __game.standBy(id, 2.6) === id) wrong.push(`${id} from far away`);
      await __game.standBy(id);
      __game.body.requestJump();
      __game.stepAll(0.35);
      if (__game.interactions.target) wrong.push(`${id} in the air`);
      __game.stepAll(1);
    }
    return { wrong, reached, count: __game.interactions.all.length };
  });
  assert.deepEqual(result.wrong, []);
  return `${result.count} things, from ${result.reached} of ${result.count * 16} sides`;
});

await check('a sign is read and closed with the Action button, or by walking on', async () => {
  const texts = [];
  for (const id of await page.evaluate(() => __game.interactions.all.filter((thing) => thing.id.startsWith('sign')).map((thing) => thing.id))) {
    await standBy(id);
    const at = await actionAt();
    assert.equal(await page.locator('#action').innerText(), 'อ่าน');
    await touches('touchStart', { 1: at });
    await wait(60);
    assert.equal(await readable(), null, 'it reacts before the thumb is lifted');
    await touches('touchEnd', {});
    await wait(700);
    texts.push((await readable())?.split('\n')[0]);
    assert.equal(await page.locator('#action').innerText(), 'ปิด');
    await touches('touchStart', { 1: at });
    await touches('touchEnd', {});
    await wait(300);
    assert.equal(await readable(), null);
  }
  await standBy('sign-east');
  await touches('touchStart', { 1: await actionAt() });
  await touches('touchEnd', {});
  await wait(300);
  assert.ok(await readable());
  await page.screenshot({ path: `${OUTPUT}/sign.png` });
  await touches('touchStart', { 1: STICK });
  await touches('touchMove', { 1: [STICK[0], STICK[1] + 70] });
  await wait(1900);
  await touches('touchEnd', {});
  assert.equal(await readable(), null, 'still open after walking away');
  assert.ok(texts.every(Boolean) && new Set(texts).size === texts.length, texts.join());
  return texts.join(', ');
});

await check('nothing is used by accident', async () => {
  await standBy('sign-east');
  const at = await actionAt();
  const before = await uses();
  const expectNone = async (what) => assert.equal(await uses(), before, what);
  const slideFrom = async (x, y) => {
    await touches('touchStart', { 1: [x, y] });
    await touches('touchMove', { 1: [(x + at[0]) / 2, (y + at[1]) / 2] });
    await touches('touchMove', { 1: at });
    await touches('touchEnd', {});
  };
  await slideFrom(at[0] - 40, at[1] - 130);
  await expectNone('a camera finger that ends on the button');
  await standBy('sign-east');
  await touches('touchStart', { 1: at });
  await touches('touchMove', { 1: [at[0] - 90, at[1] - 60] });
  await touches('touchEnd', {});
  await expectNone('a thumb that slides off');
  await touches('touchStart', { 1: at });
  await touches('touchCancel', {});
  await expectNone('a cancelled touch');
  await touches('touchStart', { 1: [at[0], at[1] - 110] });
  await touches('touchEnd', {});
  await touches('touchStart', { 1: [375, 150] });
  await touches('touchEnd', {});
  await expectNone('a tap on the scene');
  // A thumb already on its way when the button appears.
  await page.evaluate(async () => { await __game.standBy('sign-east', 3); });
  await wait(300);
  assert.ok(await page.locator('#action').isHidden());
  await page.evaluate(async ([x, y]) => {
    await __game.standBy('sign-east');
    __game.controls.action.show(__game.interactions.target);
    const button = document.getElementById('action');
    for (const type of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(type, { pointerId: 77, clientX: x, clientY: y, bubbles: true }));
  }, at);
  await expectNone('a tap in the moment the button appears');
  // The thing changes between touching and lifting.
  await standBy('sign-east');
  await touches('touchStart', { 1: at });
  await page.evaluate(async () => { await __game.standBy('sign-west'); });
  await wait(300);
  await touches('touchEnd', {});
  await expectNone('another thing in between');
  // A fast double tap counts once.
  await standBy('sign-east');
  for (let i = 0; i < 2; i++) {
    await touches('touchStart', { 1: at });
    await touches('touchEnd', {});
  }
  await wait(200);
  assert.equal(await uses(), before + 1, 'a double tap');
  return '8 kinds of slips';
});

await check('joystick, camera and Action work at the same time', async () => {
  await standBy('sign-east', 1.1);
  const at = await actionAt();
  const [before, count] = [await read(), await uses()];
  const fingers = { 1: STICK };
  await touches('touchStart', fingers);
  fingers[1] = [STICK[0], STICK[1] - 22];
  await touches('touchMove', fingers);
  fingers[2] = [470, 90];
  await touches('touchStart', fingers);
  fingers[2] = [540, 90];
  await touches('touchMove', fingers);
  fingers[3] = at;
  await touches('touchStart', fingers);
  const during = await read();
  fingers[2] = [560, 95];
  await touches('touchMove', fingers);
  // Lifts only the thumb on the button. The other two go on.
  await touches('touchEnd', { 3: at });
  delete fingers[3];
  fingers[2] = [575, 95];
  await touches('touchMove', fingers);
  const after = await read();
  await touches('touchEnd', {});
  assert.equal(await uses(), count + 1, 'not used');
  assert.ok(during.move.forward > 0.1 && after.move.forward > 0.1, 'the joystick let go');
  assert.ok(Math.abs(after.yaw - before.yaw) > 0.4 && after.yaw !== during.yaw, 'the camera stopped');
});

await check('chests open once, show what is inside and stay open', async () => {
  const report = [];
  for (const id of ['chest-cave', 'chest-falls', 'chest-cellar']) {
    await standBy(id);
    assert.equal(await page.locator('#action').innerText(), 'เปิด');
    assert.equal(await page.evaluate((name) => __game.chests.openness(name), id), 0);
    const states = new Set();
    await touches('touchStart', { 1: await actionAt() });
    await touches('touchEnd', {});
    for (let i = 0; i < 24; i++) {
      await wait(80);
      states.add((await read()).state);
    }
    assert.ok(states.has('Interact'), 'Aeren does not reach out');
    assert.equal(await page.evaluate((name) => __game.chests.openness(name), id), 1, 'not open');
    assert.ok(await page.locator('#action').isHidden(), 'can be opened twice');
    assert.match(await readable(), /เหรียญ/);
    await page.screenshot({ path: `${OUTPUT}/${id}.png` });
    // The lid must not go into the wall behind it.
    const inside = await page.evaluate((name) => {
      const { chests, terrain } = __game;
      const lid = chests.group.children.find((child) => child.isMesh && child.visible);
      lid.updateWorldMatrix(true, false);
      const position = lid.geometry.getAttribute('position');
      const point = lid.position.clone();
      let hidden = 0;
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(lid.matrixWorld);
        if (terrain.heightAt(point.x, point.z, point.y) > point.y + 0.02 || terrain.ceilingOver(point.x, point.z, point.y) < point.y || (name === 'chest-cellar' && point.z < 10.5)) hidden++;
      }
      return hidden;
    }, id);
    assert.equal(inside, 0, `${id}: the lid is in the wall`);
    report.push(id);
  }
  // Far away everything is unloaded. Coming back, the chest is still open.
  const again = await page.evaluate(async () => {
    await __game.settleAt(0, 0);
    __game.stepAll(0.5);
    await __game.standBy('chest-cave');
    return [__game.chests.openness('chest-cave'), __game.interactions.target];
  });
  assert.deepEqual(again, [1, null]);
  return report.join(', ');
});

/** Runs from one spot to the next and returns how close Aeren comes to the last one. */
await page.evaluate(() => {
  __game.runAlong = (points, { jumping = false, seconds = 12 } = {}) => {
    const { body } = __game;
    for (const [x, z] of points) {
      for (let i = 0; i < seconds * 60; i++) {
        const [dx, dz] = [x - body.position.x, z - body.position.z];
        const distance = Math.hypot(dx, dz);
        if (distance < 0.4) break;
        if (jumping && i % 30 === 0) body.requestJump();
        body.update(1 / 60, dx / distance, dz / distance);
      }
    }
    const [x, z] = points.at(-1);
    return Math.hypot(x - body.position.x, z - body.position.z);
  };
});

await check('the closed gate stops Aeren, and the courtyard has other ways in', async () => {
  const result = await page.evaluate(async () => {
    __game.loop.stop();
    const { body, runAlong, settleAt, gate } = __game;
    const passed = [];
    let tries = 0;
    for (const jumping of [false, true]) {
      for (const [from, to] of [[80, 86], [86, 80]]) {
        for (const lane of [17.5, 18.2, 19, 19.8, 20.5]) {
          await settleAt(from, lane, 4.2);
          runAlong([[to, lane]], { jumping, seconds: 3 });
          tries++;
          if ((body.position.x - 83) * (from - 83) < 0) passed.push(`${from} to ${to} at ${lane}`);
        }
      }
    }
    const ways = {};
    for (const [name, points] of Object.entries({ south: [[98, 42], [97.5, 34], [97, 29]], north: [[98, 8], [97, 13], [97, 17]] })) {
      await settleAt(...points[0], 4.2);
      ways[`in from the ${name}`] = runAlong(points) < 0.5;
      ways[`out to the ${name}`] = runAlong([...points].reverse()) < 0.5;
    }
    return { passed, tries, ways, open: gate.isOpen };
  });
  assert.deepEqual(result.passed, []);
  assert.equal(result.open, false);
  assert.ok(Object.values(result.ways).every(Boolean), JSON.stringify(result.ways));
  return `${result.tries} tries; ${Object.keys(result.ways).join(', ')}`;
});

await check('the lever opens the gate for good', async () => {
  await standBy('lever');
  assert.equal(await page.locator('#action').innerText(), 'ดึง');
  await touches('touchStart', { 1: await actionAt() });
  await touches('touchEnd', {});
  await wait(900);
  const moving = await page.evaluate(() => [__game.gate.pulled, __game.gate.isOpen]);
  await page.waitForFunction(() => __game.gate.isOpen && __game.gate.raised > 4.1, null, { timeout: 15_000 });
  await page.screenshot({ path: `${OUTPUT}/gate-open.png` });
  assert.deepEqual(moving, [true, false], 'the gate opens at once');
  assert.ok(await page.locator('#action').isHidden(), 'the lever can be pulled twice');
  const through = await page.evaluate(async () => {
    __game.loop.stop();
    const { settleAt, runAlong } = __game;
    const missed = [];
    for (const [from, to] of [[79, 87], [87, 79]]) for (const lane of [17.8, 18.4, 19, 19.6, 20.2]) {
      await settleAt(from, lane, 4.2);
      if (runAlong([[to, lane]], { seconds: 4 }) > 0.5) missed.push(`${from} to ${to} at ${lane}`);
    }
    await settleAt(0, 0);
    await settleAt(80, 19);
    return { missed, open: __game.gate.isOpen };
  });
  assert.deepEqual(through, { missed: [], open: true });
});

await check('nobody is caught under the rising gate', async () => {
  const worst = await page.evaluate(async () => {
    // A second gate on the same collision, pulled while Aeren runs against it.
    const { body, collision, settleAt, gate, sites, interactions } = __game;
    const found = [];
    for (const from of [81, 85]) {
      const lever = interactions.get('lever');
      const other = new gate.constructor({ sites, collision, interactions, onMessage: () => {} });
      await settleAt(from, 19, 4.2);
      interactions.get('lever').act();
      interactions.add(lever);
      const way = Math.sign(83 - from);
      let crossed = null;
      for (let i = 0; i < 300; i++) {
        other.update(1 / 60, body.position);
        body.update(1 / 60, way, 0);
        if (crossed === null && (body.position.x - 83) * way > 0) crossed = other.raised;
      }
      found.push([crossed > 2.2, Math.abs(body.position.x - 83) > 2]);
    }
    return found;
  });
  assert.deepEqual(worst, [[true, true], [true, true]]);
});

await check('torches are lit and put out without any real light', async () => {
  const count = () => page.evaluate(() => {
    let lights = 0;
    __game.scene.traverse((node) => { if (node.isLight) lights++; });
    return [lights, __game.renderer.info.programs.length, __game.torches.lit];
  });
  const report = [];
  for (const id of ['torch-1', 'torch-2', 'torch-3', 'torch-4']) {
    await standBy(id);
    assert.equal(await page.locator('#action').innerText(), 'จุดไฟ');
    report.push(await count());
    await touches('touchStart', { 1: await actionAt() });
    await touches('touchEnd', {});
    await wait(900);
    assert.equal(await page.locator('#action').innerText(), 'ดับไฟ');
  }
  const all = await count();
  await page.screenshot({ path: `${OUTPUT}/torches.png` });
  await touches('touchStart', { 1: await actionAt() });
  await touches('touchEnd', {});
  await wait(900);
  const less = await count();
  assert.equal(all[0], 2, `${all[0]} lights`);
  assert.deepEqual([all[2], less[2]], [4, 3]);
  // One new shader for the glow on the ground is compiled once, never per torch.
  assert.ok(all[1] - report[0][1] <= 1, `${all[1] - report[0][1]} new shaders`);
  return `2 lights before and after, ${all[1] - report[0][1]} new shader`;
});

await check('the altar wakes once, with at most three more draw calls and no light', async () => {
  const look = () => page.evaluate(() => {
    const { altar, scene, renderer, view } = __game;
    let lights = 0;
    scene.traverse((node) => { if (node.isLight) lights++; });
    const draw = () => { renderer.render(scene, view.camera); return [renderer.info.render.calls, renderer.info.render.triangles]; };
    const all = draw();
    altar.group.visible = false;
    const without = draw();
    altar.group.visible = true;
    return { lights, calls: all[0] - without[0], triangles: all[1] - without[1], power: altar.power };
  });
  await standBy('altar');
  await page.evaluate(() => { __game.view.yaw = -Math.PI / 2 - 0.4; });
  await wait(600);
  const asleep = await look();
  await page.screenshot({ path: `${OUTPUT}/altar-asleep.png` });
  await touches('touchStart', { 1: await actionAt() });
  await touches('touchEnd', {});
  await page.waitForFunction(() => __game.altar.power === 1, null, { timeout: 20_000 });
  await wait(600);
  const awake = await look();
  await page.screenshot({ path: `${OUTPUT}/altar-awake.png` });
  assert.ok(await page.locator('#action').isHidden(), 'can be woken twice');
  assert.deepEqual([asleep.power, asleep.calls, awake.power, awake.lights], [0, 1, 1, 2]);
  assert.ok(awake.calls <= 3 && awake.triangles < 1500, JSON.stringify(awake));
  const kept = await page.evaluate(async () => {
    await __game.settleAt(0, 0);
    __game.stepAll(0.2);
    const far = __game.altar.group.children.some((child) => child.visible);
    await __game.standBy('altar');
    return [far, __game.altar.power, __game.interactions.target];
  });
  assert.deepEqual(kept, [false, 1, null]);
  return `${asleep.calls} draw call asleep, ${awake.calls} awake, ${awake.triangles} triangles`;
});

await check('with everything lit, open and awake, all places stay within the drawing budget', async () => {
  const spots = await page.evaluate(async () => {
    __game.loop.stop();
    // Without the models of the ruins the result would be far too good.
    await __game.settleAt(86, 19);
    if (__game.sites.state !== 'ready') throw new Error('the models are missing');
    __game.setQuality({ pixelRatio: 1.5, shadowSize: 1024, grass: true, view: 70 });
    for (const thing of __game.interactions.all) {
      if (/torch|chest|altar|lever/.test(thing.id) && (!thing.enabled || thing.enabled()) && thing.icon !== 'douse' && (typeof thing.icon !== 'function' || thing.icon() === 'fire')) thing.act();
    }
    __game.stepAll(4);
    const beside = __game.interactions.all.map(({ x, y, z, size, front = 0 }) => [x + Math.sin(front) * (size + 0.8), z + Math.cos(front) * (size + 0.8), y]);
    return [...beside, [76, 15], [80, 19], [86, 19], [88, 25], [95, 25], [98, 35], [97, 29], [98, 42], [92, 31], [70, 12]];
  });
  const state = await page.evaluate(() => [__game.torches.lit, __game.altar.power, __game.gate.isOpen]);
  assert.deepEqual(state, [4, 1, true]);
  return checkBudget(spots);
});

await check('the steps of the altar can be walked on from every side', async () => {
  const missed = await page.evaluate(async () => {
    __game.loop.stop();
    const { body, settleAt } = __game;
    const found = [];
    for (let k = 0; k < 64; k++) {
      for (const speed of [0.4, 1]) {
        const angle = (k * Math.PI) / 32;
        await settleAt(92 + Math.sin(angle) * 3.4, 25 + Math.cos(angle) * 3.4, 4.2);
        let left = 9;
        for (let i = 0; i < 180; i++) {
          body.update(1 / 60, -Math.sin(angle) * speed, -Math.cos(angle) * speed);
          left = Math.min(left, Math.hypot(body.position.x - 92, body.position.z - 25));
        }
        if (left > 1.7) found.push(`${k}: ${left.toFixed(1)}`);
      }
    }
    return found;
  });
  assert.equal(missed.join('; '), '');
  return '64 directions, walking and running';
});

await check('walking or jumping ends the reaching at once', async () => {
  const result = await page.evaluate(async () => {
    __game.loop.stop();
    await __game.settleAt(0, 0);
    const { model, body } = __game;
    const after = [];
    model.reach();
    __game.stepAll(0.3);
    after.push(model.state);
    __game.stepAll(0.25, 0, 1);
    after.push(model.state, body.speed > 3);
    __game.stepAll(0.6);
    model.reach();
    __game.stepAll(0.2);
    body.requestJump();
    __game.stepAll(0.1);
    after.push(model.state, body.grounded);
    __game.stepAll(1.5);
    after.push(model.state);
    return after;
  });
  assert.deepEqual(result, ['Interact', 'Running_A', true, 'Jump_Start', false, 'Idle_A']);
});

await check('the Action button fits every iPhone screen', async () => {
  await standBy('sign-east');
  await page.evaluate(() => __game.interactions.use('sign-east'));
  await wait(200);
  const report = [];
  for (const [width, height] of [[568, 320], [667, 375], [750, 324], [844, 390], [932, 430], [956, 440], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await wait(250);
    const wrong = await page.evaluate(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const [action, jump, settings, message, stick] = ['action', 'jump', 'settings-open', 'message', 'stick'].map(box);
      const found = [];
      const apart = (a, b) => Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) - a.width / 2 - b.width / 2;
      if (apart(action, jump) < 8) found.push(`touches Jump, ${apart(action, jump).toFixed(0)}`);
      if (apart(action, stick) < 8) found.push('touches the joystick');
      if (action.width < 76) found.push('small');
      const thumb = Math.hypot(innerWidth - action.x - action.width / 2, innerHeight - action.y - action.height / 2);
      if (thumb > 200) found.push(`far from the corner, ${thumb.toFixed(0)}`);
      const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      for (const [name, other] of Object.entries({ action, jump, settings, stick })) if (overlap(message, other)) found.push(`the text covers ${name}`);
      if (message.left < 0 || message.right > innerWidth || action.left < innerWidth * 0.42) found.push('out of place');
      return found;
    });
    if (wrong.length) report.push(`${width}x${height}: ${wrong.join(', ')}`);
  }
  await page.setViewportSize({ width: 750, height: 324 });
  await wait(300);
  assert.equal(report.join('; '), '');
  return '8 sizes';
});

await page.evaluate(() => __game.loop.stop());
await check('nobody gets stuck at the new things', async () => {
  const result = await page.evaluate(async () => {
    const { body, interactions } = __game;
    const stuck = [];
    let spots = 0;
    for (const thing of interactions.all) {
      for (let k = 0; k < 16; k++) {
        const angle = (k * Math.PI) / 8;
        const distance = thing.size + 0.7;
        await __game.settleAt(thing.x + Math.sin(angle) * distance, thing.z + Math.cos(angle) * distance, thing.y);
        // Runs against the thing first, so that Aeren ends where it pushes back.
        for (let i = 0; i < 40; i++) body.update(1 / 60, -Math.sin(angle), -Math.cos(angle));
        const [x, y, z] = body.position.toArray();
        let ways = 0;
        for (let turn = 0; turn < 16; turn++) {
          body.position.set(x, y, z);
          body.previous.copy(body.position);
          body.velocity.set(0, 0, 0);
          body.grounded = true;
          for (let i = 0; i < 45; i++) body.update(1 / 60, Math.sin((turn * Math.PI) / 8), Math.cos((turn * Math.PI) / 8));
          if (Math.hypot(body.position.x - x, body.position.z - z) > 1) ways++;
        }
        spots++;
        if (ways < 4) stuck.push(`${thing.id} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${ways}`);
      }
    }
    return { stuck, spots };
  });
  assert.deepEqual(result.stuck, []);
  return `${result.spots} spots, at least 4 of 16 ways out of each`;
});

section = 'end';
await check('no errors were logged', async () => assert.deepEqual(problems, []));

await browser.close();
await server.close();
console.log(failed ? `\n${failed} checks failed` : '\nAll checks passed');
process.exitCode = failed ? 1 : 0;
