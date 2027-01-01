import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Vector3 } from 'three';
import { SIGNS } from '../src/interaction/objects-plan.js';
import { layoutFor } from '../src/world/forest-layout.js';
import { BUILDINGS, DECORATIONS, insideBuilding } from '../src/world/village-plan.js';
import { HOLLOWS, WALL, depthInside, hollowAt, roofOver } from '../src/world/hollows.js';
import { ceilingOver, heightAt, hollowOf, normalAt } from '../src/world/terrain.js';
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

test('Willowbrook has the approved buildings, apart from each other and off the paths', () => {
  const count = (name) => BUILDINGS.filter(({ model }) => model.includes(name)).length;
  assert.deepEqual(['home_A_blue', 'home_B_blue', 'tavern_yellow', 'market_yellow', 'blacksmith', 'windmill', 'well'].map(count), [3, 2, 1, 1, 1, 1, 1]);
  for (const building of BUILDINGS) {
    assert.equal(building.scale, building.model.includes('well') ? 5 : 8);
    for (const other of BUILDINGS) {
      if (other === building) continue;
      const apart = Math.hypot(building.x - other.x, building.z - other.z);
      assert.ok(apart > (Math.max(...building.size) + Math.max(...other.size)) / 2, `${building.model} and ${other.model} are too close`);
    }
  }
  for (const { model, x, z } of solid) assert.ok(!insideBuilding(x, z, 0.8), `${model} stands in a building`);
  for (const { model, x, z } of DECORATIONS) assert.ok(!insideBuilding(x, z), `${model} stands in a building`);
});

test('a chunk is the same every time', () => assert.deepEqual(layoutFor(3, -4), layoutFor(3, -4)));


test('caves are high and wide enough, closed on all sides and under solid rock', () => {
  for (const hollow of HOLLOWS) {
    for (const { half, height } of hollow.paths) assert.ok(half * 2 - hollow.rough >= 4 && height >= 4.9, `${hollow.name} has a narrow or low path`);
    const { west, east, north, south } = hollow.bounds;
    for (let z = north; z < south; z++) {
      for (let x = west; x < east; x++) {
        const { distance } = hollowAt(hollow, x, z);
        const [px, pz] = [x + 1e-3, z + 1e-3];
        const where = `${hollow.name} at ${x}, ${z}`;
        if (hollowOf(px, pz, -99) && distance < 1) {
          const ceiling = ceilingOver(px, pz, -99);
          assert.ok(heightAt(px, pz) - ceiling > 0.5, `${where}: the roof is thin`);
          if (distance < 0) assert.ok(ceiling - heightAt(px, pz, -99) > 4.2, `${where}: the ceiling is low`);
        }
        // Where a roof ends at the side, the rock must be whole, or there would be a gap.
        const isOpen = (cx, cz) => !roofOver(hollow, cx, cz);
        if (distance < WALL && roofOver(hollow, x, z) && depthInside(hollow, x, z + 1) > 0) {
          assert.ok(!isOpen(x + 1, z) && !isOpen(x - 1, z), `${where}: open at the side`);
        }
      }
    }
  }
});

test('the start stays where it was', async () => {
  const source = await readFile(new URL('../src/player/player-body.js', import.meta.url), 'utf8');
  assert.match(source, /constructor\(collision\) \{\s*this\.#collision = collision;\s*this\.place\(0, 0\);/);
});

test('signs leave the roads free and nothing grows through them', () => {
  for (const { id, x, z } of SIGNS) {
    assert.ok(roadDistance(x, z) > 2.3, `${id} stands on the road`);
    assert.ok(!insideBuilding(x, z, 1), `${id} stands in a house`);
    const near = everything.filter((prop) => prop.kind !== 'grass' && Math.hypot(prop.x - x, prop.z - z) < 1.6);
    assert.deepEqual(near, [], id);
  }
});

test('no grass grows on walls of rock', () => {
  const steep = everything.filter(({ kind, x, z }) => kind === 'grass' && Math.hypot(x, z) > 40 && normalAt(x, z, new Vector3()).y < 0.72);
  assert.equal(steep.length, 0);
});
