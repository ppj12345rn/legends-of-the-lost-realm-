import * as THREE from 'three';
import { noise } from './random.js';
import { brightnessAt, daylightOn, insideNormal, lightAt } from './cave-light.js';
import { HOLLOWS, WALL, depthInside, hollowAt, roofOver, within } from './hollows.js';
import { SQUARE } from './village-plan.js';
import { finish } from './work.js';
import {
  CAVE_HILL, CLEARING_RADIUS, GARDEN_RING, PLACES, POND, POOL, VIEWPOINT, WORLD_HALF,
  clearingPathDistance, mix, naturalRim, rimDistance, rimSide, riverDepth, riverDistance, riverLevel, roadDistance, smoothstep, squareDistance,
} from './world-map.js';

export const CHUNK_SIZE = 20;
const SIZE = WORLD_HALF * 2;
const ROW = SIZE + 1;
const BANK_HEIGHT = 7;
const RIM_HEIGHT = { north: 22, east: 16, west: 14 };

/** Distance to the middle of any path. */
export const pathDistance = (x, z) => Math.min(clearingPathDistance(x, z), roadDistance(x, z));

function shape(x, z) {
  const radius = Math.hypot(x, z);
  const hills = noise(x * 0.09 + 7, z * 0.09 + 3) * 3.4 + noise(x * 0.23, z * 0.23) * 0.5;
  // The Phase 1 clearing keeps its exact shape.
  let clearing = 0;
  if (radius < 46) {
    const calm = 0.18 + 0.82 * smoothstep(6, 17, radius);
    const beside = 0.3 + 0.7 * smoothstep(1, 6, clearingPathDistance(x, z));
    clearing = hills * calm * beside;
    if (radius < CLEARING_RADIUS) return clearing;
  }

  const road = roadDistance(x, z);
  const broad = (noise(x * 0.022 + 31, z * 0.022 + 11) - 0.35) * 11;
  let height = broad + hills * (0.2 + 0.8 * smoothstep(2, 10, road));
  height += VIEWPOINT.height * dome(VIEWPOINT, x, z);
  for (const place of Object.values(PLACES)) {
    const level = 1 - smoothstep(place.radius, place.radius + 15, Math.hypot(x - place.x, z - place.z));
    height = mix(height, place.height, level);
  }
  height = Math.max(height, rocks(x, z));
  height = mix(clearing, height, smoothstep(26, 46, radius));

  // The banks around the clearing now open where a road passes.
  const edge = radius + (noise(x * 0.15 + 20, z * 0.15) - 0.5) * 3;
  const bank = BANK_HEIGHT * smoothstep(27, 35, edge) * (1 - smoothstep(36, 48, radius));
  height += bank * smoothstep(3, 8.5, road);

  const rim = naturalRim(x, z);
  const beside = riverDistance(x, z);
  if (beside < 28) {
    const level = riverLevel(x, z);
    height = mix(level + 0.9, height, Math.max(smoothstep(9, 27, beside), 1 - smoothstep(33, 43, radius)));
    height = Math.min(height, mix(level - riverDepth(x, z), height, smoothstep(3, 8.5, beside)));
  }
  height = Math.min(height, mix(POND.level - 0.55, height, smoothstep(POND.radius - 2, POND.radius, Math.hypot(x - POND.x, z - POND.z))));
  return height + rimShape(x, z, rim);
}

/** The cave hill and the ring around the hidden garden. */
function rocks(x, z) {
  const ragged = (noise(x * 0.17 + 40, z * 0.17) - 0.5) * 0.16;
  const hill = Math.hypot((x - CAVE_HILL.x) / CAVE_HILL.radiusX, (z - CAVE_HILL.z) / CAVE_HILL.radiusZ) + ragged;
  const ring = Math.hypot(x - GARDEN_RING.x, z - GARDEN_RING.z) + ragged * 12;
  const { inner, outer } = GARDEN_RING;
  const bumps = noise(x * 0.3 + 9, z * 0.3) * 1.6;
  return Math.max(
    2 + (CAVE_HILL.height - 2 + bumps) * (1 - smoothstep(0.76, 1, hill)),
    (GARDEN_RING.height + bumps) * smoothstep(inner, inner + 3, ring) * (1 - smoothstep(outer - 4, outer, ring)),
  );
}

