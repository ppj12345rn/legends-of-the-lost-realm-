// What stands in the caves and ruins. Plain lists, so places are easy to change.
// [model, x, z, { y, turn, scale, solid }]. `y` is a height in the world, or left out to rest on the ground.

import { ALTAR, CHESTS, LEVER, TORCHES } from '../interaction/objects-plan.js';

/** Level of the courtyard and of the room under it. */
const COURT = 4.2;
const CELLAR = -1.8;
const SIDE = Math.PI / 2;

const wall = (model, x, z, turn = 0, y = COURT, scale = 1) => [model, x, z, { y, turn, scale, solid: 'wall' }];
const low = (x, z, turn, wide = 1, high = 1.25) => wall('wall', x, z, turn, CELLAR, [wide, high, 1]);

/** The lower part of the chest in a hollow, with coins in it. The lid moves, so chests.js adds it. */
const chestIn = (place) => CHESTS.filter(({ hollow }) => hollow === place).flatMap(({ model, x, z, turn }) => [
  [model, x, z, { turn }],
  // The golden chest is full of gold by itself.
  ...(model === 'chest_gold' ? [] : [[-0.45, 0.1, 0.4], [-0.1, 0.25, 0.46], [0.3, 0.05, 0.42], [0.5, 0.3, 0.38], [0.1, -0.1, 0.52], [-0.3, -0.15, 0.48]]).map(([dx, dz, lift], i) => [
    'coin', x + dx * Math.cos(turn) + dz * Math.sin(turn), z - dx * Math.sin(turn) + dz * Math.cos(turn), { turn: i, lift, scale: 1.45 },
  ]),
]);

const tiles = [];
// North row first. L whole, R broken by rocks, S four small ones, B small and broken, . bare earth.
['LLSLLL', 'LRLLLL', 'L.BL..', 'S.LB..', '.LSL..', 'L.LLL.'].forEach((row, i) => [...row].forEach((kind, k) => {
  const [x, z] = [85 + k * 4, 15 + i * 4];
  if (kind === 'L') tiles.push(['floor_tile_large', x, z, { y: COURT + 0.05, turn: ((i + k) % 4) * SIDE, solid: 'slab' }]);
  if (kind === 'R') tiles.push(['floor_tile_large_rocks', x, z, { y: COURT + 0.05, turn: 1.571, solid: 'slab' }]);
  if (kind === 'S' || kind === 'B') {
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (kind === 'B' && dx * dz > 0) continue;
      tiles.push([kind === 'B' ? 'floor_tile_small_broken_A' : 'floor_tile_small', x + dx, z + dz, { y: COURT + 0.05, solid: 'slab' }]);
    }
  }
}));
// Narrow strips on both sides of the stairs.
for (let z = 22; z < 34; z += 2) for (const x of [100, 106.4]) tiles.push(['floor_tile_small', x, z, { y: COURT + 0.05, solid: 'slab' }]);

