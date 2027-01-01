import { Vector3 } from 'three';
import { createRandom, noise } from './random.js';
import { CHUNK_SIZE, isCutAway, normalAt } from './terrain.js';
import { SITE_PLANTS } from './sites-plan.js';
import { finish } from './work.js';
import { PLANTS, insideBuilding, nearDecoration } from './village-plan.js';
import { PLACES, VIEWPOINT, WORLD_HALF, clearingPathDistance, naturalRim, rimSide, riverDistance, roadDistance, smoothstep } from './world-map.js';


const CLEARING_TREES = ['Tree_1_A', 'Tree_1_B', 'Tree_2_B', 'Tree_2_C', 'Tree_3_A', 'Tree_3_B'];
const EDGE_TREES = ['Tree_1_A', 'Tree_2_A', 'Tree_2_B', 'Tree_2_C', 'Tree_4_A', 'Tree_4_B', 'Tree_4_B'];
const SMALL_ROCKS = ['Rock_1_A', 'Rock_1_D', 'Rock_1_G', 'Rock_2_B', 'Rock_2_D', 'Rock_3_G', 'Rock_3_K'];
const LARGE_ROCKS = ['Rock_1_J', 'Rock_1_K', 'Rock_1_L', 'Rock_1_M', 'Rock_1_N', 'Rock_3_M', 'Rock_3_N', 'Rock_3_Q', 'Rock_3_R'];
const BUSHES = ['Bush_1_B', 'Bush_1_D', 'Bush_2_C', 'Bush_3_A', 'Bush_4_C'];
const GRASS = ['Grass_1_B_Singlesided', 'Grass_1_B_Singlesided', 'Grass_2_B_Singlesided', 'Grass_2_B_Singlesided', 'Grass_1_C_Singlesided'];

/** The Phase 1 clearing filled this square. */
const CLEARING_HALF = 40;

/** Everything in the Phase 1 clearing. Spacing keeps trunks and rocks from overlapping. */
export function createClearingLayout(seed = 7) {
  const random = createRandom(seed);
  const placed = [];
  const props = [];

  function scatter({ models, kind, count, inner, outer, spacing, path, scale }) {
    let added = 0;
    for (let attempt = 0; attempt < count * 30 && added < count; attempt++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(inner ** 2 + random() * (outer ** 2 - inner ** 2));
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const limit = CLEARING_HALF - 1.5;
      if (Math.abs(x) > limit || Math.abs(z) > limit || clearingPathDistance(x, z) < path) continue;
      if (spacing && placed.some((other) => Math.hypot(other.x - x, other.z - z) < (other.spacing + spacing) / 2)) continue;
      if (spacing) placed.push({ x, z, spacing });
      const model = `${models[Math.floor(random() * models.length)]}_Color1`;
      props.push({ model, kind, x, z, turn: random() * Math.PI * 2, scale: scale[0] + random() * (scale[1] - scale[0]) });
      added++;
    }
  }

  scatter({ models: LARGE_ROCKS, kind: 'rock', count: 34, inner: 27.5, outer: 34, spacing: 4.6, path: 2.5, scale: [0.9, 1.35] });
  scatter({ models: EDGE_TREES, kind: 'tree', count: 60, inner: 25, outer: 50, spacing: 3, path: 3, scale: [0.95, 1.35] });
  scatter({ models: LARGE_ROCKS, kind: 'rock', count: 4, inner: 12, outer: 24, spacing: 7, path: 4, scale: [0.7, 0.95] });
  scatter({ models: CLEARING_TREES, kind: 'tree', count: 18, inner: 8, outer: 25, spacing: 5, path: 3, scale: [0.9, 1.2] });
  scatter({ models: SMALL_ROCKS, kind: 'rock', count: 18, inner: 5, outer: 26, spacing: 3, path: 2.2, scale: [0.8, 1.2] });
  scatter({ models: BUSHES, kind: 'bush', count: 46, inner: 6, outer: 32, spacing: 2, path: 2.2, scale: [0.8, 1.2] });
  scatter({ models: GRASS, kind: 'grass', count: 230, inner: 2, outer: 30, spacing: 0, path: 1.5, scale: [0.7, 1.15] });
  // The new roads leave through the banks, so nothing may stand in them.
  return props.filter(({ kind, x, z }) => Math.hypot(x, z) < 26 || roadDistance(x, z) > (kind === 'grass' ? 1.5 : 4.2));
}

const clearing = new Map();
for (const prop of createClearingLayout()) {
  const key = `${Math.floor(prop.x / CHUNK_SIZE)},${Math.floor(prop.z / CHUNK_SIZE)}`;
  if (!clearing.has(key)) clearing.set(key, []);
  clearing.get(key).push(prop);
}

const WILD_TREES = ['Tree_1_A', 'Tree_1_A', 'Tree_2_A', 'Tree_2_A', 'Tree_2_B', 'Tree_4_A', 'Tree_4_A', 'Tree_4_B', 'Tree_4_B', 'Tree_3_A'];
const WILD_GRASS = ['Grass_1_B_Singlesided', 'Grass_2_B_Singlesided', 'Grass_1_C_Singlesided'];
/** One plant or rock per cell at most, moved by less than half a cell, so none overlap. */
const CELL = 5;
const JITTER = 1.5;
const GRASS_PER_CHUNK = 14;
/** Ground steeper than this is bare rock. */
const STEEP = 0.72;

