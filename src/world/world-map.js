// The plan of Emerald Forest: where roads, the river and the landmarks are.
// North is towards negative z. One unit is roughly half of Aeren's height.
import { CatmullRomCurve3, Vector3 } from 'three';
import { noise } from './random.js';
import { LANES, SQUARE, VILLAGE } from './village-plan.js';

export const WORLD_HALF = 150;
/** The rim of the world starts here; everything inside can be explored. */
const RIM = 130;
const RIM_CORNER = 40;
const ROW = WORLD_HALF * 2 + 1;

/** Phase 1 clearing. The ground and plants inside this radius never change. */
export const CLEARING_RADIUS = 25.4;

/** The Phase 1 path. */
const CLEARING_PATH = [[-25, 9], [-16, 11], [-8, 5], [0, 1], [8, -3], [13, -11], [22, -15]];

const ROADS = {
  village: [[-25, 9], [-36, 22], [-50, 44], [-66, 60], [-70, 65]],
  cave: [[-25, 9], [-40, 0], [-56, -22], [-70, -46], [-84, -66], [-86.8, -75]],
  ruins: [[22, -15], [33, -9], [41, -1], [50, 2], [59, 5], [74, 14], [95, 25]],
  viewpoint: [[22, -15], [27, -34], [14, -58], [-8, -84]],
  waterfall: [[-8, -84], [14, -94], [34, -91], [47, -87]],
  grove: [[-69, 71], [-48, 75], [-18, 77], [18, 84], [48, 100], [80, 98]],
  garden: [[96, 12], [97.5, 8], [99, 4.5]],
  loop: [[80, 98], [100, 84], [106, 58], [95, 25]],
};

const RIVER = [[60, -100], [67, -76], [62, -50], [51, -25], [50, 3], [44, 28], [20, 49], [-8, 61], [-19, 78], [-24, 104], [-28, 150]];
const RIVER_TOP = 2.4;
const RIVER_DROP = 2.6;
/** A small waterfall on the way down, as a share of the river's length. */
const STEP = { at: 0.2, drop: 1.7 };
/** The river is shallow here, so the player can wade and walk under the wooden bridge. */
const FORD = { x: -18, z: 77, radius: 17 };
const DEEP = 1.7;
const SHALLOW = 0.7;
export const POOL = { x: 60, z: -94, radius: 7 };

/** Quiet water in the hidden garden, shallow enough to wade through. */
export const POND = { x: 99.5, z: -36.5, radius: 4, level: 2.05 };

/** Level ground for landmarks. `clear` keeps plants away. */
export const PLACES = {
  village: { ...VILLAGE, radius: 34, height: 1.6, clear: 35 },
  mill: { x: VILLAGE.x - 34, z: VILLAGE.z - 4, radius: 10, height: 1.6, clear: 14 },
  ruins: { x: 95, z: 25, radius: 17, height: 4.2, clear: 19 },
  grove: { x: 80, z: 98, radius: 11, height: 1.2, clear: 9 },
  cave: { x: -86, z: -66, radius: 7, height: 2.5, clear: 7 },
  garden: { x: 104, z: -35, radius: 13, height: 2.2, clear: 11 },
  pool: { x: 60, z: -92, radius: 10, height: 3.3, clear: 14 },
};
export const VIEWPOINT = { x: -8, z: -84, radius: 24, height: 9 };
/** The rocky hill around the cave, steep on all sides. */
export const CAVE_HILL = { x: -87, z: -91, radiusX: 24, radiusZ: 18.5, height: 13.5 };
/** A ring of rock that hides a garden. */
export const GARDEN_RING = { x: 104, z: -35, inner: 11.5, outer: 20.5, height: 11.5 };
/** The cliff steps forward here, where the waterfall will be. */
const WATERFALL = { x: 60, width: 20, depth: 27 };

export const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
export const smoothstep = (low, high, value) => {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => a + (b - a) * t;

const curve = (points, steps) =>
  new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z))).getSpacedPoints(steps).map(({ x, z }) => ({ x, z }));

function nearestOnSegment(a, b, x, z) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return { distance: Math.hypot(x - a.x - dx * t, z - a.z - dz * t), t };
}

const clearingPath = curve(CLEARING_PATH, 60);

/** Distance to the middle of the Phase 1 path. */
export function clearingPathDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < clearingPath.length; i++) {
    best = Math.min(best, nearestOnSegment(clearingPath[i - 1], clearingPath[i], x, z).distance);
  }
  return best;
}

/** Distances drawn once onto the one-unit grid, which makes later lookups fast. */
class DistanceMap {
  #distance = new Float32Array(ROW * ROW).fill(99);
  #along = new Float32Array(ROW * ROW);

