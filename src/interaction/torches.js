import * as THREE from 'three';
import { heightAt } from '../world/terrain.js';
import { ALTAR, LABELS, TORCHES } from './objects-plan.js';

const SHOWN = 46;
const LIGHT_SIZE = 5.6;

/**
 * Torches that can be lit and put out. Their light is a soft warm picture on the ground and the same glowing points
 * that all other torches have, never a real light, so lighting them changes nothing for the rest of the scene.
 */
export class Torches {
  group = new THREE.Group();
  #sites;
  #torches;
  #pools;

  constructor({ sites, interactions }) {
    this.group.name = 'Torches';
    this.#sites = sites;
    this.#torches = TORCHES.map(({ id, x, z }, index) => {
      const torch = { x, z, index, lit: false, power: 0 };
      interactions.add({
        id, x, z, y: heightAt(x, z),
        size: 0.4,
        front: Math.atan2(x - ALTAR.x, z - ALTAR.z),
        height: 1,
        label: () => (torch.lit ? LABELS.douse : LABELS.light),
        icon: () => (torch.lit ? 'douse' : 'fire'),
        gesture: true,
        act: () => {
          torch.lit = !torch.lit;
        },
      });
      return torch;
    });
    this.#pools = createPools(this.#torches);
    this.group.add(this.#pools);
  }

  get lit() {
    return this.#torches.filter((torch) => torch.lit).length;
  }

  update(elapsed, position) {
    let any = false;
    for (const torch of this.#torches) {
      const goal = torch.lit ? 1 : 0;
      if (torch.power !== goal) {
        torch.power = THREE.MathUtils.damp(torch.power, goal, torch.lit ? 5 : 9, elapsed);
        if (Math.abs(torch.power - goal) < 0.01) torch.power = goal;
        this.#sites.setFlame(torch.index, torch.power);
        this.#pools.material.uniforms.power.value[torch.index] = torch.power;
      }
      any ||= torch.power > 0;
    }
    this.#pools.visible = any && Math.hypot(position.x - ALTAR.x, position.z - ALTAR.z) < SHOWN;
    this.#pools.material.uniforms.time.value = (this.#pools.material.uniforms.time.value + elapsed) % 100;
  }
}

/** The light on the ground around all torches, in one draw call. */
function createPools(torches) {
  const [position, uv, torch, index] = [[], [], [], []];
  for (const { x, z, index: number } of torches) {
    const first = position.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      position.push(x + (u * LIGHT_SIZE) / 2, heightAt(x, z) + 0.13, z + (v * LIGHT_SIZE) / 2);
      uv.push(u, v);
      torch.push(number);
    }
    index.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('torch', new THREE.Float32BufferAttribute(torch, 1));
  geometry.setIndex(index);
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, power: { value: torches.map(() => 0) } },
    vertexShader: `
      attribute float torch;
      uniform float time;
      uniform float power[${torches.length}];
      varying vec2 vUv;
      varying float vPower;
      void main() {
        vUv = uv;
        vPower = power[int(torch + 0.5)] * (0.92 + 0.05 * sin(time * 11.0 + torch * 1.7) + 0.03 * sin(time * 23.0 + torch * 4.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying float vPower;
      void main() {
        float soft = max(1.0 - length(vUv), 0.0);
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.16) * soft * soft * 0.42 * vPower, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}