/** Every plant and rock in one chunk. Always the same for the same chunk. */
export const layoutFor = (cx, cz) => finish(layoutSteps(cx, cz));

/** The same in small steps, see work.js. */
export function* layoutSteps(cx, cz) {
  if (Math.abs(cx + 0.5) < 2 && Math.abs(cz + 0.5) < 2) return clearing.get(`${cx},${cz}`) ?? [];
  const random = createRandom((cx + 64) * 7919 + (cz + 64) * 104729);
  const props = [];
  const add = (models, kind, x, z, low, high) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF - 1) return;
    const model = `${models[Math.floor(random() * models.length)]}_Color1`;
    props.push({ model, kind, x, z, turn: random() * Math.PI * 2, scale: low + random() * (high - low) });
  };
  for (let iz = 0; iz < CHUNK_SIZE / CELL; iz++) {
    for (let ix = 0; ix < CHUNK_SIZE / CELL; ix++) {
      const x = cx * CHUNK_SIZE + (ix + 0.5) * CELL + (random() * 2 - 1) * JITTER;
      const z = cz * CHUNK_SIZE + (iz + 0.5) * CELL + (random() * 2 - 1) * JITTER;
      const pick = random();
      const kind = choose(x, z, pick);
      if (kind === 'tree') add(WILD_TREES, 'tree', x, z, 0.95, 1.45);
      if (kind === 'cliff') add(LARGE_ROCKS, 'rock', x, z, 1, 1.35);
      if (kind === 'boulder') add(LARGE_ROCKS, 'rock', x, z, 0.6, 0.85);
      if (kind === 'rock') add(SMALL_ROCKS, 'rock', x, z, 0.8, 1.3);
      if (kind === 'bush') add(BUSHES, 'bush', x, z, 0.85, 1.35);
      if (ix % 2) yield;
    }
  }
  for (let i = 0; i < GRASS_PER_CHUNK; i++) {
    if (i % 7 === 0) yield;
    const x = (cx + random()) * CHUNK_SIZE;
    const z = (cz + random()) * CHUNK_SIZE;
    if (roadDistance(x, z) > 1.7 && riverDistance(x, z) > 7.5 && naturalRim(x, z) < 1 && !insideBuilding(x, z, 0.3) && !isCutAway(x, z)) add(WILD_GRASS, 'grass', x, z, 0.8, 1.3);
  }
  // Nothing grows on walls of rock. Removed at the end, so that all other plants stay where they were.
  for (let i = props.length - 1; i >= 0; i--) if (props[i].kind === 'grass' && normalAt(props[i].x, props[i].z, up).y < STEEP) props.splice(i, 1);
  for (const [model, kind, x, z, turn, scale] of [...PLANTS, ...SITE_PLANTS]) {
    if (Math.floor(x / CHUNK_SIZE) === cx && Math.floor(z / CHUNK_SIZE) === cz) props.push({ model: `${model}_Color1`, kind, x, z, turn, scale });
  }
  return props;
}

/** True in and right beside the cuttings that lead into caves, and where caves come close to the surface. */
const isOpened = (x, z) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dz]) => isCutAway(x + dx, z + dz));

const up = new Vector3();

function choose(x, z, pick) {
  const rim = naturalRim(x, z);
  const side = rimSide(x, z);
  if (rim > 0) {
    if (side === 'south') return null;
    if (side === 'east' && rim < 7 && pick < 0.55) return 'cliff';
    if (side === 'north' && rim < 2.5 && pick < 0.3) return 'cliff';
    if (side === 'west' && pick < 0.85) return 'tree';
    return rim > 8 && pick < 0.45 ? 'tree' : null;
  }
  const river = riverDistance(x, z);
  if (river < 8) return null;
  if (river < 11) return pick < 0.2 ? 'rock' : pick < 0.4 ? 'bush' : null;
  if (roadDistance(x, z) < 3.6) return null;
  for (const place of Object.values(PLACES)) if (Math.hypot(x - place.x, z - place.z) < place.clear) return null;
  if (isOpened(x, z)) return null;
  if (nearDecoration(x, z, 1.8) || insideBuilding(x, z, 2)) return null;
  if (Math.hypot(x - VIEWPOINT.x, z - VIEWPOINT.z) < 9) return null;
  if (normalAt(x, z, up).y < STEEP) return pick < 0.3 ? 'rock' : null;

  // Thick woods and open meadows take turns. The west becomes deep forest.
  const woods = smoothstep(0.38, 0.62, noise(x * 0.028 + 5, z * 0.028 + 70));
  const west = side === 'west' ? smoothstep(-28, -4, rim) : 0;
  const trees = Math.max(0.1 + 0.48 * woods, west * 0.8);
  if (pick < trees) return 'tree';
  if (pick < trees + 0.15) return 'bush';
  if (pick < trees + 0.2) return 'rock';
  return pick < trees + 0.225 ? 'boulder' : null;
}