function dome({ x: cx, z: cz, radius }, x, z) {
  return 1 - smoothstep(0, radius, Math.hypot(x - cx, z - cz));
}

/** Cliffs in the north, ridges east and west, and a gorge in the south. */
function rimShape(x, z, rim) {
  if (rim <= 0) return 0;
  if (rimSide(x, z) === 'south') return -18 * smoothstep(0, 7, rim) + 30 * smoothstep(11, 18, rim);
  const side = x > 0 ? RIM_HEIGHT.east : RIM_HEIGHT.west;
  const north = smoothstep(-12, 12, -z - Math.abs(x));
  const rough = noise(x * 0.3, z * 0.3) * 2.5;
  const width = z < 0 ? mix(3.5, 8, smoothstep(6, 15, Math.abs(x - POOL.x))) : 8;
  return (mix(side, RIM_HEIGHT.north, north) + rough) * smoothstep(0, width, rim);
}

/** The surface as seen from above. */
const heights = new Float32Array(ROW * ROW);
for (let iz = 0; iz < ROW; iz++) {
  for (let ix = 0; ix < ROW; ix++) heights[iz * ROW + ix] = shape(ix - WORLD_HALF, iz - WORLD_HALF);
}

/** The ground with the hollows cut out of it, the ceilings of the hollows, and the cells that have a roof. */
const floors = heights.slice();
const ceilings = new Float32Array(ROW * ROW).fill(Infinity);
const roofed = new Uint8Array(ROW * ROW);
HOLLOWS.forEach((hollow, number) => {
  const { west, east, north, south } = hollow.bounds;
  const cellOf = (x, z) => (z + WORLD_HALF) * ROW + x + WORLD_HALF;
  for (let z = north; z <= south; z++) {
    for (let x = west; x <= east; x++) {
      const { distance, floor, ceiling } = hollowAt(hollow, x, z);
      const cell = cellOf(x, z);
      ceilings[cell] = ceiling;
      if (distance < WALL) floors[cell] = mix(floor, heights[cell], smoothstep(0, WALL, distance));
    }
  }
  const isCut = (cell) => Math.abs(floors[cell] - heights[cell]) > 1e-4;
  for (let z = north; z < south; z++) {
    for (let x = west; x < east; x++) {
      const cell = cellOf(x, z);
      if (roofOver(hollow, x, z) && [cell, cell + 1, cell + ROW, cell + ROW + 1].some(isCut)) roofed[cell] = number + 1;
    }
  }
});

