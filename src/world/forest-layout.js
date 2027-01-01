import { createRandom } from './random.js';
import { WORLD_HALF, pathDistance } from './terrain.js';

const CLEARING_TREES = ['Tree_1_A', 'Tree_1_B', 'Tree_2_B', 'Tree_2_C', 'Tree_3_A', 'Tree_3_B'];
const EDGE_TREES = ['Tree_1_A', 'Tree_2_A', 'Tree_2_B', 'Tree_2_C', 'Tree_4_A', 'Tree_4_B', 'Tree_4_B'];
const SMALL_ROCKS = ['Rock_1_A', 'Rock_1_D', 'Rock_1_G', 'Rock_2_B', 'Rock_2_D', 'Rock_3_G', 'Rock_3_K'];
const LARGE_ROCKS = ['Rock_1_J', 'Rock_1_K', 'Rock_1_L', 'Rock_1_M', 'Rock_1_N', 'Rock_3_M', 'Rock_3_N', 'Rock_3_Q', 'Rock_3_R'];
const BUSHES = ['Bush_1_B', 'Bush_1_D', 'Bush_2_C', 'Bush_3_A', 'Bush_4_C'];
const GRASS = ['Grass_1_B_Singlesided', 'Grass_1_B_Singlesided', 'Grass_2_B_Singlesided', 'Grass_2_B_Singlesided', 'Grass_1_C_Singlesided'];

/** Where every plant and rock stands. Spacing keeps trunks and rocks from overlapping. */
export function createLayout(seed = 7) {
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
      const limit = WORLD_HALF - 1.5;
      if (Math.abs(x) > limit || Math.abs(z) > limit || pathDistance(x, z) < path) continue;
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
  return props;
}
