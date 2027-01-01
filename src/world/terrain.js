import * as THREE from 'three';
import { noise } from './random.js';
import { SQUARE } from './village-plan.js';
import {
  CAVE_HILL, CLEARING_RADIUS, PLACES, POOL, VIEWPOINT, WORLD_HALF,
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
  height += VIEWPOINT.height * dome(VIEWPOINT, x, z) + CAVE_HILL.height * dome(CAVE_HILL, x, z);
  for (const place of Object.values(PLACES)) {
    const level = 1 - smoothstep(place.radius, place.radius + 15, Math.hypot(x - place.x, z - place.z));
    height = mix(height, place.height, level);
  }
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
  return height + rimShape(x, z, rim);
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

const heights = new Float32Array(ROW * ROW);
for (let iz = 0; iz < ROW; iz++) {
  for (let ix = 0; ix < ROW; ix++) heights[iz * ROW + ix] = shape(ix - WORLD_HALF, iz - WORLD_HALF);
}

/** Ground height, read from the same triangles that are drawn. */
export function heightAt(x, z) {
  const gx = Math.min(Math.max(x + WORLD_HALF, 0), SIZE - 1e-4);
  const gz = Math.min(Math.max(z + WORLD_HALF, 0), SIZE - 1e-4);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;
  const a = heights[iz * ROW + ix];
  const b = heights[iz * ROW + ix + 1];
  const c = heights[(iz + 1) * ROW + ix];
  const d = heights[(iz + 1) * ROW + ix + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** Height of the water above this spot, or -Infinity on dry land. */
export function waterAt(x, z) {
  if (riverDistance(x, z) > 8.5 || naturalRim(x, z) > 2) return -Infinity;
  const level = riverLevel(x, z);
  return heightAt(x, z) < level ? level : -Infinity;
}

/** Smoothed upward direction of the ground. */
export function normalAt(x, z, target) {
  const reach = 0.6;
  const dx = heightAt(x + reach, z) - heightAt(x - reach, z);
  const dz = heightAt(x, z + reach) - heightAt(x, z - reach);
  return target.set(-dx, reach * 2, -dz).normalize();
}

const COLORS = {
  grass: new THREE.Color('#7fae52'),
  darkGrass: new THREE.Color('#5c8f45'),
  soil: new THREE.Color('#b58a5b'),
  rock: new THREE.Color('#7c8077'),
  darkRock: new THREE.Color('#5d6460'),
  paving: new THREE.Color('#a99d8b'),
  gravel: new THREE.Color('#a39c80'),
};

const stone = new THREE.Color();

function paint(x, z, normal, color) {
  color.copy(COLORS.darkGrass).lerp(COLORS.grass, smoothstep(0.25, 0.75, noise(x * 0.2 + 50, z * 0.2)));
  const river = riverDistance(x, z);
  color.lerp(COLORS.gravel, 1 - smoothstep(4.5, 8, river + (noise(x * 0.5, z * 0.5 + 30) - 0.5) * 2));
  // Layers in the stone give tall cliffs some detail.
  const layer = smoothstep(0.35, 0.65, noise(heightAt(x, z) * 0.55, (x + z) * 0.03 + 60));
  const cliff = smoothstep(4, 9, Math.abs(rimDistance(x, z)) < 45 ? heightAt(x, z) : 0);
  stone.copy(COLORS.rock).lerp(COLORS.darkRock, layer * cliff);
  color.lerp(stone, 1 - smoothstep(0.64, 0.8, normal.y));
  const ragged = pathDistance(x, z) + (noise(x * 0.8, z * 0.8 + 9) - 0.5) * 0.9;
  color.lerp(COLORS.soil, (1 - smoothstep(0.9, 1.8, ragged)) * smoothstep(3.5, 6, river));
  const square = squareDistance(x, z);
  if (square > SQUARE + 2) return color;
  const worn = noise(x * 0.9 + 4, z * 0.9);
  return color.lerp(COLORS.paving, (1 - smoothstep(SQUARE - 2.2, SQUARE - 0.4, square + worn)) * (0.7 + worn * 0.3));
}

/** The visible ground of one chunk. Chunks at the border are cut off at the end of the world. */
export function createGround(cx, cz) {
  const [x0, x1] = range(cx);
  const [z0, z1] = range(cz);
  const row = x1 - x0 + 1;
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const positions = [];
  const normals = [];
  const colors = [];
  const index = [];
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const d = positions.length / 3;
      positions.push(x, heights[(z + WORLD_HALF) * ROW + x + WORLD_HALF], z);
      normals.push(...normalAt(x, z, normal));
      colors.push(...paint(x, z, normal, color));
      if (x === x0 || z === z0) continue;
      const [a, b, c] = [d - row - 1, d - row, d - 1];
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}

const range = (chunk) => [Math.max(chunk * CHUNK_SIZE, -WORLD_HALF), Math.min((chunk + 1) * CHUNK_SIZE, WORLD_HALF)];