/** Height on a grid, read from the same triangles that are drawn. */
function sample(grid, x, z) {
  const gx = Math.min(Math.max(x + WORLD_HALF, 0), SIZE - 1e-4);
  const gz = Math.min(Math.max(z + WORLD_HALF, 0), SIZE - 1e-4);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;
  const a = grid[iz * ROW + ix];
  const b = grid[iz * ROW + ix + 1];
  const c = grid[(iz + 1) * ROW + ix];
  const d = grid[(iz + 1) * ROW + ix + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** The number of the hollow under this spot, or 0. */
function roofAt(x, z) {
  const ix = Math.floor(Math.min(Math.max(x + WORLD_HALF, 0), SIZE - 1e-4));
  const iz = Math.floor(Math.min(Math.max(z + WORLD_HALF, 0), SIZE - 1e-4));
  return roofed[iz * ROW + ix];
}

/** Height of the ground for someone at height `y`: the floor of a hollow when they are under its ceiling, else the surface. */
export function heightAt(x, z, y = Infinity) {
  if (!roofAt(x, z)) return sample(floors, x, z);
  return sample(y < sample(ceilings, x, z) ? floors : heights, x, z);
}

/** Height of the rock above someone at height `y`, or Infinity under the sky. */
export function ceilingOver(x, z, y) {
  if (!roofAt(x, z)) return Infinity;
  const ceiling = sample(ceilings, x, z);
  return y < ceiling ? ceiling : Infinity;
}

/** The hollow someone at height `y` is in, or null. */
export function hollowOf(x, z, y) {
  const number = roofAt(x, z);
  return number && y < sample(ceilings, x, z) ? HOLLOWS[number - 1] : null;
}

/**
 * The openings of a hollow: every edge between roofed and open ground with room between floor and ceiling. Edges in a
 * row make one opening. It lies at `at` on `axis`, `side` points outwards, `low` and `high` are its floor and ceiling.
 */
export function mouthEdges(hollow) {
  const number = HOLLOWS.indexOf(hollow) + 1;
  const { west, east, north, south } = hollow.bounds;
  const room = (x, z) => {
    const cell = cellAt(x, z);
    return [floors[cell], Math.min(ceilings[cell], heights[cell])];
  };
  const openings = [];
  const look = (axis, side, outer, inner) => {
    for (const at of outer) {
      let opening = null;
      for (const along of inner) {
        // The cell inside the edge, its neighbor outside, and the two ends of the edge.
        const cellOf = (offset) => (axis === 'z' ? roofed[cellAt(along, at + offset)] : roofed[cellAt(at + offset, along)]);
        const ends = [along, along + 1].map((end) => (axis === 'z' ? room(end, at) : room(at, end)));
        const open = cellOf(side > 0 ? -1 : 0) === number && cellOf(side > 0 ? 0 : -1) !== number && ends.some(([low, high]) => high - low > 0.02);
        if (!open) {
          opening = null;
          continue;
        }
        if (!opening) openings.push(opening = { axis, at, side, from: along, to: along, low: Infinity, high: -Infinity });
        opening.to = along + 1;
        for (const [low, high] of ends) [opening.low, opening.high] = [Math.min(opening.low, low), Math.max(opening.high, high)];
      }
    }
  };
  const [columns, rows] = [count(west, east), count(north, south)];
  for (const side of [1, -1]) {
    look('z', side, rows, columns);
    look('x', side, columns, rows);
  }
  return openings;
}

const count = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** True where the ground was cut away for a hollow, with or without a roof. */
export const isCutAway = (x, z) => Math.abs(sample(floors, x, z) - sample(heights, x, z)) > 0.05;

/** Height of the water above this spot, or -Infinity on dry land. */
export function waterAt(x, z) {
  if (Math.hypot(x - POND.x, z - POND.z) < POND.radius) return heightAt(x, z) < POND.level ? POND.level : -Infinity;
  if (riverDistance(x, z) > 8.5 || naturalRim(x, z) > 2) return -Infinity;
  const level = riverLevel(x, z);
  return heightAt(x, z) < level ? level : -Infinity;
}

/** Smoothed upward direction of the ground. */
export function normalAt(x, z, target, y = Infinity) {
  return slopeOf((px, pz) => heightAt(px, pz, y), x, z, target);
}

function slopeOf(height, x, z, target) {
  const reach = 0.6;
  const dx = height(x + reach, z) - height(x - reach, z);
  const dz = height(x, z + reach) - height(x, z - reach);
  return target.set(-dx, reach * 2, -dz).normalize();
}

const COLORS = {
  grass: new THREE.Color('#7fae52'),
  darkGrass: new THREE.Color('#5c8f45'),
  soil: new THREE.Color('#b58a5b'),
  rock: new THREE.Color('#7c8077'),
  darkRock: new THREE.Color('#5d6460'),
  paving: new THREE.Color('#a99d8b'),
  steps: new THREE.Color('#5f686c'),
  gravel: new THREE.Color('#a39c80'),
};

const stone = new THREE.Color();

function paint(x, z, normal, color, height = heightAt(x, z)) {
  color.copy(COLORS.darkGrass).lerp(COLORS.grass, smoothstep(0.25, 0.75, noise(x * 0.2 + 50, z * 0.2)));
  const river = riverDistance(x, z);
  color.lerp(COLORS.gravel, 1 - smoothstep(4.5, 8, river + (noise(x * 0.5, z * 0.5 + 30) - 0.5) * 2));
  // Layers in the stone give tall cliffs some detail.
  const layer = smoothstep(0.35, 0.65, noise(height * 0.55, (x + z) * 0.03 + 60));
  const cliff = smoothstep(4, 9, Math.abs(rimDistance(x, z)) < 45 || isCutAway(x, z) ? height : 0);
  stone.copy(COLORS.rock).lerp(COLORS.darkRock, layer * cliff);
  color.lerp(stone, 1 - smoothstep(0.64, 0.8, normal.y));
  const ragged = pathDistance(x, z) + (noise(x * 0.8, z * 0.8 + 9) - 0.5) * 0.9;
  color.lerp(COLORS.soil, (1 - smoothstep(0.9, 1.8, ragged)) * smoothstep(3.5, 6, river) * smoothstep(0.6, 0.8, normal.y));
  const square = squareDistance(x, z);
  if (square > SQUARE + 2) return color;
  const worn = noise(x * 0.9 + 4, z * 0.9);
  return color.lerp(COLORS.paving, (1 - smoothstep(SQUARE - 2.2, SQUARE - 0.4, square + worn)) * (0.7 + worn * 0.3));
}

const INSIDE = {
  rock: new THREE.Color('#8b8076'),
  darkRock: new THREE.Color('#6a625e'),
  floor: new THREE.Color('#9a8468'),
};
const light = new THREE.Color();
const inside = new THREE.Color();

/** Rock inside a hollow. Its light is painted on, so it costs nothing to draw. */
function paintInside(hollow, x, y, z, normal, color, ready = true) {
  const grain = noise(x * 0.7 + y * 0.9, z * 0.7 + y * 0.5);
  inside.copy(INSIDE.darkRock).lerp(INSIDE.rock, smoothstep(0.3, 0.7, grain));
  inside.lerp(INSIDE.floor, smoothstep(0.75, 0.95, normal.y) * 0.8);
  // Near the mouth the rock has the grey of the cliff outside.
  inside.lerp(COLORS.rock, 0.85 * (1 - smoothstep(-1, 6, depthInside(hollow, x, z))) * (1 - smoothstep(0.75, 0.95, normal.y)));
  return color.copy(inside).multiply((ready ? lightAt : brightnessAt)(hollow, x, y, z, normal, light));
}

/**
 * The visible ground of one chunk. Chunks at the border are cut off at the end of the world. The floors and ceilings under
 * a roof come first, and `userData.inside` tells how many corners they have, so that they can be left out, see batch.js.
 */
export const createGround = (cx, cz) => finish(groundSteps(cx, cz));

/** The same in small steps, see work.js. */
export function* groundSteps(cx, cz) {
  const [x0, x1] = range(cx);
  const [z0, z1] = range(cz);
  const row = x1 - x0 + 1;
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const mesh = { positions: [], normals: [], colors: [], index: [], inside: [], hollows: new Set() };
  const push = (x, y, z) => {
    mesh.positions.push(x, y, z);
    mesh.normals.push(normal.x, normal.y, normal.z);
    mesh.colors.push(color.r, color.g, color.b);
    return mesh.positions.length / 3 - 1;
  };
  const onFloors = (px, pz) => sample(floors, px, pz);
  for (let z = z0; z <= z1; z++) {
    yield;
    for (let x = x0; x <= x1; x++) {
      const y = floors[cellAt(x, z)];
      slopeOf(onFloors, x, z, normal);
      paint(x, z, normal, color, y);
      // Under the stairs there is stone, not grass.
      if (isCutAway(x, z) && BUILT.some(({ bounds }) => within(bounds, x, z))) color.copy(COLORS.steps);
      const hollow = hollowBeside(x, z);
      if (hollow && isCutAway(x, z)) {
        const share = smoothstep(-0.5, 2.5, depthInside(hollow, x, z));
        if (share > 0) {
          // At the mouth daylight fades into torchlight. Each corner gets the color that looks right with its own normal.
          color.multiply(daylightOn(normal, shade)).lerp(paintInside(hollow, x, y, z, normal, shade, false), share);
          daylightOn(normal.lerp(insideNormal, share).normalize(), shade);
          color.setRGB(color.r / shade.r, color.g / shade.g, color.b / shade.b);
        }
      }
      const d = push(x, y, z);
      if (x === x0 || z === z0) continue;
      const [a, b, c] = [d - row - 1, d - row, d - 1];
      // At the rim of a hollow floor and surface meet, so that ground stays in the picture.
      const number = roofed[cellAt(x - 1, z - 1)] && [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]].every(([px, pz]) => isCutAway(px, pz)) ? roofed[cellAt(x - 1, z - 1)] : 0;
      if (number) mesh.hollows.add(HOLLOWS[number - 1]);
      (number ? mesh.inside : mesh.index).push(a, c, b, b, c, d);
    }
  }
  yield* addRoofs(mesh, push, normal, color, x0, x1, z0, z1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(mesh.colors, 3));
  geometry.setIndex([...mesh.inside, ...mesh.index]);
  if (mesh.inside.length) geometry.userData.inside = { count: mesh.inside.length, hollows: [...mesh.hollows], box: boxOf(mesh) };
  return geometry;
}

function boxOf({ positions, inside }) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const corner of inside) box.expandByPoint(point.fromArray(positions, corner * 3));
  return box;
}

