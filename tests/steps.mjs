// Finds out which small steps of building take over 8 ms, in which chunk, and why. Needs Chrome.
//   node tests/steps.mjs <folder> <x4 | x1 | empty | garbage> <first round> <last round>   writes one file per round
// The walk is the one of `baseline.mjs check streaming`. The game is the source as it is: only while this test builds its own copy,
// every pause gets the name of its line and every job its name, so that a slow step can be told. `empty` measures the browser
// without the game, and `garbage` does the same while small arrays are made and thrown away.
import { mkdir, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

const [folder, kind = 'x4', first = '1', last = first] = process.argv.slice(2);
const rate = kind === 'x1' ? 1 : 4;
const outDir = `/tmp/steps-build`;
const LIMIT = 8;
const isEmpty = ['empty', 'garbage'].includes(kind);

/** Names pauses and jobs. Fails if the source no longer looks as expected. */
const names = {
  name: 'names',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('/src/world/')) return null;
    const file = relative('src/world', id);
    const named = code.split('\n').map((line, i) => line
      .replace(/\byield;/g, `yield '${file}:${i + 1}';`)
      .replace(/\byield ((?:parts|solids)\.push\(.*\));$/, `yield ($1, '${file}:${i + 1}');`)).join('\n');
    const wrap = (text, from, to) => {
      if (!text.includes(from)) throw new Error(`${file} has no "${from}"`);
      return text.replace(from, to);
    };
    if (file === 'world-stream.js') return wrap(named, 'steps: begun.get(name) ?? make()', 'steps: begun.get(name) ?? globalThis.__job(make(), name)');
    if (file === 'sites.js') {
      return ['Solids', 'Far', 'Full'].reduce((text, what) => wrap(text, `site.job = this.#build${what}(site)`, `site.job = globalThis.__job(this.#build${what}(site), 'site-${what.toLowerCase()} ' + site.name)`), named);
    }
    return named;
  },
};

/** Runs in the page before the game. Writes down every step without making garbage. */
function recorder() {
  const SIZE = 600_000;
  const log = globalThis.__log = { count: 0, start: new Float64Array(SIZE), time: new Float32Array(SIZE), job: new Int32Array(SIZE), nth: new Int32Array(SIZE), place: new Int32Array(SIZE), jobs: [], places: ['end'] };
  const [jobs, places] = [new Map(), new Map([[undefined, 0]])];
  globalThis.__job = (steps, name) => {
    if (!jobs.has(name)) jobs.set(name, log.jobs.push(name) - 1);
    const [job, next] = [jobs.get(name), steps.next];
    let nth = 0;
    steps.next = () => {
      const start = performance.now();
      const result = next.call(steps);
      const time = performance.now() - start;
      const at = log.count++;
      log.start[at] = start;
      log.time[at] = time;
      log.job[at] = job;
      log.nth[at] = nth++;
      if (!result.done && !places.has(result.value)) places.set(result.value, log.places.push(result.value) - 1);
      log.place[at] = result.done ? 0 : places.get(result.value);
      return result;
    };
    return steps;
  };
}

/** The walk of the streaming check: through the middle of every chunk, along at 60 and across at 30 pictures a second. */
async function walk(speed) {
  const g = __game;
  const log = __log;
  const report = { frames: 0, missing: 0, placesMissing: 0, late: 0, laps: [], heaps: [], sizes: [] };
  const chunks = new Set();
  for (let lap = 0; lap < 2; lap++) {
    g.goTo(-148, -148);
    g.stream.stats.late = g.sites.stats.late = 0;
    g.work.stats.slowest = g.work.stats.over8 = g.work.stats.steps = g.work.stats.total = 0;
    const from = log.count;
    const stride = speed / (lap ? 30 : 60);
    const middle = (number) => Math.min(Math.max((number - 8) * 20 + 10, -149), 149);
    for (let row = 0; row < 16; row++) {
      const line = middle(row);
      for (let way = -149; way < 149; way += stride) {
        const [x, z] = [row % 2 ? -way : way, line];
        const spot = lap ? [z, x] : [x, z];
        g.body.place(...spot);
        g.body.previous.copy(g.body.position);
        console.timeStamp('a');
        g.beforeRender(1, stride / speed);
        console.timeStamp('b');
        report.frames++;
        chunks.add(spot.map((value) => Math.floor(value / 20)).join());
        if (!g.stream.isReady(g.body.position, 12)) report.missing++;
        if (!g.sites.isReady(g.body.position, 5)) report.placesMissing++;
        if (report.frames % 20 === 0) {
          g.renderer.render(g.scene, g.view.camera);
          await new Promise((done) => setTimeout(done));
        }
      }
      for (let at = line; row < 15 && at < middle(row + 1); at += stride) {
        const edge = row % 2 ? -149 : 149;
        g.body.place(...(lap ? [at, edge] : [edge, at]));
        g.body.previous.copy(g.body.position);
        console.timeStamp('a');
        g.beforeRender(1, 1 / 60);
        console.timeStamp('b');
      }
    }
    report.late += g.stream.stats.late + g.sites.stats.late;
    const { slowest, over8, steps, total } = g.work.stats;
    report.laps.push({ slowest, over8, steps, average: total / steps, from, to: log.count });
    g.goTo(0, 0);
    g.renderer.render(g.scene, g.view.camera);
    for (let i = 0; i < 2; i++) {
      gc();
      await new Promise((done) => setTimeout(done, 60));
    }
    report.heaps.push(+(performance.memory.usedJSHeapSize / 1048576).toFixed(1));
    report.sizes.push([g.stream.size, g.collision.size, g.renderer.info.memory.geometries].join('/'));
  }
  return { ...report, chunks: chunks.size };
}

