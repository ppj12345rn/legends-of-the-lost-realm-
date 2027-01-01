import * as THREE from 'three';
import { drawGroupsInView, markGroups, showGroups } from './batch.js';
import { createLandMaterial, joinLand, plantsOf } from './land.js';
import { castLightShadow } from './props.js';
import { CHUNK_SIZE, groundSteps } from './terrain.js';
import { Work, finish } from './work.js';
import { WORLD_HALF } from './world-map.js';

const FIRST = Math.floor(-WORLD_HALF / CHUNK_SIZE);
const LAST = Math.ceil(WORLD_HALF / CHUNK_SIZE) - 1;
/** Full models and collision exist within this distance. */
const NEAR = 25;
/** This close, chunks are finished at once, whatever it costs, so nobody walks into nothing. */
const ESSENTIAL = 12;
/** Closer than this, building gets more time. */
const SOON = 19;
/** Ground this far inside the view is no longer hidden by the haze. */
const HAZE = 7;
/** Chunks are kept a little longer than needed, so walking back and forth does not rebuild them. */
const SLACK = 10;
const CHECK_EVERY = 1;
/** Chunks in the direction Aeren runs are built before those behind. */
const LOOK_AHEAD = 6;
/** Milliseconds of building per frame when nobody else shares the time. */
const BUDGET = 4;

/** Builds the world around the player in small steps and removes what is left behind. */
export class WorldStream {
  group = new THREE.Group();
  /** `late` counts chunks that had to be finished at once, because the player was already beside them. */
  stats = { built: 0, removed: 0, slowest: 0, late: 0 };
  #chunks = new Map();
  /** What is to be built, most urgent first. A job that was begun goes on where it stopped. */
  #queue = [];
  /** What is no longer needed, as functions that remove it. */
  #leaving = [];
  #props;
  #village;
  #collision;
  #ground = new THREE.MeshLambertMaterial({ vertexColors: true });
  /** Ground, plants and buildings of a far chunk in one. */
  #land;
  #view = 70;
  #grass = true;
  #checked = { x: Infinity, z: Infinity };
  #work = new Work();

  constructor(props, village, collision) {
    this.group.name = 'World';
    this.#props = props;
    this.#village = village;
    this.#land = createLandMaterial(props.material.map, village.material.map);
    this.#collision = collision;
  }

  get size() {
    return this.#chunks.size;
  }

