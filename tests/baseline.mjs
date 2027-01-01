// Compares the production build with the recorded behavior of release 2.5, which must not change during the optimization.
//   node tests/baseline.mjs record <folder>   writes values.json and pictures of this build
//   node tests/baseline.mjs check <folder> [part]   compares this build with a recorded one
//   node tests/baseline.mjs measure <file.json> [map|routes]   draw calls, triangles, frame times and memory in Chrome; `map` leaves out the frame times, `routes` everything else
// RATE=1 does the streaming walk at full speed instead of a quarter of it; STEPS=<file> adds its numbers to a file.
// Parts of `check`: objects, state, time, collision, recovery, streaming, hidden, pictures. Run "npm run build" first.
import assert from 'node:assert/strict';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [mode = 'check', target = 'test-output/baseline', part = 'all'] = process.argv.slice(2);
const port = { record: 4301, check: 4302, measure: 4303 }[mode];
const server = await preview({ preview: { port } });
const url = `${server.resolvedUrls.local[0]}#test`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
});
const problems = [];

/** A fresh page. With `still`, nothing moves by itself, so that two runs are exactly alike. */
async function open({ still = true, scale = 3 } = {}) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  if (still) await page.addInitScript(() => { window.requestAnimationFrame = () => 1; });
  await page.goto(url);
  await page.waitForFunction(() => globalThis.__game, null, { timeout: 60_000, polling: 50 });
  await page.evaluate(helpers);
  return page;
}

/** Runs in the page. Adds what the tests share to __game. */
function helpers() {
  const g = __game;
  g.fetchSites = async () => {
    for (let i = 0; i < 400 && g.sites.state !== 'ready'; i++) {
      g.sites.update(0.1, { x: 95, y: 5, z: 25 }, g.view.camera.position);
      await new Promise((done) => setTimeout(done, 20));
    }
    if (g.sites.state !== 'ready') throw new Error('the models of the ruins did not load');
  };
  g.goTo = (x, z, floor = false) => {
    g.body.place(x, z);
    if (floor) g.body.position.y = g.terrain.heightAt(x, z, -99);
    g.body.previous.copy(g.body.position);
    g.stream.settle(g.body.position);
    g.sites.settle(g.body.position);
    g.view.snap(g.body.position);
  };
  g.frames = (count, right = 0, forward = 0) => {
    for (let i = 0; i < count; i++) {
      g.update(1 / 60, { right, forward });
      g.beforeRender(1, 1 / 60);
    }
  };
  g.hash = (numbers) => {
    let value = 2166136261;
    for (const number of numbers) value = Math.imul(value ^ Math.round(number * 1000), 16777619) >>> 0;
    return value.toString(16);
  };
  g.random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Everything about the 14 things that a player could have changed. */
  g.states = () => {
    const pools = g.torches.group.children[0].material.uniforms.power.value;
    return {
      chests: ['chest-cave', 'chest-falls', 'chest-cellar'].map((id) => +g.chests.openness(id).toFixed(3)),
      gate: [g.gate.pulled, g.gate.isOpen, +g.gate.raised.toFixed(3)],
      torches: pools.map((power) => +power.toFixed(3)),
      altar: [g.altar.awake, +g.altar.power.toFixed(3)],
      offered: Object.fromEntries(g.interactions.all.map(({ id, enabled }) => [id, enabled ? enabled() : true])),
      labels: Object.fromEntries(g.interactions.all.map(({ id, label }) => [id, typeof label === 'function' ? label() : label])),
    };
  };
}

let failed = 0;
const wanted = (name) => mode === 'check' && (part === 'all' || part === name);
/** With `goal`, a failure is a known gap of release 2.5 that a later step closes. It is shown, but does not count. */
async function check(name, run, goal = false) {
  try {
    const detail = await run();
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } catch (error) {
    if (!goal) failed++;
    console.log(`${goal ? 'OPEN' : 'FAIL'}  ${name}  ${error.message.split('\n').slice(0, 6).join(' ')}`);
  }
}

// ---------------------------------------------------------------- what is recorded

/** Identity, position and reach of everything that can be used, the reach measured from 16 sides. */
const readObjects = (page) => page.evaluate(async () => {
  const g = __game;
  await g.fetchSites();
  const list = {};
  for (const thing of g.interactions.all) {
    g.goTo(thing.x, thing.z + thing.size + 1, thing.id.startsWith('chest'));
    const reach = [];
    for (let side = 0; side < 16; side++) {
      const angle = (side / 16) * Math.PI * 2;
      let offered = 0;
      // Coming closer step by step until the button appears for this thing. Where a wall is in the way, it never does.
      for (let away = 4; away > 0.3 && !offered; away -= 0.05) {
        const distance = thing.size + away;
        g.body.position.set(thing.x + Math.sin(angle) * distance, thing.y, thing.z + Math.cos(angle) * distance);
        g.body.facing = angle + Math.PI;
        g.interactions.update(1);
        if (g.interactions.target?.id === thing.id) offered = +away.toFixed(2);
      }
      reach.push(offered);
      g.body.position.set(0, 0, 0);
      g.interactions.update(1);
    }
    const value = (field) => (typeof field === 'function' ? field() : field);
    list[thing.id] = {
      position: [thing.x, thing.y, thing.z].map((number) => +number.toFixed(3)),
      size: thing.size, reach: thing.reach, height: thing.height, front: +(thing.front ?? 0).toFixed(3),
      label: value(thing.label), icon: value(thing.icon), gesture: Boolean(thing.gesture), offeredFrom: reach,
    };
  }
  return list;
});

