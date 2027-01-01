// Caves and cellars. Each one is a hollow cut into the ground, with the old surface left as its roof.
// The ground, the roof and the walls are therefore one shape for the picture, the player and the camera.
import { noise } from './random.js';
import { clamp, mix, smoothstep } from './world-map.js';

/** Width of the slope from the floor up to the surface. */
export const WALL = 1.5;

/**
 * `paths` are corridors [[x, floor, z], ...], `rooms` are round or square halls.
 * `height` is the room between floor and ceiling. `mouths` say where the roof ends: only ground between `north`
 * and `south` within `east` and `west` is roofed, the rest of the hollow is an open cutting.
 */
export const HOLLOWS = [
  {
    name: 'cave',
    rough: 1.1,
    paths: [
      { half: 2.9, height: 5.4, points: [[-87, 2.5, -67], [-87, 2.5, -76], [-88.5, 1.5, -83], [-91, 0.8, -88]] },
      { half: 2.7, height: 5.1, points: [[-92, 0.8, -93], [-84, 0.8, -96.5], [-77, 1.3, -95.5], [-74.5, 1.3, -90]] },
    ],
    rooms: [
      { x: -93, z: -93, radius: 7.6, floor: 0.8, height: 7.2 },
      { x: -74.5, z: -88.5, radius: 3.9, floor: 1.3, height: 5.6 },
    ],
    mouths: [{ west: -130, east: -60, north: -130, south: -76, opens: ['south'] }],
  },
  {
    name: 'cellar',
    rough: 0,
    paths: [{ half: 2.6, height: 4.9, points: [[103, 4.2, 33], [103, 4.2, 32], [103, -1.8, 20], [103, -1.8, 15]] }],
    rooms: [{ x: 97, z: 14, halfX: 8.7, halfZ: 4.7, floor: -1.8, height: 5 }],
    mouths: [{ west: 80, east: 110, north: 0, south: 21, opens: ['south'] }],
  },
  {
    name: 'falls',
    rough: 0.8,
    paths: [
      { half: 2.6, height: 5.2, points: [[50.4, 3.3, -105], [50.4, 3.3, -112], [51.2, 3.2, -117.5], [57, 3.1, -118]] },
      { half: 2.7, height: 5.2, points: [[61, 3.1, -114], [60.6, 3.1, -104.9]] },
    ],
    rooms: [{ x: 61, z: -116.5, radius: 4.8, floor: 3.1, height: 6 }],
    mouths: [
      { west: 40, east: 55, north: -130, south: -112, opens: ['south'] },
      { west: 55, east: 75, north: -130, south: -106, opens: ['south'] },
    ],
  },
  {
    name: 'garden',
    rough: 0.7,
    paths: [{ half: 2.6, height: 5.1, points: [[104, 6.2, -6.5], [104, 4.9, -12.5], [104, 3.9, -18], [104.5, 2.3, -23], [104, 2.2, -25]] }],
    rooms: [],
    mouths: [{ west: 90, east: 118, north: -22, south: -18, opens: ['north', 'south'] }],
  },
];

for (const hollow of HOLLOWS) {
  const spots = [
    ...hollow.paths.flatMap(({ points, half }) => points.map(([x, , z]) => [x, z, half])),
    ...hollow.rooms.map(({ x, z, radius, halfX, halfZ }) => [x, z, radius ?? Math.max(halfX, halfZ)]),
  ];
  const reach = WALL + hollow.rough + 1;
  hollow.bounds = {
    west: Math.floor(Math.min(...spots.map(([x, , r]) => x - r)) - reach),
    east: Math.ceil(Math.max(...spots.map(([x, , r]) => x + r)) + reach),
    north: Math.floor(Math.min(...spots.map(([, z, r]) => z - r)) - reach),
    south: Math.ceil(Math.max(...spots.map(([, z, r]) => z + r)) + reach),
  };
}

export const within = ({ west, east, north, south }, x, z, margin = 0) =>
  x >= west - margin && x <= east + margin && z >= north - margin && z <= south + margin;

/** Distance from the edge of the floor (negative inside), with the floor and ceiling heights there. */
export function hollowAt(hollow, x, z) {
  let nearest = Infinity;
  let total = 0;
  let floor = 0;
  let height = 0;
  const join = (distance, y, room) => {
    nearest = Math.min(nearest, distance);
    // Where shapes meet, their heights flow into each other.
    const weight = clamp(1 - distance / 3, 0.001, 2) ** 3;
    total += weight;
    floor += y * weight;
    height += room * weight;
  };
  for (const { points, half, height: room } of hollow.paths) {
    let best = { distance: Infinity, y: 0 };
    for (let i = 1; i < points.length; i++) {
      const [[ax, ay, az], [bx, by, bz]] = [points[i - 1], points[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (distance < best.distance) best = { distance, y: mix(ay, by, t) };
    }
    join(best.distance - half, best.y, room);
  }
  for (const { x: cx, z: cz, radius, halfX, halfZ, floor: y, height: room } of hollow.rooms) {
    if (radius) {
      join(Math.hypot(x - cx, z - cz) - radius, y, room);
      continue;
    }
    const [qx, qz] = [Math.abs(x - cx) - halfX, Math.abs(z - cz) - halfZ];
    join(Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0), y, room);
  }
  const distance = nearest + (noise(x * 0.45 + 12, z * 0.45 + 40) - 0.5) * hollow.rough;
  floor /= total;
  height /= total;
  // Rough ceilings are lower at the sides, like an arch.
  const arch = hollow.rough ? 0.7 * smoothstep(-2.4, 0.4, distance) - (noise(x * 0.6, z * 0.6 + 77) - 0.5) * 0.5 : 0;
  return { distance, floor, ceiling: floor + height - arch };
}

/** The roofed part this one-unit cell belongs to, or undefined in the open. */
export const roofOver = (hollow, x, z) =>
  hollow.mouths.find(({ west, east, north, south }) => x >= west && x + 1 <= east && z >= north && z + 1 <= south);

/** How far inside the mouth a spot is. Negative outside. */
export function depthInside(hollow, x, z) {
  let depth = -Infinity;
  for (const { west, east, north, south, opens } of hollow.mouths) {
    if (x < west || x > east) continue;
    for (const side of opens) {
      const from = side === 'south' ? south - z : z - north;
      depth = depth === -Infinity ? from : opens.length > 1 ? Math.min(depth, from) : Math.max(depth, from);
    }
  }
  return depth;
}
