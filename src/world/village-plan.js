// The plan of Willowbrook. Positions in the lists are measured from the well.

/** The well stands here, in the middle of the square. */
export const VILLAGE = { x: -75, z: 70 };
/** Radius of the village square. */
export const SQUARE = 8.5;

const BUILDING_SCALE = 8;
const WELL_SCALE = 5;
const PROP_SCALE = 6;
const FENCE_SCALE = 3;
const FENCE_LENGTH = 1.157 * FENCE_SCALE;

/** Width, depth and how far the front step is from the middle, at the scale each one has in the village. */
const SIZES = {
  building_home_A_blue: [6.3, 6.9, 3],
  building_home_B_blue: [7, 8.8, 4.3],
  building_tavern_yellow: [9.4, 10.6, 5.2],
  building_market_yellow: [14.4, 10.5, 5],
  building_blacksmith_blue: [10.3, 10, 5],
  building_windmill_blue: [9, 6.5, 3.4],
  building_well_blue: [3.3, 3.8, 1.9],
};

/** Slopes over the steps to a raised front door: left and right side, front and back, and height, at scale 8. */
export const STEPS = {
  building_home_B_blue: [-0.35, 2.4, 4.9, 2.95, 1.67],
  building_tavern_yellow: [-2.5, -0.55, 5.6, 3.5, 1.67],
};

// [model, x, z, the spot it faces, a small extra turn]
const PLACED = [
  ['building_tavern_yellow', -2.5, -19, [0, 0], 0.08],
  ['building_home_A_blue', 18, -6, [0, 0], -0.12],
  ['building_home_B_blue', 13, 14.5, [0, 0], 0.15],
  ['building_market_yellow', -1, 19, [0, 0], -0.1],
  ['building_home_A_blue', -16.5, 12.5, [0, 0], 0.2],
  ['building_blacksmith_blue', -16, -12.5, [0, 0], -0.1],
  ['building_windmill_blue', -34, -4, [0, 0], 0.05],
  ['building_home_B_blue', 10.5, -25, [17, -18], 0.1],
  ['building_home_A_blue', 31, 14.5, [28, 5], 0.15],
  ['building_well_blue', 0, 0, [3, 6], 0],
];

export const BUILDINGS = PLACED.map(([model, x, z, [faceX, faceZ], extra]) => ({
  model,
  x: VILLAGE.x + x,
  z: VILLAGE.z + z,
  turn: Math.atan2(faceX - x, faceZ - z) + extra,
  scale: model === 'building_well_blue' ? WELL_SCALE : BUILDING_SCALE,
  size: SIZES[model],
}));

/** True when a spot is under a building, or within `margin` of one. */
export function insideBuilding(x, z, margin = 0) {
  return BUILDINGS.some((building) => {
    const [dx, dz] = [x - building.x, z - building.z];
    const [sin, cos] = [Math.sin(building.turn), Math.cos(building.turn)];
    const [width, depth] = building.size;
    return Math.abs(dx * cos - dz * sin) < width / 2 + margin && Math.abs(dx * sin + dz * cos) < depth / 2 + margin;
  });
}

/** The spot in front of a building's door. */
function doorOf(index, side = 0) {
  const { x, z, turn, size } = BUILDINGS[index];
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  return [x + sin * (size[2] + 0.5) + cos * side, z + cos * (size[2] + 0.5) - sin * side];
}
const at = (x, z) => [VILLAGE.x + x, VILLAGE.z + z];

/** Trodden paths from the square and the roads to every door. */
export const LANES = [
  [at(-1, -6), at(-2.6, -10), doorOf(0, -1.5)],
  [at(6, -1), at(10.5, -2), doorOf(1)],
  [at(5, 5), at(7, 9), doorOf(2, 1)],
  [at(0, 6), at(1, 10), doorOf(3)],
  [at(-6, 3), at(-10, 7.5), doorOf(4)],
  [at(-5, -4), at(-9, -6), doorOf(5)],
  [at(-7, 0), at(-16, 1), at(-24, -2.5), doorOf(6)],
  [at(18, -19), at(16.5, -19.5), doorOf(7, 1)],
  [at(26, 5), at(27, 7.5), doorOf(8)],
  // A shortcut behind the blacksmith's, from the windmill to the tavern.
  [at(-26, -3), at(-25, -12), at(-19, -23), at(-9, -27), at(-9.5, -14), at(-5, -7)],
];

// Fences bend around the gardens and the fields.
const FENCES = [
  [[20, -13], [27, -12], [28.5, -4], [25, 0.5]],
  [[-13, 19.5], [-21, 20.5], [-26, 13], [-24.5, 6]],
  [[10, 22], [17, 24], [22.5, 18]],
  [[35, 8.5], [39, 14], [35, 21], [28, 21.5]],
  [[6, -31.5], [13, -33], [18, -28.5]],
  [[-28.5, 20], [-37, 21], [-46, 18], [-47, 8]],
  [[-27, -23.5], [-36, -24], [-41, -18]],
];