  draw(points, reach) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const low = (p, q) => Math.max(Math.ceil(Math.min(p, q) - reach) + WORLD_HALF, 0);
      const high = (p, q) => Math.min(Math.floor(Math.max(p, q) + reach) + WORLD_HALF, ROW - 1);
      for (let iz = low(a.z, b.z); iz <= high(a.z, b.z); iz++) {
        for (let ix = low(a.x, b.x); ix <= high(a.x, b.x); ix++) {
          const { distance, t } = nearestOnSegment(a, b, ix - WORLD_HALF, iz - WORLD_HALF);
          const cell = iz * ROW + ix;
          if (distance >= this.#distance[cell]) continue;
          this.#distance[cell] = distance;
          this.#along[cell] = (i - 1 + t) / (points.length - 1);
        }
      }
    }
    return this;
  }

  distance(x, z) {
    return bilinear(this.#distance, x, z);
  }

  /** How far along the line the nearest point is, 0 to 1. */
  along(x, z) {
    const ix = Math.round(clamp(x, -WORLD_HALF, WORLD_HALF)) + WORLD_HALF;
    const iz = Math.round(clamp(z, -WORLD_HALF, WORLD_HALF)) + WORLD_HALF;
    return this.#along[iz * ROW + ix];
  }
}

function bilinear(grid, x, z) {
  const gx = clamp(x + WORLD_HALF, 0, ROW - 1.0001);
  const gz = clamp(z + WORLD_HALF, 0, ROW - 1.0001);
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const cell = iz * ROW + ix;
  const u = gx - ix;
  return mix(mix(grid[cell], grid[cell + 1], u), mix(grid[cell + ROW], grid[cell + ROW + 1], u), gz - iz);
}

export const roadPoints = Object.fromEntries(Object.entries(ROADS).map(([name, points]) => [name, curve(points, 40)]));
const roads = new DistanceMap();
for (const points of Object.values(roadPoints)) roads.draw(points, 12);
for (const lane of LANES) roads.draw(curve(lane, 12), 12);

/** Distance to the middle of the village square. */
export const squareDistance = (x, z) => Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
export const riverPoints = curve(RIVER, 240);
const river = new DistanceMap().draw(riverPoints, 30);

/** Distance to the nearest new road, lane or the village square. At most 12 is exact. */
export const roadDistance = (x, z) => Math.min(roads.distance(x, z), Math.max(squareDistance(x, z) - SQUARE + 1, 0));
/** Distance to the middle of the river. The pool under the waterfall counts as river. */
export const riverDistance = (x, z) =>
  Math.min(river.distance(x, z), Math.max(Math.hypot(x - POOL.x, z - POOL.z) - POOL.radius, 0));
/** Height of the water surface, `along` the river from 0 to 1. */
export const levelAlong = (along) =>
  RIVER_TOP - RIVER_DROP * along - STEP.drop * smoothstep(STEP.at - 0.004, STEP.at + 0.004, along);
export const riverLevel = (x, z) => levelAlong(river.along(x, z));
/** Depth in the middle of the river. */
export const riverDepth = (x, z) =>
  mix(SHALLOW, DEEP, smoothstep(FORD.radius - 6, FORD.radius + 6, Math.hypot(x - FORD.x, z - FORD.z)));

/** Distance past the rim, as a square with round corners. Negative inside. */
export function rimDistance(x, z) {
  const qx = Math.abs(x) - (RIM - RIM_CORNER);
  const qz = Math.abs(z) - (RIM - RIM_CORNER);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - RIM_CORNER;
}

/** The rim as it looks: uneven, and stepping forward at the waterfall. */
export function naturalRim(x, z) {
  const bulge = z < 0 ? WATERFALL.depth * Math.exp(-(((x - WATERFALL.x) / WATERFALL.width) ** 2)) : 0;
  const calm = smoothstep(-60, -20, rimDistance(x, z));
  // Straight and steep behind the waterfall, uneven elsewhere.
  const rough = z < 0 ? smoothstep(5, 14, Math.abs(x - WATERFALL.x)) : 1;
  return rimDistance(x, z) + bulge * calm + (noise(x * 0.08 + 90, z * 0.08) - 0.5) * 7 * rough;
}

/** Which natural border is nearest. */
export function rimSide(x, z) {
  if (z > Math.abs(x)) return 'south';
  return Math.abs(x) > -z ? (x > 0 ? 'east' : 'west') : 'north';
}

/** Hidden last stop behind the natural borders. */
const HARD_LIMIT = 10;
export function keepInside(position) {
  const over = rimDistance(position.x, position.z) - HARD_LIMIT;
  if (over <= 0) return;
  const qx = Math.max(Math.abs(position.x) - (RIM - RIM_CORNER), 0);
  const qz = Math.max(Math.abs(position.z) - (RIM - RIM_CORNER), 0);
  const length = Math.hypot(qx, qz);
  position.x -= Math.sign(position.x) * (qx / length) * over;
  position.z -= Math.sign(position.z) * (qz / length) * over;
}

const GORGE_DEPTH = -7;
/** Deeper than this, Aeren would have to swim. */
const WADING_DEPTH = 1.05;
/** The gorge and deep water. The player is taken back to safe ground. */
export function isLost({ x, y, z }) {
  if (z > 90 && y < GORGE_DEPTH) return true;
  return riverDistance(x, z) < 8 && naturalRim(x, z) < 2 && y < riverLevel(x, z) - WADING_DEPTH;
}
/** Safe ground to come back to is never right at the edge. */
export const isSafeSpot = (x, z) => naturalRim(x, z) < -3 && riverDistance(x, z) > 9;
