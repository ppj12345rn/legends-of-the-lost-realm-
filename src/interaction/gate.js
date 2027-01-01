import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from '../world/terrain.js';
import { GATE, LABELS, LEVER, NOTES } from './objects-plan.js';

const LEVER_LEAN = 0.62;
const LEVER_TIME = 0.55;
/** The gate waits for the lever. */
const DELAY = 0.45;
const OPEN_TIME = 2.5;
/** Raised this far, the grid lies exactly behind the one that can be seen in the wall above. */
const RISE = 4.11;
/** The way is free once the grid is above Aeren's head. */
const FREE_AT = 2.6;
const SHOWN = 66;

/** The iron gate of the ruins and the lever beside the road that raises it. Once open, it stays open. */
export class Gate {
  group = new THREE.Group();
  pulled = false;
  /** How far the gate is raised, in units. */
  raised = 0;
  #sites;
  #collision;
  #grid = null;
  #handle = null;
  #time = 0;
  #blocked = true;

  constructor({ sites, collision, interactions, onMessage }) {
    this.group.name = 'Gate';
    this.#sites = sites;
    this.#collision = collision;
    const { x, z, height } = GATE;
    collision.add('gate', [{ kind: 'tree', geometry: new THREE.BoxGeometry(0.3, 4, 4).translate(x, height + 2, z) }]);
    interactions.add({
      id: 'lever', x: LEVER.x, z: LEVER.z, y: heightAt(LEVER.x, LEVER.z),
      size: 0.45,
      front: -Math.PI / 2,
      height: 1.1,
      label: LABELS.pull,
      icon: 'lever',
      gesture: true,
      enabled: () => !this.pulled,
      act: () => {
        this.pulled = true;
        onMessage({ text: NOTES.gate });
      },
    });
  }

  get isOpen() {
    return !this.#blocked;
  }

  update(elapsed, position) {
    const distance = Math.hypot(position.x - GATE.x, position.z - GATE.z);
    const near = distance < SHOWN;
    if (near && !this.#grid && this.#sites.state === 'ready') this.#build();
    if (this.pulled && this.#time < DELAY + OPEN_TIME) {
      this.#time += elapsed;
      const share = THREE.MathUtils.clamp((this.#time - DELAY) / OPEN_TIME, 0, 1);
      this.raised = RISE * share * share * (3 - 2 * share);
      if (this.#blocked && this.raised > FREE_AT) {
        this.#blocked = false;
        this.#collision.remove('gate');
      }
    }
    if (!this.#grid) return;
    // Fully raised, it is hidden by the grid of the wall, so there is nothing left to draw.
    this.#grid.visible = near && this.raised < RISE;
    this.#grid.position.y = GATE.height + this.raised;
    this.#handle.visible = near && distance < 40;
    this.#handle.rotation.x = LEVER_LEAN * (THREE.MathUtils.smoothstep(this.#time, 0.1, LEVER_TIME) * 2 - 1);
  }

  #build() {
    const bar = () => this.#sites.part('gate_bar').translate(-0.25, -0.61, 0);
    const parts = [];
    // The same spacing as in the wall above.
    for (let i = 0; i < 6; i++) parts.push(bar().scale(1, 1.56, 1).translate(-1.25 + i * 0.5, 0.04, 0));
    for (let k = 0; k < 7; k++) parts.push(this.#sites.part('gate_rail').translate(0, k * 0.5 - 0.61, 0));
    this.#grid = new THREE.Mesh(mergeGeometries(parts), this.#sites.material);
    this.#grid.position.set(GATE.x, GATE.height, GATE.z);
    this.#grid.rotation.y = Math.PI / 2;
    this.#grid.castShadow = true;
    const knob = this.#sites.part('coin').rotateZ(Math.PI / 2).scale(1.1, 1.1, 1.1).translate(0, 1.5, 0);
    this.#handle = new THREE.Mesh(mergeGeometries([bar().scale(1.1, 0.58, 1.1), knob]), this.#sites.material);
    this.#handle.position.set(LEVER.x, heightAt(LEVER.x, LEVER.z) + 0.72, LEVER.z);
    this.group.add(this.#grid, this.#handle);
  }
}
