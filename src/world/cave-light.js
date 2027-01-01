// Light inside the hollows. It is worked out once and painted onto the rock, so torches cost nothing to draw.
import { Color, MathUtils, Vector3 } from 'three';
import { HOLLOWS, depthInside } from './hollows.js';

/** [x, z, height above the floor, strength], per hollow. */
const TORCHES = {
  cave: [[-90.1, -79, 1.25, 1], [-98.2, -88.4, 1.25, 1.25], [-94.5, -99, 1.25, 1.25], [-82.5, -98.3, 1.25, 1], [-76.8, -86.4, 1.25, 1.1]],
  cellar: [[92.2, 10.8, 2.5, 1], [99.5, 10.8, 2.5, 1], [95, 17.3, 2.5, 1]],
  falls: [[49.6, -117.6, 1.25, 1], [63.9, -118.6, 1.25, 1.2]],
  garden: [[106.2, -19.2, 1.25, 0.7]],
};
export const torchesOf = (hollow) => TORCHES[hollow.name];

/** Every torch with the height of its flame, once the floor is known. */
export const allTorches = (floorAt) => HOLLOWS.flatMap((hollow) =>
  torchesOf(hollow).map(([x, z, height, strength]) => ({ hollow, x, y: floorAt(x, z) + height, z, strength })));

const SUN = new Vector3(9, 16, 7).normalize();
/** Surfaces that face away from the sun get no sunlight, so only the painted light is left. */
export const insideNormal = SUN.clone().negate();
/** What the sky still adds to such a surface. Dividing by it gives the painted light its exact strength. */
const [GROUND, SKY, SUNLIGHT] = ['#7d8f52', '#e6f4ff', '#fff0cf'].map((color) => new Color(color));
/** The light of the sky and the sun on a surface, as in environment.js. */
export function daylightOn(normal, target) {
  const sun = (Math.max(normal.dot(SUN), 0) * 2.5) / Math.PI;
  target.copy(GROUND).lerp(SKY, normal.y * 0.5 + 0.5).multiplyScalar(1.9 / Math.PI);
  return target.setRGB(target.r + SUNLIGHT.r * sun, target.g + SUNLIGHT.g * sun, target.b + SUNLIGHT.b * sun);
}
const LEFT = daylightOn(insideNormal, new Color());

const DARK = new Color(0.1, 0.115, 0.17);
const FLAME = new Color(1.5, 0.78, 0.3);
const DAY = new Color(0.85, 0.95, 0.9);

/** Brightness at a spot in a hollow, without the surface color. `normal` may be left out. */
export function brightnessAt(hollow, x, y, z, normal, target) {
  // A little form in the shade, so that steps and corners stay readable.
  const form = normal ? 0.72 + 0.3 * normal.y + 0.14 * normal.x + 0.1 * normal.z : 1;
  target.copy(DARK).multiplyScalar(form);
  for (const [tx, tz, height, strength] of torchesOf(hollow)) {
    const [dx, dz] = [tx - x, tz - z];
    const dy = normal ? torchHeight(hollow, tx, tz, height) - y : 0;
    const distance = Math.hypot(dx, dy, dz) || 1;
    const facing = normal ? MathUtils.clamp((dx * normal.x + dy * normal.y + dz * normal.z) / distance, 0, 1) : 0.7;
    const share = (strength * (0.3 + 0.7 * facing)) / (1 + (distance / 3.3) ** 2);
    target.r += FLAME.r * share;
    target.g += FLAME.g * share;
    target.b += FLAME.b * share;
  }
  const day = (1 - MathUtils.smoothstep(depthInside(hollow, x, z), -0.5, 7)) * form;
  target.r += DAY.r * day * 0.7;
  target.g += DAY.g * day * 0.7;
  target.b += DAY.b * day * 0.7;
  return target;
}

/** The same, ready to use as a vertex color on a surface with `insideNormal`. */
export function lightAt(hollow, x, y, z, normal, target) {
  brightnessAt(hollow, x, y, z, normal, target);
  return target.setRGB(target.r / LEFT.r, target.g / LEFT.g, target.b / LEFT.b);
}

const floorsNear = new Map();
function torchHeight(hollow, x, z, height) {
  const key = `${x},${z}`;
  if (!floorsNear.has(key)) {
    // The floor of the nearest room or path is close enough for light.
    const [nearest] = [...hollow.rooms.map((room) => [room.floor, room.x, room.z]), ...hollow.paths.flatMap(({ points }) => points.map(([px, py, pz]) => [py, px, pz]))]
      .sort((a, b) => Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z));
    floorsNear.set(key, nearest[0] + height);
  }
  return floorsNear.get(key);
}
