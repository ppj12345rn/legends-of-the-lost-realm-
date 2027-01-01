import { heightAt } from './terrain.js';

/** How high the player can step without jumping. */
const STEP_UP = 0.35;
/** Room Aeren needs between the feet and something above. */
const BODY_HEIGHT = 2.2;
const EDGE = 1e-3;
const CELL = 6;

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
    for (const { kind, geometry } of solids) {
      const triangles = readTriangles(geometry);
      // Structures such as bridges are used exactly as they are built, above and below.
      if (kind === 'structure') {
        this.#keep({ kind, triangles, bounds: boundsOf(triangles) }, added);
        continue;
      }
      const base = Math.min(...everyNth(triangles, 1));
      const limit = base + (kind === 'tree' ? 1.2 : 2.4);
      const points = [];
      for (let i = 0; i < triangles.length; i += 3) {
        if (triangles[i + 1] <= limit) points.push([triangles[i], triangles[i + 2]]);
      }
      const solid = { kind, triangles, outline: convexOutline(points), bounds: boundsOf(triangles) };
      this.#keep(solid, added);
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
    let ground = heightAt(x, z);
    for (const solid of this.#near(x, z, x, z)) {
      if (solid.kind === 'tree') continue;
      const top = topAt(solid, x, z, feet + STEP_UP);
      if (top > ground && top <= feet + STEP_UP) ground = top;
    }
    return ground;
  }

  /** Lowest part of a structure above the head side of the player, such as the underside of a bridge. */
  ceilingAt(x, z, feet) {
    let ceiling = Infinity;
    for (const solid of this.#near(x, z, x, z)) {
      if (solid.kind !== 'structure') continue;
      eachHeight(solid, x, z, (height) => {
        if (height > feet + STEP_UP) ceiling = Math.min(ceiling, height);
      });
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
        if (position.y > solid.bounds.maxY) continue;
        if (solid.kind === 'structure') {
          if (previous) stopAt(position, previous, radius * 0.75, (x, z) => blocksBody(solid, x, z, position.y));
          continue;
        }
        const contact = nearestEdge(solid.outline, position.x, position.z);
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

  /** Fraction (0 to 1) of the segment that is free of trees, rocks and ground. */
  clearFraction(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    let nearest = 1;
    const box = [Math.min(from.x, to.x), Math.min(from.z, to.z), Math.max(from.x, to.x), Math.max(from.z, to.z)];
    for (const { bounds, triangles } of this.#near(...box)) {
      if (Math.max(from.y, to.y) < bounds.minY || Math.min(from.y, to.y) > bounds.maxY) continue;
      if (box[0] > bounds.maxX || box[2] < bounds.minX || box[1] > bounds.maxZ || box[3] < bounds.minZ) continue;
      for (let i = 0; i < triangles.length; i += 9) {
        const hit = hitTriangle(from, dx, dy, dz, triangles, i);
        if (hit < nearest) nearest = hit;
      }
    }
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.3);
    for (let i = 1; i <= steps && i / steps < nearest; i++) {
      const t = i / steps;
      if (from.y + dy * t < heightAt(from.x + dx * t, from.z + dz * t) + 0.2) nearest = Math.max(0, (i - 1) / steps);
    }
    return nearest;
  }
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

function everyNth(values, offset) {
  const picked = [];
  for (let i = offset; i < values.length; i += 3) picked.push(values[i]);
  return picked;
}

function boundsOf(triangles) {
  const [x, y, z] = [0, 1, 2].map((offset) => everyNth(triangles, offset));
  return {
    minX: Math.min(...x), maxX: Math.max(...x),
    minY: Math.min(...y), maxY: Math.max(...y),
    minZ: Math.min(...z), maxZ: Math.max(...z),
  };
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
    if (height > top && (solid.kind !== 'structure' || height <= limit)) top = height;
  });
  return top;
}

/** Calls `visit` with the height of every surface above or below a spot. */
function eachHeight({ triangles, bounds }, x, z, visit) {
  if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return;
  for (let i = 0; i < triangles.length; i += 9) {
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