const shade = new THREE.Color();
/** Hollows made by people have smooth walls. */
const BUILT = HOLLOWS.filter(({ rough }) => rough === 0);
const cellAt = (x, z) => (z + WORLD_HALF) * ROW + x + WORLD_HALF;

/** The hollow whose roof touches this grid point, or null. */
function hollowBeside(x, z) {
  for (const [dx, dz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
    const number = roofed[cellAt(Math.max(x + dx, -WORLD_HALF), Math.max(z + dz, -WORLD_HALF))];
    if (number) return HOLLOWS[number - 1];
  }
  return null;
}

/** Over each hollow: the old surface, the ceiling under it, and the rock face above its mouth. */
function* addRoofs(mesh, push, normal, color, x0, x1, z0, z1) {
  const made = new Map();
  const once = (key, make) => {
    if (!made.has(key)) made.set(key, make());
    return made.get(key);
  };
  const surface = (px, pz) => sample(heights, px, pz);
  const top = (x, z) => once(`t${x},${z}`, () => {
    slopeOf(surface, x, z, normal);
    const y = heights[cellAt(x, z)];
    paint(x, z, normal, color, y);
    return push(x, y, z);
  });
  const under = (hollow, x, z) => once(`u${x},${z}`, () => {
    const y = Math.min(ceilings[cellAt(x, z)], heights[cellAt(x, z)] - 0.05);
    slopeOf((px, pz) => sample(ceilings, px, pz), x, z, normal).negate();
    paintInside(hollow, x, y, z, normal, color);
    normal.copy(insideNormal);
    return push(x, y, z);
  });
  const face = (x, z, high, side) => once(`f${x},${z},${high}`, () => {
    const cell = cellAt(x, z);
    const y = high ? heights[cell] : Math.min(Math.max(ceilings[cell], floors[cell]), heights[cell]);
    normal.set(0, 0.25, side).normalize();
    paint(x, z, normal, color, y);
    if (!high) color.multiplyScalar(0.55);
    return push(x, y, z);
  });
  for (let z = z0; z < z1; z++) {
    for (let x = x0; x < x1; x++) {
      const number = roofed[cellAt(x, z)];
      if (!number) continue;
      if (x % 4 === 0) yield;
      const hollow = HOLLOWS[number - 1];
      const [a, b, c, d] = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]];
      mesh.index.push(top(...a), top(...c), top(...b), top(...b), top(...c), top(...d));
      mesh.inside.push(under(hollow, ...a), under(hollow, ...b), under(hollow, ...c), under(hollow, ...b), under(hollow, ...d), under(hollow, ...c));
      const roof = roofOver(hollow, x, z);
      if (z + 1 === roof.south) mesh.index.push(face(...c, false, 1), face(...d, false, 1), face(...c, true, 1), face(...c, true, 1), face(...d, false, 1), face(...d, true, 1));
      if (z === roof.north) mesh.index.push(face(...b, false, -1), face(...a, false, -1), face(...b, true, -1), face(...b, true, -1), face(...a, false, -1), face(...a, true, -1));
    }
  }
}

const range = (chunk) => [Math.max(chunk * CHUNK_SIZE, -WORLD_HALF), Math.min((chunk + 1) * CHUNK_SIZE, WORLD_HALF)];