/** Everything solid in the world, where the ground is, what blocks the view, and the exact way of 48 blind runs. */
const readCollision = (page) => page.evaluate(async () => {
  const g = __game;
  await g.fetchSites();
  const groups = {};
  const add = g.collision.add.bind(g.collision);
  g.collision.add = (name, solids) => {
    groups[name] = solids.map(({ kind, geometry }) => {
      const position = geometry.getAttribute('position').array;
      const index = geometry.getIndex()?.array;
      return `${kind} ${(index ?? position).length} ${g.hash(position)} ${index ? g.hash(index) : ''}`;
    }).sort();
    return add(name, solids);
  };
  g.goTo(-400, -400);
  const ground = [];
  const sight = [];
  const random = g.random(7);
  const from = g.body.position.clone();
  const to = from.clone();
  for (let cz = -8; cz < 8; cz++) {
    for (let cx = -8; cx < 8; cx++) {
      const [x, z] = [cx * 20 + 10, cz * 20 + 10];
      g.goTo(x, z);
      for (let i = 0; i < 60; i++) {
        const [px, pz] = [x + random() * 20 - 10, z + random() * 20 - 10];
        ground.push(g.collision.groundAt(px, pz, g.heightAt(px, pz) + 3), g.collision.groundAt(px, pz, g.heightAt(px, pz, -99) + 1));
        from.set(px, g.heightAt(px, pz) + 1.3, pz);
        to.set(px + random() * 16 - 8, from.y + random() * 2 - 1, pz + random() * 16 - 8);
        sight.push(g.collision.clearFraction(from, to));
      }
    }
  }
  const runs = [];
  const starts = [[0, 0], [-60, 20], [-85, 62], [-66, 50], [-102, 75], [20, 20], [40, -10], [75, 15], [95, 25], [92, 30], [104, -35], [60, -110], [-87, -70], [-88, -85, true], [60, -116, true], [97, 15, true]];
  for (const start of starts) {
    for (let run = 0; run < 3; run++) {
      g.goTo(...start);
      const way = [];
      for (let k = 0; k < 12; k++) {
        const angle = random() * Math.PI * 2;
        if (random() < 0.4) g.body.requestJump();
        for (let i = 0; i < 50; i++) {
          g.body.update(1 / 60, Math.sin(angle), Math.cos(angle));
          if (i % 10 === 0) g.stream.settle(g.body.position);
        }
        way.push(...g.body.position.toArray());
      }
      runs.push(g.hash(way));
    }
  }
  const names = Object.keys(groups).sort();
  return { groups: Object.fromEntries(names.map((name) => [name, groups[name]])), ground: g.hash(ground), sight: g.hash(sight), runs, probes: ground.length + sight.length };
});

/** Camera positions of the reference pictures: x, z, direction of view, tilt, distance, on the floor of a cave. */
const VIEWS = {
  start: [0, 0, 0.4, 0.3, 6],
  'forest-road': [-30, 12, 1.4, 0.2, 7],
  'village-square': [-85, 62, 2.6, 0.25, 8],
  'village-busiest': [-85, 45, Math.PI, 0.2, 6],
  'village-from-afar': [-56, 30, -2.4, 0.1, 9],
  'village-well-close': [-82, 57, 1.1, 0.35, 4],
  'wooden-bridge': [-27, 70, -0.9, 0.3, 8],
  'river-and-stone-bridge': [44, -4, -0.6, 0.25, 9],
  waterfall: [58, -74, 0.1, 0.05, 9],
  'falls-cave': [60, -114, 0.2, 0.2, 4, true],
  'forest-cave-mouth': [-85, -66, 0.1, 0.15, 7],
  'forest-cave': [-91, -90, 0.3, 0.2, 5, true],
  'forest-cave-looking-out': [-88, -82, Math.PI, 0.1, 5, true],
  'ruins-gate': [74, 15, -1.3, 0.15, 8],
  'ruins-court': [97, 31, 0.9, 0.2, 8],
  'ruins-heaviest': [96, 29, Math.PI, 0.2, 6],
  'stairs-down': [103, 33, 0, 0.4, 6],
  cellar: [97, 15, 0.5, 0.2, 5, true],
  'secret-garden': [104, -34, 2.6, 0.2, 7],
  viewpoint: [-8, -84, 2.4, 0.1, 9],
};
const LEVELS = { low: ['village-busiest', 'ruins-court', 'forest-cave'], high: ['village-busiest', 'ruins-court', 'waterfall'], medium: Object.keys(VIEWS) };

/** Pictures without the buttons. Everything that moves is set to the same moment. */
async function takePictures(folder) {
  const calls = {};
  await mkdir(folder, { recursive: true });
  for (const awake of [false, true]) {
    for (const [level, names] of Object.entries(LEVELS)) {
      // The second round shows the ruins with everything lit, open and awake.
      const chosen = awake ? (level === 'medium' ? ['ruins-gate', 'ruins-court', 'cellar'] : []) : names;
      if (!chosen.length) continue;
      const page = await open();
      await page.evaluate(() => __game.fetchSites());
      // Playwright's own taps wait for frames, and there are none.
      await page.evaluate((name) => document.querySelector(`[data-quality=${name}]`).click(), level);
      for (const name of chosen) {
        const file = `${level}-${name}${awake ? '-awake' : ''}`;
        const [data, draws, triangles] = await page.evaluate(([[x, z, yaw, pitch, distance, floor], wake]) => {
          const g = __game;
          if (wake && !g.altar.awake) {
            for (const thing of g.interactions.all) if (!thing.id.startsWith('sign')) thing.act();
            g.frames(400);
          }
          g.goTo(x, z, floor);
          g.body.facing = yaw + Math.PI * 0.8;
          Object.assign(g.view, { yaw, pitch });
          g.view.zoom(distance / g.view.distance);
          g.frames(120);
          Object.assign(g.view, { yaw, pitch });
          g.frames(60);
          g.scene.traverse((node) => {
            const uniforms = node.material?.uniforms;
            if (uniforms?.time) uniforms.time.value = 5;
          });
          const sails = g.scene.getObjectByName('Village').children[0];
          sails.rotation.z = 0.3;
          // Aeren breathes. The pose depends on how long the page has been open, so the model steps aside.
          g.model.root.visible = false;
          g.renderer.render(g.scene, g.view.camera);
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [g.renderer.domElement.width, g.renderer.domElement.height];
          canvas.getContext('2d').drawImage(g.renderer.domElement, 0, 0);
          const { calls: draws, triangles } = g.renderer.info.render;
          return [canvas.toDataURL('image/png').split(',')[1], draws, triangles];
        }, [VIEWS[name], awake]);
        await writeFile(`${folder}/${file}.png`, Buffer.from(data, 'base64'));
        calls[file] = [draws, triangles];
      }
      await page.close();
    }
  }
  return calls;
}

if (mode === 'record') {
  await mkdir(target, { recursive: true });
  const first = await open();
  const objects = await readObjects(first);
  await first.close();
  const second = await open();
  const collision = await readCollision(second);
  await second.close();
  const pictures = await takePictures(`${target}/pictures`);
  await writeFile(`${target}/values.json`, `${JSON.stringify({ objects, collision, pictures }, null, 1)}\n`);
  console.log(`Recorded ${Object.keys(objects).length} things, ${Object.keys(collision.groups).length} groups of solids, ${collision.probes} probes, ${Object.keys(pictures).length} pictures`);
}

// ---------------------------------------------------------------- the same as release 2.5

const recorded = mode === 'check' ? JSON.parse(await readFile(`${target}/values.json`, 'utf8')) : null;

