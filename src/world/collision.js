import { ceilingOver, heightAt } from './terrain.js';
import { finish } from './work.js';

/** How high the player can step without jumping. */
const STEP_UP = 0.35;
/** Room Aeren needs between the feet and something above. */
const BODY_HEIGHT = 2.2;
const EDGE = 1e-3;
const CELL = 6;
/** Space the camera keeps below the roof of a cave. */
const CEILING_GAP = 0.3;

/**
 * Collision for trees and rocks. Each one keeps an outline seen from above, used
 * to push the player out, and its real triangles, used for standing and camera checks.
 */
export class Collision {
  #cells = new Map();

  #groups = new Map();

  /** Number of chunks that have collision now. */
  get size() {
    return this.#groups.size;
  }

  /** Adds the trees and rocks of one chunk. */
  add(group, solids) {
    const added = [];
    this.#groups.set(group, added);
    for (const solid of solids) this.#keep(solid.prepared ?? finish(readSolid(solid)), added);
  }

  /** Does the slow part of add() beforehand, in small steps, see work.js. */
  *prepare(solids) {
    for (const solid of solids) {
      solid.prepared = yield* readSolid(solid);
      yield;
    }
  }

  #keep(solid, added) {
    this.#register(solid);
    added.push(solid);
  }

  remove(group) {
    for (const solid of this.#groups.get(group) ?? []) {
      for (const key of solid.cells) {
        const left = this.#cells.get(key).filter((other) => other !== solid);
        if (left.length) this.#cells.set(key, left);
        else this.#cells.delete(key);
      }
    }
    this.#groups.delete(group);
  }

  #register(solid) {
    const { bounds } = solid;
    solid.cells = [];
    for (let cx = Math.floor(bounds.minX / CELL); cx <= Math.floor(bounds.maxX / CELL); cx++) {
      for (let cz = Math.floor(bounds.minZ / CELL); cz <= Math.floor(bounds.maxZ / CELL); cz++) {
        const key = `${cx},${cz}`;
        if (!this.#cells.has(key)) this.#cells.set(key, []);
        this.#cells.get(key).push(solid);
        solid.cells.push(key);
      }
    }
  }

  #near(minX, minZ, maxX, maxZ) {
    const found = new Set();
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        for (const solid of this.#cells.get(`${cx},${cz}`) ?? []) found.add(solid);
      }
    }
    return found;
  }

  /** Highest surface at this spot that the feet can reach. */
  groundAt(x, z, feet) {
    let ground = heightAt(x, z, feet);
    for (const solid of this.#near(x, z, x, z)) {
      if (solid.kind === 'tree') continue;
      const top = topAt(solid, x, z, feet + STEP_UP);
      if (top > ground && top <= feet + STEP_UP) ground = top;
    }
    return ground;
  }

  /** Lowest part of a building or bridge above someone this wide, such as a roof edge. */
  ceilingAt(x, z, feet, radius) {
    let ceiling = ceilingOver(x, z, feet);
    for (const solid of this.#near(x - radius, z - radius, x + radius, z + radius)) {
      if (!isExact(solid)) continue;
      const check = (height) => {
        if (height > feet + STEP_UP) ceiling = Math.min(ceiling, height);
      };
      eachHeight(solid, x, z, check);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        eachHeight(solid, x + Math.cos(angle) * radius, z + Math.sin(angle) * radius, check);
      }
    }
    return ceiling;
  }

  /**
   * Moves `position` out of trees and rocks, by at most `limit` in total.
   * With `previous`, also stops at the taller part of a rock the player stands on.
   */
  resolve(position, radius, limit = Infinity, previous = null) {
    let left = limit;
    for (let pass = 0; pass < 4 && left > 0; pass++) {
      let moved = false;
      for (const solid of this.#near(position.x - radius, position.z - radius, position.x + radius, position.z + radius)) {
        if (position.y > solid.bounds.maxY || position.y + BODY_HEIGHT < solid.bounds.minY) continue;
        if (solid.kind === 'structure') {
          if (previous) stopAt(position, previous, radius * 0.75, (x, z) => blocksBody(solid, x, z, position.y));
          continue;
        }
        const contact = solid.outline ? nearestEdge(solid.outline, position.x, position.z) : nearestWall(solid, position, radius);
        if (!contact) continue;
        const depth = contact.inside ? radius + contact.distance : radius - contact.distance;
        if (depth <= 1e-5) continue;
        const push = Math.min(depth, left);
        left -= push;
        if (solid.kind === 'rock' && this.#canStandOn(solid, position, contact)) {
          if (previous) stopAt(position, previous, radius * 0.75, (x, z) => topAt(solid, x, z) > position.y + STEP_UP);
          continue;
        }
        position.x += contact.nx * push;
        position.z += contact.nz * push;
        moved = true;
      }
      if (!moved) return;
    }
  }

  #canStandOn(solid, position, contact) {
    const x = contact.inside ? position.x : contact.x - contact.nx * 0.12;
    const z = contact.inside ? position.z : contact.z - contact.nz * 0.12;
    const top = topAt(solid, x, z);
    return top > -Infinity && top <= position.y + STEP_UP;
  }

  /** Fraction (0 to 1) of the segment that is free of trees, rocks and ground, or only of the ground and the rock of caves. */
  clearFraction(from, to, rockOnly = false) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    let nearest = 1;
    const box = [Math.min(from.x, to.x), Math.min(from.z, to.z), Math.max(from.x, to.x), Math.max(from.z, to.z)];
    for (const { bounds, triangles } of rockOnly ? [] : this.#near(...box)) {
      if (Math.max(from.y, to.y) < bounds.minY || Math.min(from.y, to.y) > bounds.maxY) continue;
      if (box[0] > bounds.maxX || box[2] < bounds.minX || box[1] > bounds.maxZ || box[3] < bounds.minZ) continue;
      for (let i = 0; i < triangles.length; i += 9) {
        const hit = hitTriangle(from, dx, dy, dz, triangles, i);
        if (hit < nearest) nearest = hit;
      }
    }
    // Under a ceiling, steep views need checks as close together as flat ones.
    const steps = Math.ceil(Math.hypot(dx, ceilingOver(from.x, from.z, from.y) < Infinity ? dy : 0, dz) / 0.3);
    for (let i = 1; i <= steps && i / steps < nearest; i++) {
      const t = i / steps;
      const y = from.y + dy * t;
      if (y < heightAt(from.x + dx * t, from.z + dz * t, y + CEILING_GAP) + 0.2) nearest = Math.max(0, (i - 1) / steps);
    }
    return nearest;
  }
}