/** Kinds of work that the browser does by itself. */
const KINDS = {
  major: /^(MajorGC|V8\.GCHandleGCRequest|V8\.GCFinalizeMC|V8\.GCCompactor|V8\.GCIncrementalMarking\w*)$/,
  minor: /^(MinorGC|V8\.GCScavenger)$/,
  hooks: /^V8\.GC_HEAP_EXTERNAL_/,
  compile: /^V8\.(?!GC).*(Compil|Optimi|Maglev|Parse)|^FlushInstructionCache$/,
};

/** Milliseconds of [start, end] covered by events of a kind, each moment counted once. */
function covered(events, pattern, start, end) {
  let [sum, reached] = [0, start];
  for (const { name, ts, dur = 0 } of events) {
    if (!pattern.test(name)) continue;
    const [from, to] = [Math.max(ts / 1000, reached), Math.min((ts + dur) / 1000, end)];
    if (to > from) [sum, reached] = [sum + to - from, to];
  }
  return +sum.toFixed(2);
}

/** No game at all: the same piece of arithmetic over and over, which makes no garbage and never changes. */
async function nothing([pieces, garbage]) {
  const log = __log;
  const numbers = new Float64Array(3000).map((_, i) => i);
  const kept = [];
  let turn = 0;
  const next = { next: () => {
    // About as much as the game keeps (30 MB) and throws away.
    if (garbage) kept[turn++ % 12_000] = { values: new Float32Array(300), list: Array.from({ length: 60 }, (_, i) => ({ i })) };
    for (let k = 0; k < 2; k++) for (let i = 1; i < 3000; i++) numbers[i] = Math.sqrt(numbers[i - 1] * numbers[i] + 1);
    return { done: false, value: 'arithmetic' };
  } };
  __job(next, 'nothing');
  for (let i = 0; i < pieces; i++) {
    if (i % 2 === 0) console.timeStamp('a');
    next.next();
    if (i % 2) console.timeStamp('b');
    if (i % 40 === 39) await new Promise((done) => setTimeout(done));
  }
  return { laps: [{ from: 0, to: log.count }] };
}