/** [model, x, z, turn, scale, whether it stops the player] */
const SCATTERED = [
  ['building_grain', -33.5, 13.5, 0.15, 4, false],
  ['building_grain', -41.5, 12, 0.1, 4, false],
  ['building_grain', -33.5, -17.5, -0.3, 4, false],
  ['barrel', 4.6, -15.6, 0.4], ['barrel', 5.9, -16.6, 1], ['barrel', 6.9, -15.4, 2],
  ['crate_A_big', 7.6, 15.9, 0.3], ['crate_B_small', 7.9, 17.7, 0.9], ['crate_open', -9.8, 16, 0.2], ['sack', -9.3, 14.1, 1.2], ['sack', -8.4, 13.2, 2.4],
  ['wheelbarrow', -27.5, 2.2, 0.9], ['sack', -29.3, 1.6, 0.4], ['pallet', -28.6, -9.2, 0.3],
  ['resource_lumber', -23.3, -9.2, 1.2, 3.5], ['crate_A_big', -11.3, -18.7, 0.5], ['barrel', -12.8, -19.6, 0],
  ['resource_lumber', 22.8, -6.8, 0.2, 3.5], ['resource_lumber', 36, 13.5, 1.5, 3.5], ['barrel', 18.7, 15.6, 0],
  ['barrel', -20.5, 9.5, 0], ['crate_B_small', -20.8, 8, 0.6], ['bucket_water', 2.6, 1.2, 0.5, 4.5], ['bucket_water', -11.2, 10.6, 1, 4.5],
  ['barrel', 15.6, -27.6, 0], ['crate_B_small', 6.2, -21.4, 0.4],
];

export const DECORATIONS = SCATTERED.map(([model, x, z, turn, scale = PROP_SCALE, solid = true]) => ({ model, x: VILLAGE.x + x, z: VILLAGE.z + z, turn, scale, solid }));
for (const fence of FENCES) {
  for (let i = 1; i < fence.length; i++) {
    const [[ax, az], [bx, bz]] = [fence[i - 1], fence[i]];
    const length = Math.hypot(bx - ax, bz - az);
    const pieces = Math.max(Math.round(length / FENCE_LENGTH), 1);
    for (let k = 0; k < pieces; k++) {
      const t = (k + 0.5) / pieces;
      DECORATIONS.push({
        model: 'fence_wood_straight',
        x: VILLAGE.x + ax + (bx - ax) * t,
        z: VILLAGE.z + az + (bz - az) * t,
        turn: Math.atan2(bx - ax, bz - az),
        scale: FENCE_SCALE,
        stretch: length / pieces / FENCE_LENGTH,
        solid: true,
      });
    }
  }
}

/** True where a fence, a field or another decoration needs the space. */
export const nearDecoration = (x, z, margin) =>
  DECORATIONS.some((item) => Math.hypot(x - item.x, z - item.z) < margin + (item.model === 'building_grain' ? 4.2 : 1));

/** Trees and bushes of the village: [model, kind, x, z, turn, scale]. */
export const PLANTS = [
  ['Tree_2_B', 'tree', 23.5, -9.5, 1, 1.1], ['Tree_1_A', 'tree', -20, 24, 2, 1.1], ['Tree_2_C', 'tree', 17, 20, 3, 1],
  ['Tree_1_B', 'tree', 11.5, 5.6, 0.5, 0.9], ['Tree_3_A', 'tree', -14.5, 4.6, 4, 0.9], ['Tree_2_A', 'tree', 3.5, 29.5, 1, 1.2],
  ['Tree_1_A', 'tree', -10, 29, 5, 1.2], ['Tree_2_B', 'tree', 1, -29.5, 2, 1.2], ['Tree_4_A', 'tree', -23, -25, 2, 1.1],
  ['Tree_1_A', 'tree', 24, 12.5, 1, 1], ['Tree_4_B', 'tree', 27, -19, 3, 1.1], ['Tree_2_C', 'tree', 19, -27, 0, 1.1],
  ['Bush_1_B', 'bush', 14.5, -10.3, 0, 1], ['Bush_2_C', 'bush', 22.8, -1.8, 1, 1], ['Bush_3_A', 'bush', 16.9, 9.3, 2, 1],
  ['Bush_1_D', 'bush', 8.6, 18.8, 0, 1], ['Bush_4_C', 'bush', -14, 17.3, 3, 1], ['Bush_1_B', 'bush', -22.3, 12.2, 1, 1],
  ['Bush_2_C', 'bush', -19.5, -3.6, 2, 0.9], ['Bush_3_A', 'bush', 4.9, -23.5, 1, 1.1], ['Bush_1_D', 'bush', -2, -26.2, 0, 1],
  ['Bush_4_C', 'bush', 6, -29.5, 1, 1], ['Bush_1_B', 'bush', 27, 17.4, 2, 1], ['Bush_2_C', 'bush', -36.5, -10.3, 0, 1],
  ['Bush_3_A', 'bush', -39.5, -1, 0, 1.1], ['Bush_1_D', 'bush', 12.3, -6.3, 0, 0.9], ['Bush_4_C', 'bush', -8, 9.9, 1, 0.9],
].map(([model, kind, x, z, turn, scale]) => [model, kind, VILLAGE.x + x, VILLAGE.z + z, turn, scale]);