  /** Every material that a chunk can have. */
  get materials() {
    return [this.#ground, this.#land, this.#props.material, this.#village.material];
  }

  /** True when full models and collision exist everywhere within `reach`. */
  isReady({ x, z }, reach) {
    for (const [dx, dz] of [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const [cx, cz] = [x + dx, z + dz].map((value) => Math.floor(value / CHUNK_SIZE));
      if (Math.min(cx, cz) >= FIRST && Math.max(cx, cz) <= LAST && !this.#chunks.get(`${cx},${cz}`)?.near) return false;
    }
    return true;
  }

  /** True when there is ground to see at this spot. */
  hasGround(x, z) {
    return this.#chunks.has(`${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`);
  }

  setView(distance, grass) {
    this.#view = distance;
    this.#grass = grass;
    this.#checked.x = Infinity;
    for (const { plants } of this.#chunks.values()) if (plants) showGroups(plants.geometry, grass ? 2 : 1);
  }

  /** Call once per frame. Builds for as long as `work` has time, and longer only if the player is right beside a gap. */
  update({ x, z }, work = null) {
    if (!work) {
      work = this.#work;
      work.begin(BUDGET);
    }
    this.secure({ x, z });
    this.#leaving.shift()?.();
    if (this.#queue.length && work.hasTime && work.run(this.#queue[0].steps)) this.#queue.shift();
    this.stats.slowest = Math.max(this.stats.slowest, work.stats.slowest);
  }

  /** Makes sure that nothing is missing right beside a spot. The rest is left to update(). */
  secure({ x, z }) {
    if (Math.hypot(x - this.#checked.x, z - this.#checked.z) > CHECK_EVERY) this.#check(x, z);
    for (let i = 0; i < this.#queue.length; i++) {
      const { near, distance, steps } = this.#queue[i];
      if (!near || distance >= ESSENTIAL) continue;
      this.stats.late++;
      this.#queue.splice(i--, 1);
      finish(steps);
    }
  }

  /** True while something is missing that Aeren could soon bump into, or see through the haze. */
  get isUrgent() {
    return this.#queue.some(({ kind, distance }) => (kind === 'near' && distance < SOON) || (kind === 'far' && distance < this.#view - HAZE));
  }

  /** Builds everything around a spot at once, for the start and after a long move. */
  settle({ x, z }) {
    this.#check(x, z);
    while (this.#leaving.length) this.#leaving.shift()();
    while (this.#queue.length) finish(this.#queue.shift().steps);
  }

  #check(x, z) {
    const { x: lastX, z: lastZ } = this.#checked;
    const moved = Math.hypot(x - lastX, z - lastZ);
    // A point a little ahead on Aeren's way. After a jump there is no way.
    const ahead = moved > 0.1 && moved < 5 ? LOOK_AHEAD / moved : 0;
    const [aheadX, aheadZ] = ahead ? [x + (x - lastX) * ahead, z + (z - lastZ) * ahead] : [x, z];
    this.#checked = { x, z };
    const begun = new Map(this.#queue.map((job) => [job.name, job.steps]));
    this.#queue = [];
    this.#leaving = [];
    const plan = (kind, cx, cz, distance, make) => {
      const name = `${kind} ${cx},${cz}`;
      const near = kind === 'near';
      const urgency = Math.min(distance, distanceTo({ cx, cz }, aheadX, aheadZ)) + (near ? 0 : 1000);
      this.#queue.push({ name, kind, near, distance, urgency, steps: begun.get(name) ?? make() });
    };
    for (const chunk of this.#chunks.values()) {
      const distance = distanceTo(chunk, x, z);
      if (distance > this.#view + SLACK) this.#leaving.push(() => this.#remove(chunk));
      else if (chunk.near && distance > NEAR + SLACK) {
        if (isJoined(chunk.land)) this.#leaving.push(() => this.#removeNear(chunk));
        else plan('back', chunk.cx, chunk.cz, distance, () => this.#buildBack(chunk));
      }
    }
    const reach = Math.ceil(this.#view / CHUNK_SIZE);
    const [mx, mz] = [Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)];
    for (let cz = Math.max(mz - reach, FIRST); cz <= Math.min(mz + reach, LAST); cz++) {
      for (let cx = Math.max(mx - reach, FIRST); cx <= Math.min(mx + reach, LAST); cx++) {
        const distance = distanceTo({ cx, cz }, x, z);
        if (distance > this.#view) continue;
        const chunk = this.#chunks.get(`${cx},${cz}`);
        const near = distance <= NEAR;
        if (!chunk || (near && !chunk.near)) plan(near ? 'near' : 'far', cx, cz, distance, () => (near ? this.#buildNear(cx, cz) : this.#buildFar(cx, cz)));
      }
    }
    this.#queue.sort((a, b) => a.urgency - b.urgency);
  }

  // The builders pause often. Nothing can be seen or bumped into before a piece is complete.

  *#buildFar(cx, cz) {
    const land = yield* this.#joined(cx, cz, yield* groundSteps(cx, cz));
    const chunk = { key: `${cx},${cz}`, cx, cz, near: false };
    this.#chunks.set(chunk.key, chunk);
    chunk.land = this.#add(land, this.#land);
    drawGroupsInView(chunk.land);
    this.stats.built++;
  }

  *#buildNear(cx, cz) {
    const key = `${cx},${cz}`;
    let chunk = this.#chunks.get(key);
    // Chunks that start near skip the light version until the player walks away.
    const ground = chunk ? null : yield* groundSteps(cx, cz);
    const { plants, solids } = yield* this.#props.near(cx, cz, chunk && isJoined(chunk.land) ? plantsOf(chunk.land.geometry) : null);
    const town = yield* this.#village.near(cx, cz);
    const allSolids = [...solids, ...town.solids];
    yield* this.#collision.prepare(allSolids);
    if (!chunk) {
      chunk = { key, cx, cz };
      this.#chunks.set(key, chunk);
      chunk.land = this.#add(ground, this.#ground);
      if (ground.userData.inside) {
        markGroups(ground, [[ground]]);
        drawGroupsInView(chunk.land);
      }
    }
    chunk.near = true;
    chunk.plants = this.#add(plants, this.#props.material);
    if (chunk.plants) {
      castLightShadow(chunk.plants);
      if (plants.userData.groups) drawGroupsInView(chunk.plants);
      showGroups(plants, this.#grass ? 2 : 1);
    }
    chunk.town = this.#add(town.geometry, this.#village.material);
    if (chunk.town) castLightShadow(chunk.town);
    this.#showFar(chunk, false);
    this.#collision.add(key, allSolids);
    this.stats.built++;
  }

  /** The light version of a chunk that never had one. Until it is ready, the full models stay. */
  *#buildBack(chunk) {
    const land = yield* this.#joined(chunk.cx, chunk.cz, chunk.land.geometry);
    this.#discard(chunk, 'land');
    chunk.land = this.#add(land, this.#land);
    drawGroupsInView(chunk.land);
    this.#removeNear(chunk);
  }

  *#joined(cx, cz, ground) {
    const plants = yield* this.#props.far(cx, cz);
    return yield* joinLand(ground, plants, yield* this.#village.far(cx, cz));
  }

  #add(geometry, material) {
    if (!geometry) return null;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  #removeNear(chunk) {
    this.#discard(chunk, 'plants', 'town');
    this.#collision.remove(chunk.key);
    chunk.near = false;
    this.#showFar(chunk, true);
  }

  /** Shows a chunk with its light models, or only its ground while the full ones stand there. */
  #showFar({ land }, shown) {
    if (!isJoined(land)) return;
    const { groups } = land.geometry.userData;
    land.material = shown ? this.#land : this.#ground;
    showGroups(land.geometry, shown ? groups.length : 1);
  }

  #remove(chunk) {
    this.#discard(chunk, 'land', 'plants', 'town');
    if (chunk.near) this.#collision.remove(chunk.key);
    this.#chunks.delete(chunk.key);
    this.#props.forget(chunk.cx, chunk.cz);
    this.stats.removed++;
  }

  /** Gives the graphics memory back. */
  #discard(chunk, ...parts) {
    for (const part of parts) {
      if (!chunk[part]) continue;
      this.group.remove(chunk[part]);
      chunk[part].geometry.dispose();
      chunk[part] = null;
    }
  }
}

/** True when the plants and buildings of a chunk are in the same mesh as its ground. */
const isJoined = ({ geometry }) => geometry.userData.groups?.length > 1;

/** Distance from a spot to the nearest point of a chunk. */
function distanceTo({ cx, cz }, x, z) {
  const beside = (value, low) => Math.max(low - value, value - low - CHUNK_SIZE, 0);
  return Math.hypot(beside(x, cx * CHUNK_SIZE), beside(z, cz * CHUNK_SIZE));
}
