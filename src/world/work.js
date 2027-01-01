import * as THREE from 'three';

// The world is built in small steps, so that no frame has to wait for a big one. Whatever takes long is a generator that
// pauses often. Each frame gives it a little time, and it goes on in the next one.

/** The time that one frame may spend on building, shared by everything that builds. */
export class Work {
  /** Time of the longest step, number of steps, and number of steps over 8 ms. */
  stats = { slowest: 0, steps: 0, over8: 0, total: 0 };
  #end = 0;
  #busy = false;

  /** Call at the start of a frame. */
  begin(milliseconds) {
    this.#end = performance.now() + milliseconds;
    this.#busy = false;
  }

  get hasTime() {
    return !this.#busy && performance.now() < this.#end;
  }

  /** Goes on with a job while there is time. Returns true once it is finished. */
  run(job) {
    let now = performance.now();
    while (now < this.#end) {
      const { done } = job.next();
      const after = performance.now();
      const { stats } = this;
      stats.slowest = Math.max(stats.slowest, after - now);
      stats.steps++;
      stats.total += after - now;
      if (after - now > 8) stats.over8++;
      if (done) {
        // What is new goes to the graphics memory with the next picture. One piece per frame is enough.
        this.#busy = true;
        return true;
      }
      now = after;
    }
    return false;
  }
}

/** Does all of a job at once. */
export function finish(job) {
  let step;
  do step = job.next(); while (!step.done);
  return step.value;
}

/** Does the same as mergeGeometries() of Three.js, one part per step. A part with `first` starts at that vertex of its arrays. */
export function* join(parts) {
  const geometry = new THREE.BufferGeometry();
  const names = Object.keys(parts[0].attributes);
  const vertices = parts.reduce((sum, part) => sum + part.getAttribute('position').count, 0);
  for (const name of names) {
    const { array, itemSize, normalized } = parts[0].getAttribute(name);
    geometry.setAttribute(name, new THREE.BufferAttribute(new array.constructor(vertices * itemSize), itemSize, normalized));
  }
  const corners = parts.reduce((sum, part) => sum + part.getIndex().count, 0);
  const index = new (vertices > 65535 ? Uint32Array : Uint16Array)(corners);
  let [vertex, corner] = [0, 0];
  for (const part of parts) {
    for (const name of names) {
      const from = part.getAttribute(name);
      const to = geometry.getAttribute(name);
      if (!from.isInterleavedBufferAttribute) to.array.set(from.array, vertex * to.itemSize);
      else for (let i = 0; i < from.count; i++) for (let k = 0; k < to.itemSize; k++) to.setComponent(vertex + i, k, from.getComponent(i, k));
    }
    const { array } = part.getIndex();
    const shift = vertex - (part.userData.first ?? 0);
    for (let i = 0; i < array.length; i++) index[corner + i] = array[i] + shift;
    vertex += part.getAttribute('position').count;
    corner += array.length;
    yield;
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  yield;
  geometry.boundingSphere = yield* sphereAround(geometry.getAttribute('position'));
  return geometry;
}

const VERTICES_PER_STEP = 3000;

/** The same as computeBoundingSphere() of Three.js, which otherwise runs in the first picture with the geometry. */
function* sphereAround(position) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    if (i % VERTICES_PER_STEP === VERTICES_PER_STEP - 1) yield;
    box.expandByPoint(point.fromBufferAttribute(position, i));
  }
  const sphere = new THREE.Sphere(box.getCenter(new THREE.Vector3()));
  let farthest = 0;
  for (let i = 0; i < position.count; i++) {
    if (i % VERTICES_PER_STEP === VERTICES_PER_STEP - 1) yield;
    farthest = Math.max(farthest, sphere.center.distanceToSquared(point.fromBufferAttribute(position, i)));
  }
  sphere.radius = Math.sqrt(farthest);
  return sphere;
}