const RUINS = [
  // The gate in the west. Its iron bars belong to gate.js and are drawn up into the wall above.
  wall('wall', 83, 15, SIDE), wall('wall_sloped', 83, 15, SIDE, COURT + 4),
  wall('wall', 83, 23, SIDE), wall('wall_sloped', 83, 23, -SIDE, COURT + 4),
  wall('wall_gated', 83, 19, SIDE, COURT + 4),
  ['torch_mounted', 82.5, 16.2, { y: COURT + 2.5, turn: -SIDE }], ['torch_mounted', 82.5, 21.8, { y: COURT + 2.5, turn: -SIDE }],
  wall('wall_broken', 83, 27, SIDE), wall('wall_sloped', 83, 35, SIDE),
  ['rubble_half', 83.4, 32, { turn: SIDE, scale: 0.7, solid: 'wall' }],
  // North, with a gap where a faint trail leaves.
  wall('wall', 85, 13), wall('wall_broken', 89, 13), wall('wall_sloped', 93, 13, Math.PI), wall('wall_sloped', 101, 13, Math.PI), wall('wall', 105, 13),
  // East.
  wall('wall', 107, 15, SIDE), wall('wall', 107, 19, SIDE), wall('wall_broken', 107, 23, SIDE), wall('wall', 107, 27, SIDE), wall('wall_sloped', 107, 31, -SIDE),
  // South, open where the loop road arrives.
  wall('wall', 85, 37), wall('wall_sloped', 89, 37), wall('wall_broken', 105, 37),
  ['rubble_large', 102, 38.4, { turn: 0.5, scale: 0.6, solid: 'wall' }],
  // Inner walls hide the stairs from the gate.
  wall('wall', 100.5, 23, SIDE), wall('wall_broken', 100.5, 27, SIDE), wall('wall_sloped', 100.5, 31, -SIDE),
  wall('barrier', 103, 21, 0),
  // Pillars, two of them broken.
  ['pillar', 89, 20, { y: COURT, solid: 'wall' }], ['pillar', 95, 20, { y: COURT, scale: [1, 0.42, 1], solid: 'wall' }],
  ['pillar', 89, 30, { y: COURT, scale: [1, 0.55, 1], solid: 'wall' }], ['pillar', 95, 30, { y: COURT, solid: 'wall' }],
  ['rubble_half', 91, 32.2, { y: COURT, turn: 2.3, scale: 0.32, solid: 'wall' }],
  ['column', ALTAR.x, ALTAR.z, { y: COURT, scale: 1.25, solid: 'wall' }],
  ['barrel_large', 85.3, 14.6, { y: COURT + 0.1, solid: 'wall' }], ['box_large', 104.9, 15, { y: COURT + 0.1, turn: 0.3, solid: 'wall' }],
  // The foot of the lever, and torches that wait to be lit. What moves or burns is added by gate.js and torches.js.
  ['column', LEVER.x, LEVER.z, { scale: [1, 0.72, 1], solid: 'wall' }],
  ...TORCHES.map(({ x, z }) => ['torch', x, z, { lift: 0.6, scale: 1.45, solid: 'wall' }]),
  // Two low steps under the altar. Even where the upper one reaches past the lower, it is low enough to step on.
  ['floor_tile_large', ALTAR.x, ALTAR.z, { y: COURT + 0.08, scale: 1.05, solid: 'slab' }],
  ['floor_tile_large', ALTAR.x, ALTAR.z, { y: COURT + 0.23, turn: Math.PI / 4, scale: 0.85, solid: 'slab' }],
  ...tiles,
];

const CELLAR_ROOM = [
  // Walls beside the stairs, with their feet below the steps.
  ...[23, 27, 31].flatMap((z) => [low(100.5, z, SIDE, 1, 1.5), low(105.5, z, SIDE, 1, 1.5)]),
  low(100.5, 19.6, SIDE, 0.72), low(105.5, 19.6, SIDE, 0.72),
  ...[91, 95, 99, 103].map((x) => low(x, 10)), ...[91, 95, 99].map((x) => low(x, 18)),
  ...[12, 16].flatMap((z) => [low(89, z, SIDE), low(105, z, SIDE)]),
  ['stairs_long_modular_center', 103, 32, { y: 0.16, turn: Math.PI, scale: [2, 1, 1], steps: true }], ['stairs_long_modular_center', 103, 24, { y: -3.84, turn: Math.PI, scale: [2, 1, 1], steps: true }],
  ...[91, 95, 99, 103].flatMap((x) => [12, 16].map((z) => ['floor_tile_large', x, z, { y: CELLAR + 0.02 }])),
  ['torch_mounted', 92.2, 10.5, { y: CELLAR + 2.3 }], ['torch_mounted', 99.5, 10.5, { y: CELLAR + 2.3 }], ['torch_mounted', 95, 17.5, { y: CELLAR + 2.3, turn: Math.PI }],
  ['banner_patternA_green', 95.8, 10.1, { y: CELLAR + 0.5 }],
  ['column', 92, 14, { y: CELLAR, scale: 1.1, solid: 'wall' }], ['candle_triple', 92, 14, { y: CELLAR + 1.35 }],
  ['barrel_large', 90.6, 16.3, { y: CELLAR, solid: 'wall' }], ['box_large', 90.7, 11.6, { y: CELLAR, turn: 0.4, solid: 'wall' }],
  ['table_medium_broken', 98.4, 15.9, { y: CELLAR, turn: 0.5, solid: 'wall' }],
  ...chestIn('cellar'),
];