if (wanted('objects')) {
  await check('all 14 things keep their name, place, reach and label', async () => {
    const page = await open();
    const now = await readObjects(page);
    await page.close();
    assert.equal(Object.keys(now).length, 14);
    for (const [id, thing] of Object.entries(recorded.objects)) assert.deepEqual(now[id], thing, `${id} has changed`);
    assert.deepEqual(Object.keys(now), Object.keys(recorded.objects));
    return Object.keys(now).join(', ');
  });

  await check('each of the 14 things does what it should when it is used', async () => {
    const page = await open();
    const report = await page.evaluate(async () => {
      const g = __game;
      await g.fetchSites();
      const panel = document.getElementById('message');
      const done = {};
      for (const { id, x, z, y, size, front } of g.interactions.all) {
        const turn = front ?? 0;
        g.goTo(x + Math.sin(turn) * (size + 0.7), z + Math.cos(turn) * (size + 0.7));
        g.body.position.y = g.collision.groundAt(g.body.position.x, g.body.position.z, y + 0.3);
        g.body.facing = turn + Math.PI;
        g.frames(40);
        const before = JSON.stringify(g.states());
        const offered = g.interactions.target?.id === id;
        const used = g.interactions.use(id);
        const text = panel.hidden ? '' : panel.innerText;
        g.frames(300);
        const s = g.states();
        const works = id.startsWith('sign') ? text.length > 10 && g.signs.reading === id
          : id.startsWith('chest') ? g.chests.openness(id) === 1 && !s.offered[id]
          : id === 'lever' ? g.gate.isOpen && !s.offered[id]
          : id === 'altar' ? g.altar.power === 1 && !s.offered[id]
          : s.torches[Number(id.at(-1)) - 1] === 1 && s.labels[id] !== JSON.parse(before).labels[id];
        done[id] = { offered, used, works };
        g.signs.close();
      }
      // Torches can be put out again, and a second try at what is used up does nothing.
      for (const id of ['torch-1', 'torch-2', 'torch-3', 'torch-4']) g.interactions.get(id).act();
      g.frames(200);
      return { done, out: g.states().torches, rejected: g.interactions.use('lever') };
    });
    await page.close();
    for (const [id, result] of Object.entries(report.done)) assert.deepEqual(result, { offered: true, used: true, works: true }, `${id}: ${JSON.stringify(result)}`);
    assert.deepEqual(report.out, [0, 0, 0, 0]);
    assert.equal(report.rejected, false);
    return `${Object.keys(report.done).length} used`;
  });
}

if (wanted('state')) {
  await check('opened, lit and woken things stay so when their surroundings are removed and built again', async () => {
    const page = await open();
    const result = await page.evaluate(async () => {
      const g = __game;
      await g.fetchSites();
      // One torch stays out, so that "all the same" would be noticed.
      for (const { id, act } of g.interactions.all) if (!id.startsWith('sign') && id !== 'torch-3') act();
      g.goTo(95, 25);
      g.frames(400);
      const before = g.states();
      const far = [[-140, 140], [140, 140], [-87, -85], [0, 0], [60, -116], [-140, -140]];
      const counts = [];
      for (let round = 0; round < 3; round++) {
        for (const spot of far) {
          const removed = [g.stream.stats.removed, g.sites.stats.removed];
          g.goTo(...spot);
          g.frames(90);
          counts.push([g.stream.stats.removed - removed[0], g.sites.stats.removed - removed[1]]);
          if (JSON.stringify(g.states()) !== JSON.stringify(before)) throw new Error(`changed at ${spot}: ${JSON.stringify(g.states())}`);
        }
      }
      // Changing the graphics builds the world again, too.
      for (const view of [50, 88, 70]) {
        g.setQuality({ shadowSize: view === 50 ? 0 : 1024, grass: view > 50, view });
        g.goTo(-140, 140);
        g.goTo(95, 25);
        g.frames(60);
      }
      const after = g.states();
      // What the eye sees: the gate is out of the way, lids are up, the light is there.
      const seen = { gate: g.gate.group.children.filter((mesh) => mesh.visible).length, light: g.altar.group.children.filter((mesh) => mesh.visible).length, pools: g.torches.group.children[0].visible };
      g.goTo(95.8, 14, true);
      g.frames(30);
      const lids = g.chests.group.children.filter((mesh) => mesh.visible && !mesh.isSprite).map((mesh) => +mesh.rotation.x.toFixed(2));
      return { before, after, removed: counts.reduce((sum, pair) => [sum[0] + pair[0], sum[1] + pair[1]], [0, 0]), seen, lids };
    });
    await page.close();
    assert.deepEqual(result.after, result.before);
    assert.deepEqual(result.before.torches, [1, 1, 0, 1]);
    assert.ok(result.removed[0] > 300 && result.removed[1] >= 10, `only ${result.removed} pieces were removed`);
    assert.deepEqual(result.seen, { gate: 1, light: 3, pools: true });
    assert.ok(result.lids.length === 1 && Math.abs(result.lids[0]) > 1, `lids ${result.lids}`);
    return `${result.removed[0]} pieces of the world and ${result.removed[1]} places removed on the way`;
  });
}

if (wanted('time')) {
  await check('mechanisms run on game time, whether or not they are near, drawn or built', async () => {
    const page = await open();
    const curves = {};
    for (const where of ['beside', 'far']) {
      await page.reload();
      await page.waitForFunction(() => globalThis.__game, null, { polling: 50 });
      await page.evaluate(helpers);
      curves[where] = await page.evaluate(async (place) => {
        const g = __game;
        await g.fetchSites();
        g.goTo(95, 25);
        g.frames(5);
        for (const { id, act } of g.interactions.all) if (!id.startsWith('sign')) act();
        if (place === 'far') g.goTo(-140, 140);
        const curve = [];
        for (let i = 0; i < 24; i++) {
          g.frames(15);
          const { chests, gate, torches, altar } = g.states();
          curve.push([...chests, gate[2], gate[1], ...torches, altar[1]]);
        }
        return { curve, chunksNear: Math.hypot(g.body.position.x - 95, g.body.position.z - 25) < 60 };
      }, where);
    }
    await page.close();
    assert.ok(curves.beside.chunksNear && !curves.far.chunksNear);
    assert.deepEqual(curves.far.curve, curves.beside.curve);
    const last = curves.far.curve.at(-1);
    assert.deepEqual(last, [1, 1, 1, 4.11, true, 1, 1, 1, 1, 1]);
    const half = curves.far.curve.find((row) => row[3] > 0 && row[3] < 4.11);
    assert.ok(half, 'the gate was never seen on its way');
    return 'the same curve over 6 s beside the gate and 260 units away';
  });

  await check('game time stands still in the background and goes on afterwards', async () => {
    const page = await open({ still: false, scale: 1 });
    const hide = (value) => page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    const raised = () => page.evaluate(() => __game.gate.raised);
    await page.evaluate(() => __game.interactions.get('lever').act());
    await page.waitForFunction(() => __game.gate.raised > 0.3);
    await hide(true);
    const before = await raised();
    await page.waitForTimeout(3500);
    const during = await raised();
    await hide(false);
    await page.waitForFunction(() => __game.gate.isOpen, null, { timeout: 20_000 });
    await page.close();
    assert.equal(during, before);
    assert.ok(before < 4);
    return `stopped at ${before.toFixed(2)} of 4.11 units for 3.5 s`;
  });
}

