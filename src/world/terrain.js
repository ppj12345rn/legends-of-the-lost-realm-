import * as THREE from 'three';
import { noise } from './random.js';

export const WORLD_HALF = 40;
/** The player is stopped here, on the banks that surround the clearing. */
export const BOUNDARY_RADIUS = 35;

const SIZE = WORLD_HALF * 2;
const CHUNKS = 4;
const CHUNK_SIZE = SIZE / CHUNKS;
const ROW = SIZE + 1;
const BANK_HEIGHT = 7;

// The path runs through the clearing and ends at the foot of the banks.
const PATH = [[-25, 9], [-16, 11], [-8, 5], [0, 1], [8, -3], [13, -11], [22, -15]];

const smoothstep = (low, high, value) => {
  const t = Math.min(Math.max((value - low) / (high - low), 0), 1);
  return t * t * (3 - 2 * t);
};

const pathPoints = new THREE.CatmullRomCurve3(PATH.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(60);

/** Distance to the middle of the path. */
export function pathDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < pathPoints.length; i++) {
    const a = pathPoints[i - 1];
    const dx = pathPoints[i].x - a.x;
    const dz = pathPoints[i].z - a.z;
    const t = Math.min(Math.max(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0), 1);
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return best;
}

function shape(x, z) {
  const radius = Math.hypot(x, z);
  const hills = noise(x * 0.09 + 7, z * 0.09 + 3) * 3.4 + noise(x * 0.23, z * 0.23) * 0.5;
  const calm = 0.18 + 0.82 * smoothstep(6, 17, radius);
  const beside = 0.3 + 0.7 * smoothstep(1, 6, pathDistance(x, z));
  const edge = radius + (noise(x * 0.15 + 20, z * 0.15) - 0.5) * 3;
  return hills * calm * beside + BANK_HEIGHT * smoothstep(27, 35, edge);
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
};

function paint(x, z, normal, color) {
  color.copy(COLORS.darkGrass).lerp(COLORS.grass, smoothstep(0.25, 0.75, noise(x * 0.2 + 50, z * 0.2)));
  color.lerp(COLORS.rock, 1 - smoothstep(0.64, 0.8, normal.y));
  const ragged = pathDistance(x, z) + (noise(x * 0.8, z * 0.8 + 9) - 0.5) * 0.9;
  return color.lerp(COLORS.soil, 1 - smoothstep(0.9, 1.8, ragged));
}

/** The visible ground, in square chunks so that parts behind the camera are skipped. */
export function createTerrain() {
  const group = new THREE.Group();
  group.name = 'Terrain';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const normal = new THREE.Vector3();
  const color = new THREE.Color();

  for (let chunk = 0; chunk < CHUNKS * CHUNKS; chunk++) {
    const x0 = (chunk % CHUNKS) * CHUNK_SIZE - WORLD_HALF;
    const z0 = Math.floor(chunk / CHUNKS) * CHUNK_SIZE - WORLD_HALF;
    const positions = [];
    const normals = [];
    const colors = [];
    const index = [];
    const row = CHUNK_SIZE + 1;
    for (let iz = 0; iz < row; iz++) {
      for (let ix = 0; ix < row; ix++) {
        const x = x0 + ix;
        const z = z0 + iz;
        positions.push(x, heights[(z + WORLD_HALF) * ROW + x + WORLD_HALF], z);
        normals.push(...normalAt(x, z, normal));
        colors.push(...paint(x, z, normal, color));
        if (ix === 0 || iz === 0) continue;
        const d = iz * row + ix;
        const [a, b, c] = [d - row - 1, d - row, d - 1];
        index.push(a, c, b, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