const torch = (x, z) => ['torch_lit', x, z, { lift: 0.55, scale: 1.45, solid: 'wall' }];
/** Rocks from the forest pack, in the brown of the dungeon pack. */
const rock = (model, x, z, turn, scale) => [`rock:${model}`, x, z, { turn, scale, lift: -0.25, solid: 'rock' }];

const CAVE = [
  torch(-90.1, -79), torch(-98.2, -88.4), torch(-94.5, -99), torch(-82.5, -98.3), torch(-76.8, -86.4),
  rock('Rock_3_R', -99.3, -93.6, 0.4, [0.8, 1.7, 0.8]), rock('Rock_3_N', -97.2, -98, 2, [0.7, 1.2, 0.7]), rock('Rock_1_J', -88.6, -99, 1, [0.6, 0.9, 0.6]),
  rock('Rock_3_Q', -91.4, -93.4, 3, [0.55, 1.1, 0.55]),
  rock('Rock_2_D', -99.2, -90.8, 1, 1.1), rock('Rock_1_G', -87.3, -88.4, 2, 1.2),
  ['barrel_large', -71.7, -90, { solid: 'wall' }], ['box_large', -71.9, -86.8, { turn: 0.5, solid: 'wall' }], ['box_large', -74.3, -86.1, { turn: 1.2, scale: 0.8, solid: 'wall' }],
  ['candle_triple', -71.9, -86.8, { lift: 1.5 }],
  ...chestIn('cave'),
];

const FALLS = [
  torch(49.6, -117.6), torch(63.9, -118.6),
  rock('Rock_3_R', 57.4, -114.6, 1, [0.5, 1.4, 0.5]), rock('Rock_3_N', 58.2, -119.6, 2, [0.6, 1, 0.6]), rock('Rock_2_B', 62.8, -119.9, 2, 1.1),
  // Low rocks at the edge keep Aeren from walking through the falling water.
  rock('Rock_1_D', 59.2, -106.3, 0.3, 1.3), rock('Rock_1_G', 60.9, -106.5, 2, 1.4), rock('Rock_2_D', 62.5, -106.3, 1, 1.3),
  ['column', 64, -115.6, { scale: 1.1, solid: 'wall' }], ['candle_triple', 64, -115.6, { lift: 1.4 }],
  ...chestIn('falls'),
];

const bloom = (color, x, z, scale = 0.55) => [`${color}:Bush_1_B`, x, z, { turn: x * 7, scale }];
const GARDEN = [
  ['pink:Tree_3_A', 109, -40.5, { turn: 1, scale: 1.25, solid: 'wall' }], ['pink:Tree_3_B', 98.6, -43.4, { turn: 2, scale: 1.15, solid: 'wall' }], ['white:Tree_3_A', 111.5, -32, { turn: 4, scale: 1, solid: 'wall' }],
  ['column', 105, -36.5, { scale: 1.25, solid: 'wall' }], ['pillar', 107.5, -43.5, { scale: [1, 0.5, 1], solid: 'wall' }], ['pillar', 95.5, -34, { scale: [1, 0.8, 1], solid: 'wall' }], ['pillar', 103, -44.8, { solid: 'wall' }],
  ...[['pink', 103, -33.6], ['yellow', 104.2, -33.2], ['white', 106.6, -33.9], ['pink', 107.6, -35.6], ['yellow', 107.4, -37.8], ['white', 103.2, -40], ['pink', 105.6, -39.8], ['yellow', 101.4, -42.6], ['pink', 94.9, -37.6], ['white', 97.6, -31.4], ['yellow', 109.6, -29.6], ['pink', 100.3, -29.4], ['white', 99.2, -32.2], ['yellow', 96.6, -40.9], ['white', 110.8, -36.6], ['yellow', 95.6, -39.6], ['pink', 106.4, -46], ['white', 101, -46]].map(([color, x, z]) => bloom(color, x, z, 0.45 + (x % 1) * 0.2)),
];
/** Single flowers that grow nowhere else lead from the ruins to the garden. */
const FLOWER_TRAIL = [bloom('pink', 98.4, 10.6), bloom('yellow', 97.4, 5.6), bloom('pink', 101.8, 2.2), bloom('white', 101.2, -2.6), bloom('pink', 104.6, -6.4), bloom('yellow', 102.9, -9.4)];
/** And three more by the pool point at the bushes beside the waterfall. */
const FALLS_TRAIL = [bloom('white', 46.9, -92.6), bloom('pink', 47.8, -97), bloom('white', 49.6, -102.6)];