await mkdir(folder, { recursive: true });
await build({ logLevel: 'warn', plugins: [names], build: { outDir, emptyOutDir: true } });
const server = await preview({ build: { outDir }, preview: { port: 4320 + rate } });
for (let round = +first; round <= +last; round++) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
  });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.addInitScript(() => { window.requestAnimationFrame = () => 1; });
  await page.addInitScript(recorder);
  await page.goto(isEmpty ? `${server.resolvedUrls.local[0]}version.json` : `${server.resolvedUrls.local[0]}#test`);
  if (!isEmpty) {
    await page.waitForFunction(() => globalThis.__game, null, { timeout: 60_000, polling: 50 });
    await page.evaluate(async () => {
      const g = __game;
      for (let i = 0; i < 400 && g.sites.state !== 'ready'; i++) {
        g.sites.update(0.1, { x: 95, y: 5, z: 25 }, g.view.camera.position);
        await new Promise((done) => setTimeout(done, 20));
      }
      g.goTo = (x, z) => {
        g.body.place(x, z);
        g.body.previous.copy(g.body.position);
        g.stream.settle(g.body.position);
        g.sites.settle(g.body.position);
        g.view.snap(g.body.position);
      };
    });
  }
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate });
  await browser.startTracing(page, { categories: ['-*', 'devtools.timeline', 'v8', 'disabled-by-default-v8.gc', 'disabled-by-default-v8.compile', 'blink.user_timing'] });
  await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      performance.mark('zero');
      await new Promise((done) => setTimeout(done, 5));
    }
  });
  const report = await page.evaluate(...(isEmpty ? [nothing, [60_000, kind === 'garbage']] : [walk, 7]));
  const trace = JSON.parse(await browser.stopTracing()).traceEvents;
  // Both clocks are the same one with another zero. The mark that was interrupted least tells the difference.
  const marks = trace.filter(({ name, args }) => name === 'zero' && args.data);
  const mark = marks[0];
  const offset = Math.min(...marks.map(({ args: { data } }) => data.callTime / 1000 - data.startTime));
  const own = trace.filter(({ pid, tid }) => pid === mark.pid && tid === mark.tid).sort((a, b) => a.ts - b.ts);
  const log = await page.evaluate(() => {
    const { count, jobs, places } = __log;
    const pack = (list) => Array.from(list.subarray(0, count));
    return { count, jobs, places, start: pack(__log.start), time: pack(__log.time).map((value) => +value.toFixed(2)), job: pack(__log.job), nth: pack(__log.nth), place: pack(__log.place) };
  });
  // What the browser did while a slow step ran, and how much of the time around it the thread really had a processor.
  const frames = own.filter(({ name }) => name === 'TimeStamp');
  const others = own.filter(({ name }) => name !== 'TimeStamp');
  const slow = [];
  for (const lap of report.laps) {
    for (let i = lap.from; i < lap.to; i++) {
      if (log.time[i] <= LIMIT / 2) continue;
      const [start, end] = [log.start[i] + offset, log.start[i] + log.time[i] + offset];
      const before = frames.findLast(({ ts }) => ts / 1000 <= start + 0.02);
      const after = frames.find(({ ts }) => ts / 1000 >= end - 0.02);
      const during = others.filter(({ ts, dur = 0 }) => ts / 1000 < end && (ts + dur) / 1000 > start && !(ts / 1000 < start - 0.01 && (ts + dur) / 1000 > end + 0.01));
      slow.push({
        step: i, lap: report.laps.indexOf(lap), job: log.jobs[log.job[i]], nth: log.nth[i], to: log.places[log.place[i]], ms: log.time[i],
        from: log.nth[i] && log.job[i - 1] === log.job[i] ? log.places[log.place[i - 1]] : null,
        around: before && after && { wall: +((after.ts - before.ts) / 1000).toFixed(2), processor: after.tts && before.tts ? +((after.tts - before.tts) / 1000).toFixed(2) : null },
        gc: covered(during, new RegExp(`${KINDS.major.source}|${KINDS.minor.source}|${KINDS.hooks.source}`), start, end),
        ...Object.fromEntries(Object.entries(KINDS).map(([name, pattern]) => [name, covered(during, pattern, start, end)])),
        why: during.find(({ name }) => /finalize|allocation failure|limit|external/i.test(name) && !name.startsWith('V8'))?.name ?? null,
      });
    }
  }
  const majors = others.filter(({ name }) => name === 'MajorGC').map(({ dur }) => +(dur / 1000).toFixed(2));
  const count = {};
  for (const { name, dur = 0 } of others) {
    const entry = count[name] ??= [0, 0];
    entry[0]++;
    entry[1] = Math.max(entry[1], +(dur / 1000).toFixed(2));
  }
  await writeFile(`${folder}/${kind}-${round}.json`, JSON.stringify({ report, slow, majors, events: count, problems, log: { ...log, start: undefined } }));
  const over = slow.filter(({ ms }) => ms > LIMIT);
  const laps = report.laps.map(({ from, to, slowest, over8, steps, average }) => steps ? `${steps} steps, slowest ${slowest.toFixed(1)}, ${over8} over 8, average ${average.toFixed(3)}` : `${to - from} pieces, slowest ${Math.max(...log.time).toFixed(1)}, ${over.length} over 8`);
  console.log(`${kind} round ${round}: ${laps.join(' | ')}; missing ${report.missing}/${report.placesMissing}, late ${report.late}, chunks ${report.chunks}, memory ${report.heaps}, ${report.sizes}, errors ${problems.length}`);
  for (const { job, nth, from, to, ms, around, gc, major, minor, compile } of over) console.log(`   ${ms} ms  ${job} #${nth} ${from} -> ${to}  garbage collection ${gc} (major ${major}, minor ${minor}), compiling ${compile}, rest ${(ms - gc - compile).toFixed(2)}; frame ${around?.wall}, on a processor ${around?.processor}`);
  await browser.close();
}
await server.close();
process.exit(0);