if (wanted('collision')) {
  await check('everything solid is exactly where it was', async () => {
    const page = await open();
    const now = await readCollision(page);
    await page.close();
    const then = recorded.collision;
    assert.deepEqual(Object.keys(now.groups), Object.keys(then.groups));
    for (const [name, solids] of Object.entries(then.groups)) assert.deepEqual(now.groups[name], solids, `solids of ${name} have changed`);
    assert.equal(now.ground, then.ground, 'the ground has changed');
    assert.equal(now.sight, then.sight, 'what blocks the view has changed');
    assert.deepEqual(now.runs, then.runs, 'the same run ends somewhere else');
    return `${Object.values(now.groups).flat().length} solids in ${Object.keys(now.groups).length} groups, ${now.probes} probes, ${now.runs.length} runs of 10 s`;
  });
}

if (wanted('recovery')) {
  /** Opens everything in the courtyard, then takes the graphics memory away. */
  const lose = async (page) => {
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
      const g = __game;
      g.loop.stop();
      await g.fetchSites();
      for (const { id, act } of g.interactions.all) if (!id.startsWith('sign') && id !== 'torch-3') act();
      g.goTo(93.6, 28.9);
      g.body.facing = 2.23;
      g.frames(400);
      g.loop.start();
      g.lost = g.renderer.getContext().getExtension('WEBGL_lose_context');
      g.before = g.states();
      g.lost.loseContext();
    });
  };
  /** Joystick, camera, jump and Action with real fingers, and a picture that is not empty. */
  const playsOn = async (page) => {
    const fingers = await page.context().newCDPSession(page);
    const touch = (type, points) => fingers.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const read = () => page.evaluate(() => ({ x: __game.body.position.x, z: __game.body.position.z, yaw: __game.view.yaw, jumps: __game.body.jumps, frame: __game.renderer.info.render.frame, triangles: __game.renderer.info.render.triangles, same: JSON.stringify(__game.states()) === JSON.stringify(__game.before), lost: __game.renderer.getContext().isContextLost(), error: __game.renderer.getContext().getError() }));
    const center = (id) => page.locator(id).evaluate((element) => { const box = element.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; });
    const colors = await page.evaluate(() => {
      const g = __game;
      g.renderer.render(g.scene, g.view.camera);
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [64, 32];
      const context = canvas.getContext('2d');
      context.drawImage(g.renderer.domElement, 0, 0, 64, 32);
      const { data } = context.getImageData(0, 0, 64, 32);
      const set = new Set();
      for (let i = 0; i < data.length; i += 4) set.add(`${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`);
      return set.size;
    });
    assert.ok(colors > 25, `the picture has only ${colors} colors`);
    const start = await read();
    assert.ok(start.same, 'something in the world was reset');
    assert.equal(start.lost, false);
    assert.equal(start.error, 0);
    await page.locator('#action').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400);
    const uses = await page.evaluate(() => __game.interactions.uses);
    await touch('touchStart', [await center('#action')]);
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => __game.interactions.uses), uses + 1, 'the Action button did nothing');
    await touch('touchStart', [[110, 280]]);
    await touch('touchMove', [[110, 210]]);
    await touch('touchStart', [[110, 210], [520, 120]]);
    await touch('touchMove', [[110, 210], [600, 120]]);
    await page.waitForTimeout(700);
    await touch('touchEnd', []);
    await touch('touchStart', [await center('#jump')]);
    await page.waitForTimeout(250);
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    const end = await read();
    assert.ok(Math.hypot(end.x - start.x, end.z - start.z) > 0.5, 'the joystick did nothing');
    assert.ok(Math.abs(end.yaw - start.yaw) > 0.2, 'the camera did not turn');
    assert.equal(end.jumps, start.jumps + 1, 'the jump did nothing');
    assert.ok(end.frame > start.frame);
  };

  await check('after lost graphics memory the same world is back, and every control works', async () => {
    const page = await open({ still: false, scale: 1 });
    await lose(page);
    await page.locator('#notice').waitFor({ state: 'visible', timeout: 3000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => __game.lost.restoreContext());
    await page.locator('#notice').waitFor({ state: 'hidden', timeout: 5000 });
    assert.ok(await page.locator('#error').isHidden());
    await playsOn(page);
    await page.close();
  });

  await check('without recovery the error stays, with a button that loads the page again', async () => {
    const page = await open({ still: false, scale: 1 });
    await lose(page);
    await page.locator('#error').waitFor({ state: 'visible', timeout: 9000 });
    await page.waitForTimeout(3000);
    assert.ok(await page.locator('#error').isVisible(), 'the error went away although nothing was restored');
    await page.locator('#error-reload').tap();
    await page.waitForFunction(() => globalThis.__game && !globalThis.__game.before, null, { timeout: 30_000 });
    assert.ok(await page.locator('#error').isHidden());
    await page.close();
  });

  // Release 2.5 keeps its error screen here. This is the goal of step 5.
  await check('when the memory comes back late, the error goes away and the game goes on', async () => {
    const page = await open({ still: false, scale: 1 });
    await lose(page);
    await page.locator('#error').waitFor({ state: 'visible', timeout: 9000 });
    await page.evaluate(() => __game.lost.restoreContext());
    await page.locator('#error').waitFor({ state: 'hidden', timeout: 5000 });
    await playsOn(page);
    await page.close();
  }, true);
}