/** What collision needs to know about a solid. */
function* readSolid({ kind, geometry }) {
  const triangles = readTriangles(geometry);
  yield;
  const bounds = boundsOf(triangles);
  // Structures such as bridges are used exactly as they are built, above and below.
  if (kind === 'structure') return { kind, triangles, bounds };
  // Buildings have walls, so the body is kept out of every surface beside it.
  if (kind === 'building') return { kind, triangles, buckets: yield* sortIntoBuckets(triangles), bounds };
  const limit = bounds.minY + (kind === 'tree' ? 1.2 : 2.4);
  const points = [];
  for (let i = 0; i < triangles.length; i += 3) {
    if (triangles[i + 1] <= limit) points.push([triangles[i], triangles[i + 2]]);
  }
  return { kind, triangles, outline: convexOutline(points), bounds };
}

/** Structures and buildings can be walked on and under exactly as they look. */
const isExact = ({ kind }) => kind === 'structure' || kind === 'building';

const bucketKey = (ix, iz) => ix * 4096 + iz;

/** Lists the triangles over each square unit, so that a detailed building is as quick to check as a rock. */
function* sortIntoBuckets(triangles) {
  const buckets = new Map();
  for (let i = 0; i < triangles.length; i += 9) {
    if (i % 1350 === 1341) yield;
    const xs = [triangles[i], triangles[i + 3], triangles[i + 6]];
    const zs = [triangles[i + 2], triangles[i + 5], triangles[i + 8]];
    for (let ix = Math.floor(Math.min(...xs)); ix <= Math.floor(Math.max(...xs)); ix++) {
      for (let iz = Math.floor(Math.min(...zs)); iz <= Math.floor(Math.max(...zs)); iz++) {
        const key = bucketKey(ix, iz);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(i);
      }
    }
  }
  return buckets;
}