/**
 * `above` stands under the sky, `below` is lit by the torches of the hollow. `center` and `radius` tell how far away the
 * place is. Close to it the full models are shown, elsewhere the light ones.
 */
export const SITES = [
  { name: 'ruins', hollow: 'cellar', center: [95, 25], radius: 17, above: [...RUINS, ...FLOWER_TRAIL], below: CELLAR_ROOM },
  { name: 'cave', hollow: 'cave', center: [-86, -88], radius: 17, above: [], below: CAVE },
  { name: 'falls', hollow: 'falls', center: [57, -113], radius: 11, above: FALLS_TRAIL, below: FALLS },
  { name: 'garden', hollow: 'garden', center: [104, -33], radius: 17, above: GARDEN, below: [torch(106.2, -19.2)] },
];

/** Torches under the sky: [x, height, z]. */
export const OPEN_TORCHES = [[82.05, COURT + 3.2, 16.2], [82.05, COURT + 3.2, 21.8]];

/** Thick bushes over the two hidden entrances: [model, x, z, turn, scale]. They bend aside when Aeren pushes through. */
export const SCREENS = [
  ['Bush_1_B', 47.9, -106.6, 0, 2.2], ['Bush_4_C', 50, -106.9, 1, 2.4], ['Bush_2_C', 52, -107.4, 2, 2.1], ['Bush_3_A', 50.6, -109, 0, 2],
  ['Bush_1_B', 101.9, -14, 0, 2.3], ['Bush_3_A', 106.2, -14.2, 1, 2.2], ['Bush_2_C', 104.1, -12.8, 3, 2.4], ['Bush_4_C', 103.4, -15.8, 2, 2],
];

/** Rocks and bushes around the entrances: [model, kind, x, z, turn, scale]. */
export const SITE_PLANTS = [
  ['Rock_3_R', 'rock', -91.9, -74.6, 0.5, 1.2], ['Rock_1_K', 'rock', -82, -74.4, 2, 1.1], ['Rock_3_N', 'rock', -92.6, -71, 1, 0.9],
  ['Bush_2_C', 'bush', -93.3, -72.6, 0, 1.2], ['Bush_1_D', 'bush', -81.3, -72.6, 1, 1.2], ['Bush_3_A', 'bush', -81.6, -69.6, 2, 1],
  ['Tree_2_A', 'tree', -96, -70.5, 0, 1.2], ['Tree_4_A', 'tree', -78, -71, 2, 1.2],
  ['Rock_3_Q', 'rock', 46.1, -106.5, 2, 0.9], ['Rock_1_J', 'rock', 54.8, -107.6, 1, 0.7], ['Tree_1_A', 'tree', 44.6, -99, 2, 1.25], ['Bush_2_C', 'bush', 46, -109.3, 1, 1.1], ['Tree_2_B', 'tree', 44.4, -104.4, 1, 1.1],
  ['Rock_3_M', 'rock', 100.2, -14.6, 1, 0.9], ['Rock_1_L', 'rock', 108.2, -14.4, 2, 0.9],  ['Tree_2_A', 'tree', 99, -9.6, 2, 1.2], ['Tree_1_A', 'tree', 109.4, -10.2, 1, 1.2],
  ['Bush_1_D', 'bush', 94.6, -28.6, 1, 1.1], ['Bush_4_C', 'bush', 112.6, -38.8, 2, 1.1], ['Bush_3_A', 'bush', 99.4, -26.6, 0, 1], ['Bush_2_C', 'bush', 109.4, -45, 1, 1.1],
];