if (wanted('streaming')) {
  await check('on a phone a quarter as fast, everything is there before Aeren comes, in every chunk', async () => {
    const page = await open({ scale: 1 });
    const session = await page.context().newCDPSession(page);
    await page.evaluate(() => __game.fetchSites());
    await session.send('Emulation.setCPUThrottlingRate', { rate: +(process.env.RATE ?? 4) });
    const result = await page.evaluate(async (speed) => {
      const g = __game;
      const report = { frames: 0, chunks: new Set(), late: 0, missing: 0, placesMissing: 0, nearestGap: 999, heaps: [], sizes: [], laps: [] };
      const heap = async () => {
        for (let i = 0; i < 2; i++) {
          gc();
          await new Promise((done) => setTimeout(done, 60));
        }
        return +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
      };
      for (let lap = 0; lap < 2; lap++) {
        g.goTo(-148, -148);
        g.stream.stats.late = g.sites.stats.late = 0;
        g.work.stats.slowest = g.work.stats.over8 = g.work.stats.steps = g.work.stats.total = 0;
        // Up and down through the middle of every chunk, then across at 30 pictures a second, where each has to do twice as much.
        const stride = speed / (lap ? 30 : 60);
        for (let row = 0; row < 16; row++) {
          const middle = (number) => Math.min(Math.max((number - 8) * 20 + 10, -149), 149);
          const line = middle(row);
          for (let way = -149; way < 149; way += stride) {
            const [x, z] = [row % 2 ? -way : way, line];
            const spot = lap ? [z, x] : [x, z];
            g.body.place(...spot);
            g.body.previous.copy(g.body.position);
            g.beforeRender(1, stride / speed);
            report.frames++;
            report.chunks.add(spot.map((value) => Math.floor(value / 20)).join());
            if (!g.stream.isReady(g.body.position, 12)) report.missing++;
            if (!g.sites.isReady(g.body.position, 5)) report.placesMissing++;
            if (report.frames % 20 === 0) {
              for (let angle = 0; angle < 6.28; angle += 0.2) {
                for (let away = 20; away < 66; away += 5) {
                  const [px, pz] = [spot[0] + Math.sin(angle) * away, spot[1] + Math.cos(angle) * away];
                  if (Math.max(Math.abs(px), Math.abs(pz)) < 150 && !g.stream.hasGround(px, pz)) report.nearestGap = Math.min(report.nearestGap, away);
                }
              }
              g.renderer.render(g.scene, g.view.camera);
              await new Promise((done) => setTimeout(done));
            }
          }
          // The next line begins here, so the step to it is a short walk, not a jump.
          for (let at = line; row < 15 && at < middle(row + 1); at += stride) {
            const edge = row % 2 ? -149 : 149;
            g.body.place(...(lap ? [at, edge] : [edge, at]));
            g.body.previous.copy(g.body.position);
            g.beforeRender(1, 1 / 60);
          }
        }
        report.late += g.stream.stats.late + g.sites.stats.late;
        const { slowest, over8, steps, total } = g.work.stats;
        report.laps.push({ steps, slowest: +slowest.toFixed(1), over8, average: +(total / steps).toFixed(3) });
        g.goTo(0, 0);
        g.renderer.render(g.scene, g.view.camera);
        report.heaps.push(await heap());
        report.sizes.push([g.stream.size, g.collision.size, g.renderer.info.memory.geometries].join('/'));
      }
      const { slowest, over8, steps, total } = g.work.stats;
      return { ...report, chunks: report.chunks.size, slowest: +slowest.toFixed(1), over8, steps, average: +(total / steps).toFixed(2) };
    }, 7);
    await page.close();
    if (process.env.STEPS) await appendFile(process.env.STEPS, `${JSON.stringify({ rate: +(process.env.RATE ?? 4), ...result })}\n`);
    const text = `${result.chunks} chunks along and across, ${result.frames} frames; ground or collision missing within 12 units in ${result.missing}, places in ${result.placesMissing}, finished in haste ${result.late} times; nearest ground not yet there ${result.nearestGap === 999 ? 'beyond 65' : result.nearestGap} units away; ${result.steps} steps in the last lap, longest ${result.slowest} ms, average ${result.average} ms, ${result.over8} over 8 ms; memory ${result.heaps.join(' then ')} MB, chunks/collision/geometries ${result.sizes.join(' then ')}`;
    assert.equal(result.chunks, 256, text);
    assert.equal(result.missing + result.placesMissing + result.late, 0, text);
    assert.equal(...result.sizes.map((size) => size.split('/').slice(0, 2).join()), text);
    // Now and then the browser itself pauses in the middle of a step. No step is heavy by itself.
    assert.ok(result.over8 < result.steps / 2000, text);
    assert.ok(result.heaps[1] < result.heaps[0] + 1.5, text);
    return text;
  });
}