/** The nearest surface between the knees and the head of someone at `position`, or null. */
function nearestWall({ triangles, buckets }, { x, y, z }, radius) {
  let best = null;
  for (let ix = Math.floor(x - radius); ix <= Math.floor(x + radius); ix++) {
    for (let iz = Math.floor(z - radius); iz <= Math.floor(z + radius); iz++) {
      for (const i of buckets.get(bucketKey(ix, iz)) ?? []) {
        const low = Math.min(triangles[i + 1], triangles[i + 4], triangles[i + 7]);
        const high = Math.max(triangles[i + 1], triangles[i + 4], triangles[i + 7]);
        if (high <= y + STEP_UP || low >= y + BODY_HEIGHT) continue;
        const points = cut(cut([0, 3, 6].map((k) => [triangles[i + k], triangles[i + k + 1], triangles[i + k + 2]]), y + STEP_UP, 1), y + BODY_HEIGHT, -1);
        for (let k = 0; k < points.length; k++) {
          const [ax, , az] = points[k];
          const [bx, , bz] = points[(k + 1) % points.length];
          const [ex, ez] = [bx - ax, bz - az];
          const length = ex * ex + ez * ez;
          const t = length > 1e-12 ? Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / length, 0), 1) : 0;
          const [px, pz] = [ax + ex * t, az + ez * t];
          const distance = Math.hypot(x - px, z - pz);
          if (distance < radius && distance > 1e-6 && distance < (best?.distance ?? Infinity)) {
            best = { inside: false, distance, x: px, z: pz, nx: (x - px) / distance, nz: (z - pz) / distance };
          }
        }
      }
    }
  }
  return best;
}

/** The part of a flat shape above (`side` 1) or below (-1) a height. */
function cut(points, height, side) {
  const kept = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const [da, db] = [(a[1] - height) * side, (b[1] - height) * side];
    if (da >= 0) kept.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      kept.push([a[0] + (b[0] - a[0]) * t, height, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return kept;
}

/** True when a structure has a part between the knees and the head. */
function blocksBody(solid, x, z, feet) {
  let blocked = false;
  eachHeight(solid, x, z, (height) => {
    if (height > feet + STEP_UP && height < feet + BODY_HEIGHT) blocked = true;
  });
  return blocked;
}

/** Slides along, or stops at, something in the way. */
function stopAt(position, previous, reach, isBlocked) {
  const blocked = (x, z) => {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      if (isBlocked(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach)) return true;
    }
    return false;
  };
  const { x, z } = position;
  if (!blocked(x, z) || blocked(previous.x, previous.z)) return;
  if (!blocked(x, previous.z)) position.z = previous.z;
  else if (!blocked(previous.x, z)) position.x = previous.x;
  else {
    position.x = previous.x;
    position.z = previous.z;
  }
}

function readTriangles(geometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const triangles = new Float32Array(index.count * 3);
  for (let i = 0; i < index.count; i++) {
    const vertex = index.getX(i);
    triangles[i * 3] = position.getX(vertex);
    triangles[i * 3 + 1] = position.getY(vertex);
    triangles[i * 3 + 2] = position.getZ(vertex);
  }
  return triangles;
}

function boundsOf(triangles) {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let i = 0; i < triangles.length; i++) {
    const axis = i % 3;
    if (triangles[i] < low[axis]) low[axis] = triangles[i];
    if (triangles[i] > high[axis]) high[axis] = triangles[i];
  }
  return { minX: low[0], maxX: high[0], minY: low[1], maxY: high[1], minZ: low[2], maxZ: high[2] };
}

