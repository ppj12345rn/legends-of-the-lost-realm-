import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { layoutFor } from '../src/world/forest-layout.js';
import { heightAt } from '../src/world/terrain.js';
import { naturalRim, riverDistance, roadDistance, roadPoints } from '../src/world/world-map.js';

const everything = [];
for (let cz = -8; cz < 8; cz++) for (let cx = -8; cx < 8; cx++) everything.push(...layoutFor(cx, cz));
const solid = everything.filter(({ kind }) => kind === 'tree' || kind === 'rock');

test('the Phase 1 clearing keeps its ground and plants', async () => {
  const { heights, props } = JSON.parse(await readFile(new URL('fixtures/phase-1-clearing.json', import.meta.url), 'utf8'));
  for (const [x, z, y] of heights) assert.ok(Math.abs(heightAt(x, z) - y) < 1e-3, `ground changed at ${x}, ${z}`);
  const now = everything
    .filter(({ x, z }) => Math.hypot(x, z) < 26)
    .map(({ model, x, z, scale }) => `${model} ${x.toFixed(3)} ${z.toFixed(3)} ${scale.toFixed(3)}`);
  const before = props.map(([model, x, z, scale]) => `${model} ${x.toFixed(3)} ${z.toFixed(3)} ${scale.toFixed(3)}`);
  assert.deepEqual(now.sort(), before.sort());
});

test('roads are gentle and clear', () => {
  for (const [name, points] of Object.entries(roadPoints)) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const slope = Math.abs(heightAt(a.x, a.z) - heightAt(b.x, b.z)) / Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(slope < 0.7, `${name} is too steep at ${b.x.toFixed(0)}, ${b.z.toFixed(0)}: ${slope.toFixed(2)}`);
    }
  }
  for (const { x, z, model } of solid) {
    if (Math.hypot(x, z) > 26) assert.ok(roadDistance(x, z) > 2.5, `${model} stands on a road at ${x.toFixed(0)}, ${z.toFixed(0)}`);
  }
});

test('nothing solid stands in the river or overlaps', () => {
  for (const { x, z } of solid) assert.ok(riverDistance(x, z) > 7 || naturalRim(x, z) > 0);
  const trees = solid.filter(({ kind, x, z }) => kind === 'tree' && Math.max(Math.abs(x), Math.abs(z)) > 40);
  trees.sort((a, b) => a.x - b.x);
  for (let i = 0; i < trees.length; i++) {
    for (let k = i + 1; k < trees.length && trees[k].x - trees[i].x < 1.9; k++) assert.ok(Math.hypot(trees[k].x - trees[i].x, trees[k].z - trees[i].z) >= 1.9);
  }
});

test('a chunk is the same every time', () => assert.deepEqual(layoutFor(3, -4), layoutFor(3, -4)));