if (wanted('hidden')) {
  /** Ways through every mouth, with the camera behind Aeren: [x, z, inside]. Each is walked in both directions. */
  const WAYS = {
    'forest cave': [[-87, -58], [-87, -76, true], [-88.5, -83, true], [-92, -92, true], [-84, -96.5, true], [-77, -95.5, true], [-75, -89, true]],
    'room under the ruins': [[97.5, 33.5], [99, 34.6], [103, 34.6], [103, 31], [103, 24], [103, 20, true], [103, 15, true], [96, 13.5, true], [93.5, 15.5, true]],
    'cave behind the waterfall': [[47, -89], [47.6, -98], [50, -105], [50.4, -111], [51, -116, true], [55, -118, true], [60, -117, true], [61, -111, true], [60.7, -108, true]],
    'tunnel to the hidden garden': [[102.5, -3], [104, -11], [104, -17], [104.2, -20, true], [104, -25], [104, -30]],
  };
  await check('leaving out what is hidden never changes a picture', async () => {
    const page = await open({ scale: 0.5 });
    const report = await page.evaluate(async (ways) => {
      const g = __game;
      await g.fetchSites();
      g.setQuality({ shadowSize: 1024, grass: true, view: 70 });
      const { renderer, scene, view } = g;
      const gl = renderer.getContext();
      const sun = scene.children.find((node) => node.isDirectionalLight);
      const size = gl.drawingBufferWidth * gl.drawingBufferHeight * 4;
      const [less, all] = [new Uint8Array(size), new Uint8Array(size)];
      const result = {};
      let part;
      const draw = (pixels) => {
        renderer.render(scene, view.camera);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return [renderer.info.render.calls, renderer.info.render.triangles];
      };
      /** Whether a line through this pixel, or one of its corners, meets something left out before anything that is drawn. */
      const isHiddenInFront = (pixel) => {
        const { camera } = view;
        const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const [a, b, c, normal, spot, ray] = Array.from({ length: 6 }, () => camera.position.clone());
        return [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].some(([dx, dy]) => {
          ray.set((((pixel % width) + dx) / width) * 2 - 1, ((Math.floor(pixel / width) + dy) / height) * 2 - 1, 0.5).unproject(camera).sub(camera.position).normalize();
          const nearest = { drawn: Infinity, hidden: Infinity };
          // Ground without a cave under it has no groups. Bushes that bend are left out.
          [...g.stream.group.children, ...g.sites.group.children].forEach(({ isMesh, visible, matrixAutoUpdate, geometry }) => {
            if (!isMesh || !visible || matrixAutoUpdate) return;
            const groups = geometry.userData.groups ?? [{ start: 0, count: geometry.index.count }];
            const [index, position] = [geometry.index.array, geometry.attributes.position.array];
            groups.slice(0, geometry.userData.shown ?? 1).forEach(({ start, count, hollow, inside }) => {
              for (let k = start; k < start + count; k += 3) {
                a.fromArray(position, index[k] * 3);
                b.fromArray(position, index[k + 1] * 3).sub(a);
                c.fromArray(position, index[k + 2] * 3).sub(a);
                const slope = normal.crossVectors(b, c).dot(ray);
                if (slope >= 0) continue;
                const distance = a.clone().sub(camera.position).dot(normal) / slope;
                if (distance < camera.near) continue;
                spot.copy(camera.position).addScaledVector(ray, distance).sub(a);
                const [bb, bc, cc, sb, sc] = [b.dot(b), b.dot(c), c.dot(c), spot.dot(b), spot.dot(c)];
                const [u, v] = [(cc * sb - bc * sc) / (bb * cc - bc * bc), (bb * sc - bc * sb) / (bb * cc - bc * bc)];
                if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
                const side = hollow || (inside && k < start + inside.count) ? 'hidden' : 'drawn';
                nearest[side] = Math.min(nearest[side], distance);
              }
            });
          });
          return nearest.hidden < nearest.drawn - 0.01;
        });
      };
      /** Draws the picture as the game does, then with everything that exists, and compares every pixel. */
      const compare = (where) => {
        const paused = !sun.shadow.autoUpdate;
        if (paused) {
          // The old shadows must not be seen anywhere, so they are replaced by wrong ones first.
          sun.position.x += 3;
          sun.shadow.needsUpdate = true;
          renderer.render(scene, view.camera);
          sun.position.x -= 3;
        }
        const now = draw(less);
        const groups = [];
        scene.traverse((node) => node.geometry?.userData.groups && groups.push(...node.geometry.userData.groups));
        const kept = groups.map(({ hollow, inside }) => ({ hollow, inside }));
        for (const group of groups) group.hollow = group.inside = undefined;
        sun.shadow.autoUpdate = true;
        const full = draw(all);
        groups.forEach((group, i) => Object.assign(group, kept[i]));
        sun.shadow.autoUpdate = !paused;
        const pixels = [];
        for (let i = 0; i < size; i += 4) if (less[i] !== all[i] || less[i + 1] !== all[i + 1] || less[i + 2] !== all[i + 2]) pixels.push(i / 4);
        part.pictures++;
        if (paused) part.paused++;
        if (full[1] > now[1]) part.fewer++;
        part.calls = Math.max(part.calls, full[0] - now[0]);
        part.triangles = Math.max(part.triangles, full[1] - now[1]);
        if (!pixels.length) return;
        // Triangles seen edge-on can leave a stray dot on what covers them. Such a dot is no loss, so every pixel that
        // differs is looked up: what lies there in front must be something that is still drawn.
        const missing = pixels.length > 200 ? pixels.length : pixels.filter(isHiddenInFront).length;
        if (missing) part.wrong.push([where, missing]);
        part.dots = Math.max(part.dots, pixels.length);
        if (pixels.length) part.dotted++;
      };
      const begin = (name) => { part = result[name] = { pictures: 0, paused: 0, fewer: 0, calls: 0, triangles: 0, dots: 0, dotted: 0, wrong: [] }; };
      const at = ({ x, y, z }) => [x, y, z].map((value) => value.toFixed(1)).join(', ');
      const walk = (way) => {
        g.goTo(way[0][0], way[0][1], way[0][2]);
        g.frames(60);
        let frame = 0;
        for (const [x, z] of way.slice(1)) {
          for (let i = 0; i < 700 && Math.hypot(x - g.body.position.x, z - g.body.position.z) > 0.5; i++) {
            const [dx, dz] = [x - g.body.position.x, z - g.body.position.z];
            const want = Math.atan2(-dx, -dz);
            view.yaw += Math.atan2(Math.sin(want - view.yaw), Math.cos(want - view.yaw)) * 0.04;
            const length = Math.hypot(dx, dz);
            g.body.update(1 / 60, dx / length, dz / length);
            g.beforeRender(1, 1 / 60);
            if (frame++ % 3 === 0) compare(`Aeren ${at(g.body.position)} camera ${at(view.camera.position)}`);
          }
          if (Math.hypot(x - g.body.position.x, z - g.body.position.z) > 0.5) throw new Error(`stuck on the way to ${x}, ${z}, at ${at(g.body.position)}`);
        }
      };
      for (const [name, way] of Object.entries(ways)) {
        begin(name);
        walk(way);
        // What is opened inside stays open on the way out and back.
        for (const { id, act, x, z } of g.interactions.all) if (id.startsWith('chest') && Math.hypot(x - g.body.position.x, z - g.body.position.z) < 30) act();
        g.frames(200);
        const before = JSON.stringify(g.states());
        walk([...way].reverse());
        g.frames(30);
        walk(way);
        if (JSON.stringify(g.states()) !== before) throw new Error(`something changed in the ${name}`);
      }
      // The camera anywhere around the caves, also where the game never puts it: high up, close to the mouths, in every corner.
      const random = g.random(11);
      const center = { 'forest cave': [-87, -84], 'room under the ruins': [99, 20], 'cave behind the waterfall': [56, -110], 'tunnel to the hidden garden': [104, -18] };
      for (const [name, [cx, cz]] of Object.entries(center)) {
        begin(`any camera, ${name}`);
        let [bx, bz] = [cx, cz];
        for (let i = 0; i < 400; i++) {
          if (i % 10 === 0) {
            // Aeren is never far from the camera, or the world around it would not exist.
            const reach = i % 20 ? 14 : 40;
            [bx, bz] = [cx + (random() - 0.5) * 2 * reach, Math.max(cz + (random() - 0.5) * 2 * reach, -125)];
            g.goTo(bx, bz, i % 40 === 0);
            g.frames(3);
            // Aeren's pose reaches the picture with the first drawing after a move.
            renderer.render(scene, view.camera);
          }
          const [x, z] = [bx + (random() - 0.5) * 20, bz + (random() - 0.5) * 20];
          const floor = g.terrain.heightAt(x, z, -99);
          const y = i % 4 === 1 ? floor + 0.4 + random() * 4 : g.heightAt(x, z) + 0.4 + random() * random() * 15;
          view.camera.position.set(x, y, z);
          // Not in the rock, nor so close that the picture would cut into it. The game keeps at least this much space, too.
          if ([-0.5, 0, 0.5].some((dx) => [-0.5, 0, 0.5].some((dz) => y - 0.3 < g.terrain.heightAt(x + dx, z + dz, y) || y + 0.3 > g.terrain.ceilingOver(x + dx, z + dz, y)))) continue;
          // Every second one looks at the cave.
          const turn = random() * Math.PI * 2;
          if (i % 3) view.camera.lookAt(cx + (random() - 0.5) * 16, floor + random() * 4, cz + (random() - 0.5) * 20);
          else view.camera.lookAt(x + Math.sin(turn), y + random() - 0.6, z + Math.cos(turn));
          g.environment.updateShadow(view.camera);
          compare(`camera ${at(view.camera.position)}`);
        }
      }
      return result;
    }, WAYS);
    await page.close();
    for (const [name, { pictures, paused, fewer, calls, triangles, dots, dotted, wrong }] of Object.entries(report)) {
      console.log(`      ${name}: ${pictures} pictures, ${wrong.length} with something missing, ${dotted} without an old stray dot (at most ${dots} pixels in a picture); fewer triangles in ${fewer}, shadows paused in ${paused}; at most ${calls} draw calls and ${triangles} triangles saved`);
    }
    const wrong = Object.values(report).flatMap((part) => part.wrong);
    assert.equal(wrong.length, 0, `something is missing in ${wrong.length} pictures, such as ${wrong.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([where, count]) => `${where} (${count} pixels)`).join('; ')}`);
    assert.ok(Object.values(report).every(({ fewer }) => fewer > 0), 'nothing was left out somewhere');
    return `${Object.values(report).reduce((sum, { pictures }) => sum + pictures, 0)} pictures, nothing that could be seen is missing`;
  });
}