/** Smallest convex shape around the points, counter-clockwise. */
function convexOutline(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const chain = [];
    for (const point of list) {
      while (chain.length > 1 && turn(chain.at(-2), chain.at(-1), point) <= 1e-9) chain.pop();
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(points), ...half([...points].reverse())];
}

/** Closest point on an outline, with the direction that leads out of it. */
function nearestEdge(outline, x, z) {
  let inside = true;
  let best = { distance: Infinity };
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    const ex = bx - ax;
    const ez = bz - az;
    const length = Math.hypot(ex, ez);
    if (ex * (z - az) - ez * (x - ax) < 0) inside = false;
    const t = Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / (length * length), 0), 1);
    const px = ax + ex * t;
    const pz = az + ez * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { distance, x: px, z: pz, edgeX: ez / length, edgeZ: -ex / length };
  }
  const { distance } = best;
  const useEdge = inside || distance < 1e-6;
  return {
    inside,
    distance,
    x: best.x,
    z: best.z,
    nx: useEdge ? best.edgeX : (x - best.x) / distance,
    nz: useEdge ? best.edgeZ : (z - best.z) / distance,
  };
}

/** Height of the top surface above a spot, ignoring parts above `limit`, or -Infinity beside the object. */
function topAt(solid, x, z, limit = Infinity) {
  let top = -Infinity;
  eachHeight(solid, x, z, (height) => {
    if (height > top && (!isExact(solid) || height <= limit)) top = height;
  });
  return top;
}

/** Calls `visit` with the height of every surface above or below a spot. */
function eachHeight({ triangles, bounds, buckets }, x, z, visit) {
  if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return;
  const nearby = buckets?.get(bucketKey(Math.floor(x), Math.floor(z)));
  if (buckets && !nearby) return;
  const count = nearby ? nearby.length : triangles.length / 9;
  for (let n = 0; n < count; n++) {
    const i = nearby ? nearby[n] : n * 9;
    const ax = triangles[i], az = triangles[i + 2];
    const bx = triangles[i + 3] - ax, bz = triangles[i + 5] - az;
    const cx = triangles[i + 6] - ax, cz = triangles[i + 8] - az;
    const area = bx * cz - bz * cx;
    if (Math.abs(area) < 1e-9) continue;
    const u = ((x - ax) * cz - (z - az) * cx) / area;
    const v = (bx * (z - az) - bz * (x - ax)) / area;
    // The margin closes hairline gaps where triangles meet.
    if (u < -EDGE || v < -EDGE || u + v > 1 + EDGE) continue;
    const ay = triangles[i + 1];
    visit(ay + (triangles[i + 4] - ay) * u + (triangles[i + 7] - ay) * v);
  }
}

/** Where a segment meets a triangle, as a fraction of its length. Infinity for a miss. */
function hitTriangle(from, dx, dy, dz, t, i) {
  const e1x = t[i + 3] - t[i], e1y = t[i + 4] - t[i + 1], e1z = t[i + 5] - t[i + 2];
  const e2x = t[i + 6] - t[i], e2y = t[i + 7] - t[i + 1], e2z = t[i + 8] - t[i + 2];
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-9) return Infinity;
  const sx = from.x - t[i], sy = from.y - t[i + 1], sz = from.z - t[i + 2];
  const u = (sx * px + sy * py + sz * pz) / det;
  if (u < 0 || u > 1) return Infinity;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) / det;
  if (v < 0 || u + v > 1) return Infinity;
  const hit = (e2x * qx + e2y * qy + e2z * qz) / det;
  return hit >= 0 && hit <= 1 ? hit : Infinity;
}
