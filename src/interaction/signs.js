import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from '../world/terrain.js';
import { LABELS, SIGNS } from './objects-plan.js';

/** Signs are small, so they are left out from further away than this. */
const SHOWN = 40;
/** The village is the busiest place, so its sign appears later. */
const SHOWN_IN_VILLAGE = 30;
/** The text closes when Aeren walks this far from the edge of the sign. */
const LEAVE = 2.8;

/** Signposts beside the roads, put together from the floor boards of the Dungeon Pack. */
export class Signs {
  group = new THREE.Group();
  #interactions;
  #onMessage;
  #reading = null;

  constructor({ kit, collision, interactions, onMessage }) {
    this.group.name = 'Signs';
    this.#interactions = interactions;
    this.#onMessage = onMessage;
    const geometry = createSign(kit);
    const solids = [];
    for (const { id, x, z, turn, title, text } of SIGNS) {
      const y = heightAt(x, z);
      const mesh = new THREE.Mesh(geometry, kit.material('floor_wood_large'));
      mesh.position.set(x, y, z);
      mesh.rotation.y = turn;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.userData.shown = id === 'sign-village' ? SHOWN_IN_VILLAGE : SHOWN;
      this.group.add(mesh);
      solids.push({ kind: 'tree', geometry: new THREE.BoxGeometry(1.9, 2.3, 0.24).translate(0, 1, 0).applyMatrix4(mesh.matrix) });
      interactions.add({
        id, x, y, z,
        size: 0.5,
        front: turn,
        label: () => (this.#reading === id ? LABELS.close : LABELS.read),
        icon: () => (this.#reading === id ? 'close' : 'read'),
        act: () => (this.#reading === id ? this.close() : this.#open(id, title, text)),
      });
    }
    collision.add('signs', solids);
  }

  get reading() {
    return this.#reading;
  }

  close() {
    if (!this.#reading) return;
    this.#reading = null;
    this.#onMessage(null);
  }

  update(position) {
    for (const mesh of this.group.children) mesh.visible = Math.hypot(mesh.position.x - position.x, mesh.position.z - position.z) < mesh.userData.shown;
    if (this.#reading && this.#interactions.distanceTo(this.#interactions.get(this.#reading)) > LEAVE) this.close();
  }

  #open(id, title, text) {
    this.#reading = id;
    this.#onMessage({ title, text, stays: true });
  }
}

/** Facing +z, with the foot at the origin. */
function createSign(kit) {
  const board = (model, x, y, z, width, height) =>
    kit.geometry(model).rotateX(Math.PI / 2).scale(width / 4, height / 4, 1).translate(x, y, z);
  const parts = [
    board('floor_wood_large_dark', 0, 0.75, -0.1, 0.2, 2.5),
    board('floor_wood_large', 0, 1.55, 0.04, 1.85, 0.95),
  ];
  // Dark strokes read as writing from afar.
  const ink = kit.geometry('floor_wood_large_dark').getAttribute('uv');
  for (const [x, y, width] of [[-0.1, 1.78, 1.2], [0.05, 1.56, 1.3], [-0.22, 1.34, 0.9]]) {
    const stroke = new THREE.BoxGeometry(width, 0.07, 0.02).translate(x, y, 0.15);
    const uv = stroke.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ink.getX(0), ink.getY(0));
    parts.push(stroke);
  }
  return mergeGeometries(parts);
}