if (wanted('pictures')) {
  await check('pictures from the same places look the same', async () => {
    const folder = 'test-output/pictures';
    const calls = await takePictures(folder);
    const page = await browser.newPage();
    const report = [];
    for (const name of Object.keys(recorded.pictures)) {
      const [before, after] = await Promise.all([`${target}/pictures/${name}.png`, `${folder}/${name}.png`].map(async (file) => `data:image/png;base64,${(await readFile(file)).toString('base64')}`));
      const { mean, changed, worst } = await page.evaluate(async (sources) => {
        const [a, b] = await Promise.all(sources.map(async (source) => {
          const image = await createImageBitmap(await (await fetch(source)).blob());
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }));
        if (a.width !== b.width || a.height !== b.height) throw new Error('the pictures differ in size');
        let sum = 0;
        let count = 0;
        // Differences in one corner would vanish in the average, so the worst block of 32 x 32 counts as well.
        const blocks = new Map();
        for (let i = 0; i < a.data.length; i += 4) {
          const difference = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
          sum += difference;
          if (difference > 12) count++;
          const key = Math.floor((i / 4) % a.width / 32) + 1000 * Math.floor(i / 4 / a.width / 32);
          blocks.set(key, (blocks.get(key) ?? 0) + difference);
        }
        return { mean: sum / (a.data.length / 4), changed: count / (a.data.length / 4), worst: Math.max(...blocks.values()) / 1024 };
      }, [before, after]);
      report.push({ name, mean, changed, worst, draws: [recorded.pictures[name][0], calls[name][0]], triangles: [recorded.pictures[name][1], calls[name][1]] });
    }
    await page.close();
    await writeFile('test-output/pictures.json', JSON.stringify(report, null, 1));
    const odd = report.filter(({ mean, changed, worst }) => mean > 0.5 || changed > 0.005 || worst > 12);
    const top = report.reduce((worst, entry) => (entry.worst > worst.worst ? entry : worst));
    assert.equal(odd.length, 0, `look at ${odd.map(({ name, mean, changed, worst }) => `${name} (average ${mean.toFixed(2)}, ${(changed * 100).toFixed(2)}% changed, worst block ${worst.toFixed(1)})`).join(', ')}`);
    return `${report.length} pictures; largest average difference ${Math.max(...report.map(({ mean }) => mean)).toFixed(3)} of 255, worst block ${top.worst.toFixed(2)} in ${top.name}`;
  });
}

// ---------------------------------------------------------------- measurements

/** From here to there in a straight line at running speed. */
const ROUTES = {
  village: [[-20, 10], [-85, 62]],
  ruins: [[40, -10], [95, 25]],
  cave: [[-40, -10], [-90, -85]],
  falls: [[30, -60], [60, -105]],
};

/** Runs one route at true speed in a fresh page, so that models are fetched on the way, as for a player. */
async function runRoute([from, to], rate) {
  const page = await open({ scale: 1 });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate });
  const result = await page.evaluate(async ([[ax, az], [bx, bz]]) => {
    const g = __game;
    g.goTo(ax, az);
    g.frames(5);
    g.renderer.setPixelRatio(0.1);
    g.renderer.render(g.scene, g.view.camera);
    const long = [];
    new PerformanceObserver((list) => long.push(...list.getEntries().map(({ duration }) => Math.round(duration)))).observe({ type: 'longtask' });
    const length = Math.hypot(bx - ax, bz - az);
    const count = Math.ceil(length / (4.6 / 60));
    const logic = [];
    const draw = [];
    let next = performance.now();
    for (let i = 0; i <= count; i++) {
      const share = i / count;
      g.body.place(ax + (bx - ax) * share, az + (bz - az) * share);
      g.body.previous.copy(g.body.position);
      g.view.yaw = Math.atan2(ax - bx, az - bz);
      const started = performance.now();
      g.update(1 / 60, { right: 0, forward: 0 });
      g.beforeRender(1, 1 / 60);
      const built = performance.now();
      g.renderer.render(g.scene, g.view.camera);
      logic.push(built - started);
      draw.push(performance.now() - built);
      next = Math.max(next + 1000 / 60, performance.now());
      await new Promise((done) => setTimeout(done, Math.max(next - performance.now(), 0)));
    }
    return { logic, draw, long, steps: g.work?.stats, late: g.work && g.stream.stats.late + g.sites.stats.late };
  }, [from, to]);
  await page.close();
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const both = result.logic.map((value, i) => value + result.draw[i]);
  const round = (value) => +value.toFixed(2);
  return {
    frames: both.length, frameMaxAt: both.indexOf(Math.max(...both)), frameMaxLater: round(Math.max(...both.slice(10))),
    worldMax: round(Math.max(...result.logic)), worldOver8: result.logic.filter((value) => value > 8).length, worldAverage: round(sum(result.logic) / both.length),
    frameMax: round(Math.max(...both)), frameOver8: both.filter((value) => value > 8).length, frameAverage: round(sum(both) / both.length),
    longTasks: result.long,
    // The small steps of building, and how often one had to be done at once because Aeren was already there.
    steps: result.steps && { count: result.steps.steps, slowest: round(result.steps.slowest), over8: result.steps.over8, average: round(result.steps.total / result.steps.steps), late: result.late },
  };
}

