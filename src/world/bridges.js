import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { riverDistance, riverLevel, roadPoints } from './world-map.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Where a road meets the river, and the direction of the road there. */
function crossing(road) {
  const points = roadPoints[road];
  let best = 1;
  for (let i = 1; i < points.length - 1; i++) {
    if (riverDistance(points[i].x, points[i].z) < riverDistance(points[best].x, points[best].z)) best = i;
  }
  const { x, z } = points[best];
  const [a, b] = [points[best - 1], points[best + 1]];
  return { x, z, turn: Math.atan2(-(b.z - a.z), b.x - a.x), level: riverLevel(x, z) };
}

export const CROSSINGS = { stone: crossing('ruins'), wood: crossing('grove') };

/** The KayKit stone bridge is made for hexagon maps, so its model runs diagonally. */
const STONE = { scale: 9.6, diagonal: Math.PI / 3 };

const STONE_LIFT = 0.72;

const WOOD = { half: 8, ramp: 5.5, width: 3.4, rise: 2.05, bank: 0.85 };

/** Both bridges, as meshes and as exact shapes for collision. */
export function createBridges(models) {
  const stone = place(stoneBridge(models), CROSSINGS.stone, STONE_LIFT);
  const wood = place(woodenBridge(models), CROSSINGS.wood, 0);
  const meshes = [
    new THREE.Mesh(stone, models.material('building_bridge_A')),
    new THREE.Mesh(wood, models.material('floor_wood_large')),
  ];
  for (const mesh of meshes) mesh.castShadow = mesh.receiveShadow = true;
  const guard = place(stoneGuard(models), CROSSINGS.stone, STONE_LIFT);
  return { meshes, solids: [stone, guard, wood].map((geometry) => ({ kind: 'structure', geometry })) };
}

function place(geometry, { x, z, turn, level }, lift) {
  return geometry.applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(x, level + lift, z), new THREE.Quaternion().setFromAxisAngle(UP, turn), new THREE.Vector3(1, 1, 1)),
  );
}

function stoneBridge(models) {
  return models.geometry('building_bridge_A').rotateY(STONE.diagonal).scale(STONE.scale, STONE.scale, STONE.scale);
}

/**
 * The stone edge is low and slanted, so Aeren could walk up it and off the bridge.
 * This unseen edge on top of it is a little too tall to step onto, but can still be jumped over.
 */
function stoneGuard(models) {
  const bridge = new THREE.Mesh(stoneBridge(models), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const parts = [];
  for (const z of [-1.5, 1.5]) {
    for (let x = -7.5; x <= 7.5; x += 0.5) {
      ray.set(new THREE.Vector3(x, 20, z), down);
      const [hit] = ray.intersectObject(bridge);
      if (hit) parts.push(new THREE.BoxGeometry(0.52, 0.6, 0.3).translate(x, hit.point.y + 0.2, z));
    }
  }
  return mergeGeometries(parts);
}

/** A raised plank bridge with a ramp at each end. It runs along x, with the water surface at height 0. */
function woodenBridge(models) {
  const parts = [];
  const { half, ramp, width, rise, bank } = WOOD;
  const plank = (name, x, y, length, tilt) => {
    const geometry = models.geometry(name).scale(length / 4, 1, width / 4);
    parts.push(geometry.rotateZ(tilt).translate(x, y, 0));
  };
  for (let i = 0; i < 4; i++) plank(i % 2 ? 'floor_wood_large' : 'floor_wood_large_dark', -half + 2 + i * 4, rise, 4, 0);
  const slope = Math.atan2(rise - bank, ramp);
  for (const side of [-1, 1]) plank('floor_wood_large', side * (half + ramp / 2), (rise + bank) / 2, Math.hypot(ramp, rise - bank) + 0.1, -side * slope);

  const [u, v] = models.geometry('floor_wood_large_dark').getAttribute('uv').array;
  const beam = (length, height, depth, x, y, z, tilt = 0) => {
    const geometry = new THREE.BoxGeometry(length, height, depth);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
    parts.push(geometry.rotateZ(tilt).translate(x, y, z));
  };
  for (const side of [-1, 1]) {
    const z = (side * width) / 2;
    beam(half * 2, 0.22, 0.2, 0, rise - 0.12, z * 0.92);
    beam(half * 2 + 0.3, 0.14, 0.2, 0, rise + 0.95, z);
    for (let x = -half; x <= half; x += 4) beam(0.26, 1.15, 0.26, x, rise + 0.5, z);
    // Legs are stacked from short pieces, so that they also stop someone walking under the bridge.
    for (const x of [-4, 0, 4]) for (let y = -2; y < rise; y += 0.8) beam(0.34, 0.8, 0.34, x, y + 0.2, z * 0.9);
    for (const end of [-1, 1]) {
      const x = end * (half + ramp / 2);
      beam(Math.hypot(ramp, rise - bank), 0.14, 0.2, x, (rise + bank) / 2 + 0.95, z, -end * slope);
      beam(0.26, 1.15, 0.26, end * (half + ramp - 0.2), bank + 0.5, z);
    }
  }
  return mergeGeometries(parts.map(withoutExtras));
}

/** Joined parts must all have the same data. */
function withoutExtras(geometry) {
  for (const name of Object.keys(geometry.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
  }
  return geometry;
}
