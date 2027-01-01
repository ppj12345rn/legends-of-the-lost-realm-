import * as THREE from 'three';
import { CHUNK_SIZE, heightAt } from './terrain.js';
import { withShadow } from './props.js';
import { join } from './work.js';
import { BUILDINGS, DECORATIONS, STEPS } from './village-plan.js';

const UP = new THREE.Vector3(0, 1, 0);
const MILL = 'building_windmill_blue';
const MILL_TOP = 'building_windmill_top_blue';
const SAILS = 'building_windmill_top_fan_blue';
const SAIL_SPEED = 0.45;

/** Willowbrook. Hands the world stream the part of the village that stands in each chunk. */
export class Village {
  group = new THREE.Group();
  material;
  #full;
  #light;
  #chunks = new Map();
  #sails;

  /** `material` is shared with the bridges, which come from the same pack. */
  constructor(full, light, material) {
    this.#full = full;
    this.#light = light;
    this.material = material;
    this.group.name = 'Village';
    for (const item of [...BUILDINGS, ...DECORATIONS]) {
      const key = `${Math.floor(item.x / CHUNK_SIZE)},${Math.floor(item.z / CHUNK_SIZE)}`;
      if (!this.#chunks.has(key)) this.#chunks.set(key, []);
      this.#chunks.get(key).push(item);
    }
    this.#sails = this.#createSails();
    this.group.add(this.#sails);
  }

  /** Like far(), this works in small steps, see work.js. */
  *near(cx, cz) {
    const solids = [];
    const [parts, light] = [[], []];
    for (const item of this.#itemsIn(cx, cz)) {
      const geometry = yield* this.#place(this.#full, item);
      // Nobody should hop into the well, so it is solid all the way up.
      if (item.model === 'building_well_blue') solids.push({ kind: 'tree', geometry });
      else if (item.size) solids.push(...(STEPS[item.model] ? yield* this.#withRamp(item) : [{ kind: 'building', geometry }]));
      // Simple shapes are solid as a whole.
      else if (item.solid) solids.push({ kind: 'rock', geometry });
      parts.push(geometry);
      yield;
      light.push(yield* this.#place(this.#light, item));
      yield;
    }
    return { geometry: yield* withShadow(parts, light), solids };
  }

  *far(cx, cz) {
    const parts = [];
    for (const item of this.#itemsIn(cx, cz)) {
      if (!isSeenFromAfar(item)) continue;
      parts.push(yield* this.#place(this.#light, item));
      yield;
    }
    return parts.length ? yield* join(parts) : null;
  }

  update(elapsed, { x, z }, view) {
    const { position } = this.#sails;
    this.#sails.visible = Math.hypot(position.x - x, position.z - z) < view;
    this.#sails.rotation.z = (this.#sails.rotation.z + elapsed * SAIL_SPEED) % (Math.PI * 2);
  }

  #itemsIn(cx, cz) {
    return this.#chunks.get(`${cx},${cz}`) ?? [];
  }

  /** A model where it stands. The windmill is by far the largest one, in two parts, so each part is a step of its own. */
  *#place(models, item) {
    let geometry = models.geometry(item.model);
    if (item.model === MILL) {
      yield;
      const top = models.geometry(MILL_TOP);
      yield;
      geometry = yield* join([geometry, top]);
      // It is about to move, so this would be worked out again.
      geometry.boundingSphere = null;
      yield;
    }
    // These two are made for the edge and the base of a hexagon tile.
    if (item.model === 'fence_wood_straight') geometry.translate(1, 0.05, 0);
    if (item.model === 'building_grain') geometry.translate(0, -0.14, 0);
    return geometry.applyMatrix4(matrixOf(item));
  }

  /** For collision, a smooth slope takes the place of the steps, which are higher than Aeren's stride. */
  *#withRamp(item) {
    const [left, right, front, back, height] = STEPS[item.model].map((value) => value / item.scale);
    const walls = this.#full.geometry(item.model);
    const position = walls.getAttribute('position');
    const index = walls.getIndex().array;
    const kept = [];
    const middle = new THREE.Vector3();
    const corner = new THREE.Vector3();
    yield;
    for (let i = 0; i < index.length; i += 3) {
      if (i % 900 === 897) yield;
      middle.set(0, 0, 0);
      for (let k = 0; k < 3; k++) middle.addScaledVector(corner.fromBufferAttribute(position, index[i + k]), 1 / 3);
      const isStep = middle.x > left - 0.03 && middle.x < right + 0.03 && middle.z > back - 0.0125 && middle.y < height;
      if (!isStep) kept.push(index[i], index[i + 1], index[i + 2]);
    }
    walls.setIndex(kept);
    const ramp = new THREE.BufferGeometry();
    ramp.setAttribute('position', new THREE.Float32BufferAttribute([left, 0, front, right, 0, front, left, height, back, right, height, back], 3));
    ramp.setIndex([0, 1, 2, 2, 1, 3]);
    const matrix = matrixOf(item);
    return [{ kind: 'building', geometry: walls.applyMatrix4(matrix) }, { kind: 'structure', geometry: ramp.applyMatrix4(matrix) }];
  }

  #createSails() {
    const mill = BUILDINGS.find(({ model }) => model === MILL);
    const pivot = this.#full.origin(SAILS);
    const geometry = this.#full.geometry(SAILS).translate(-pivot.x, -pivot.y, -pivot.z).scale(mill.scale, mill.scale, mill.scale);
    const sails = new THREE.Mesh(geometry, this.material);
    sails.position.copy(pivot.applyMatrix4(matrixOf(mill)));
    sails.rotation.order = 'YXZ';
    sails.rotation.y = mill.turn;
    sails.castShadow = true;
    return sails;
  }
}

const LARGE_DECORATIONS = ['building_grain', 'fence_wood_straight', 'resource_lumber'];
const isSeenFromAfar = ({ size, model }) => Boolean(size) || LARGE_DECORATIONS.includes(model);

function matrixOf({ x, z, turn, scale, stretch = 1 }) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, heightAt(x, z) - 0.02, z),
    new THREE.Quaternion().setFromAxisAngle(UP, turn),
    new THREE.Vector3(scale, scale, scale * stretch),
  );
}