if (mode === 'measure') {
  const values = { routes: {}, draws: {}, memory: null };
  for (const rate of part === 'map' ? [] : [1, 4]) {
    for (const [name, route] of Object.entries(ROUTES)) {
      const runs = [];
      for (let i = 0; i < 3; i++) runs.push(await runRoute(route, rate));
      values.routes[`${name} x${rate}`] = runs;
      console.log(`${name} x${rate}`, runs.map(({ worldMax, worldOver8, worldAverage, frameMax, frameOver8, frameAverage, longTasks, steps }) => `world ${worldMax}/${worldOver8}/${worldAverage} frame ${frameMax}/${frameOver8}/${frameAverage} long [${longTasks}]${steps ? ` steps ${JSON.stringify(steps).replaceAll('"', '')}` : ''}`).join(' | '));
    }
  }
  if (part === 'routes') {
    await writeFile(target, JSON.stringify(values, null, 1));
    process.exit(0);
  }
  const page = await open({ scale: 1 });
  for (const [level, settings] of Object.entries({ medium: { shadowSize: 1024, grass: true, view: 70 }, low: { shadowSize: 0, grass: false, view: 50 }, high: { shadowSize: 2048, grass: true, view: 88 } })) {
    values.draws[level] = await page.evaluate(async ([quality, coarse]) => {
      const g = __game;
      await g.fetchSites();
      // The heaviest state: everything lit, open and awake.
      if (!g.altar.awake) for (const { id, act } of g.interactions.all) if (!id.startsWith('sign')) act();
      g.setQuality(quality);
      g.renderer.setPixelRatio(0.1);
      const spots = [];
      const step = coarse ? 40 : 20;
      for (let z = -130; z <= 130; z += step) for (let x = -130; x <= 130; x += step) if (g.map.isSafeSpot(x, z)) spots.push([x, z]);
      for (const spot of [[-85, 45], [-66, 34], [-102, 79], [-111, 79], [98, 35], [96, 29], [98, 4], [104, -35], [104, -12], [50, -110], [-88, -85, true], [-92, -94, true], [60, -116, true], [97, 15, true]]) spots.push(spot);
      const list = [];
      for (const [x, z, floor] of spots) {
        g.goTo(x, z, floor);
        g.frames(4);
        // The known heavy spots come last and are looked at from every 5 degrees.
        const turns = list.length < spots.length - 14 ? 24 : 72;
        let [calls, triangles, over100, over80, views] = [0, 0, 0, 0, 0];
        for (const distance of [6, 10]) {
          g.view.zoom(distance / g.view.distance);
          for (const pitch of [0.05, 0.3]) {
            for (let k = 0; k < turns; k++) {
              Object.assign(g.view, { yaw: (k * 2 * Math.PI) / turns, pitch });
              g.frames(k ? 3 : 30);
              g.renderer.render(g.scene, g.view.camera);
              const { render } = g.renderer.info;
              calls = Math.max(calls, render.calls);
              triangles = Math.max(triangles, render.triangles);
              if (render.calls > 100) over100++;
              if (render.calls > 80) over80++;
              views++;
            }
          }
        }
        list.push([x, z, calls, triangles, floor ? 1 : 0, over100, over80, views]);
      }
      return list;
    }, [settings, level !== 'medium']);
    const list = values.draws[level];
    const most = list.reduce((a, b) => (b[2] > a[2] ? b : a));
    const heavy = list.reduce((a, b) => (b[3] > a[3] ? b : a));
    const total = (index) => list.reduce((sum, spot) => sum + spot[index], 0);
    console.log(`${level}: ${list.length} spots, ${total(7)} views, ${total(5)} over 100 and ${total(6)} over 80 draw calls, most draw calls ${most[2]} at ${most.slice(0, 2)}, most triangles ${heavy[3]} at ${heavy.slice(0, 2)}`);
  }
  values.memory = await page.evaluate(async () => {
    const g = __game;
    g.setQuality({ shadowSize: 1024, grass: true, view: 70 });
    const laps = [];
    for (let lap = 0; lap < 10; lap++) {
      for (const [x, z, floor] of [[0, 0], [-85, 62], [-88, -85, true], [60, -116, true], [104, -35], [95, 25], [97, 15, true], [30, 90]]) {
        g.goTo(x, z, floor);
        g.frames(20);
        g.renderer.render(g.scene, g.view.camera);
      }
      gc();
      await new Promise((done) => setTimeout(done, 50));
      gc();
      laps.push([+(performance.memory.usedJSHeapSize / 1048576).toFixed(2), g.renderer.info.memory.geometries, g.renderer.info.memory.textures]);
    }
    const textures = new Map();
    g.scene.traverse((node) => { for (const value of Object.values(node.material ?? {})) if (value?.isTexture) textures.set(value.uuid, [value.name, value.image.width, value.image.height]); });
    const bytes = [...textures.values()].reduce((sum, [, width, height]) => sum + width * height * 4 * (width > 64 ? 4 / 3 : 1), 0);
    return { laps, textures: [...textures.values()], textureMegabytes: +(bytes / 1048576).toFixed(1) };
  });
  console.log('memory (MB, geometries, textures) after each lap', JSON.stringify(values.memory.laps), `textures ${values.memory.textureMegabytes} MB`);
  await writeFile(target, JSON.stringify(values, null, 1));
}

if (mode === 'check') await check('no errors were logged', async () => assert.deepEqual(problems.filter((text) => !text.includes('ran out of graphics memory')), []));
await browser.close();
await server.close();
if (failed) console.log(`\n${failed} checks failed`);
else console.log('\nDone');
process.exit(failed ? 1 : 0);
