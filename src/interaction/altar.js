import * as THREE from 'three';
import { createCrystals, createEnergy, createSparks } from './altar-light.js';
import { ALTAR, LABELS } from './objects-plan.js';

/** Seconds: until the hand touches the stone, until the crystal is fully awake, and for the wave that runs outwards. */
const DELAY = 0.35;
const WAKE_TIME = 2.6;
const WAVE_AT = 2.1;
const WAVE_TIME = 1.5;
/** Crystals can be seen from far away, the thin light only from closer by. */
const SHOWN = 60;
const LIGHT_SHOWN = 46;

/** The Aether altar in the courtyard of the ruins. Everything that glows is three draw calls and moves on the graphics chip. */
export class Altar {
  group = new THREE.Group();
  awake = false;
  /** How far it has woken, 0 to 1. */
  power = 0;
  #time = 0;
  #crystals = createCrystals();
  #light = [createEnergy(), createSparks()];
  #uniforms;

  constructor({ collision, interactions }) {
    const { x, y, z } = ALTAR;
    this.group.name = 'Altar';
    this.group.position.set(x, y, z);
    this.group.add(this.#crystals, ...this.#light);
    this.group.traverse((node) => {
      node.updateMatrix();
      node.matrixAutoUpdate = false;
      node.frustumCulled = node !== this.#light[1];
    });
    this.#uniforms = [this.#crystals, ...this.#light].map((mesh) => mesh.material.uniforms);
    collision.add('altar', [{ kind: 'tree', geometry: new THREE.CylinderGeometry(1.15, 1.15, 2, 12).translate(x, y + 1, z) }]);
    interactions.add({
      id: 'altar', x, y, z,
      size: 1.15,
      front: -Math.PI / 2,
      height: 1.3,
      label: LABELS.wake,
      icon: 'spark',
      gesture: true,
      enabled: () => !this.awake,
      act: () => {
        this.awake = true;
      },
    });
  }

  update(elapsed, position) {
    if (this.awake && this.#time < 60) this.#time += elapsed;
    const since = this.#time - DELAY;
    this.power = THREE.MathUtils.smoothstep(since, 0, WAKE_TIME);
    const wave = THREE.MathUtils.clamp((since - WAVE_AT) / WAVE_TIME, 0, 1);
    const distance = Math.hypot(position.x - ALTAR.x, position.z - ALTAR.z);
    this.#crystals.visible = distance < SHOWN;
    for (const mesh of this.#light) mesh.visible = this.power > 0 && distance < LIGHT_SHOWN;
    for (const { time, power, wave: ring } of this.#uniforms) {
      time.value = (time.value + elapsed) % 600;
      power.value = this.power;
      if (ring) ring.value = wave;
    }
  }
}
