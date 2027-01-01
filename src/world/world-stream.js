import * as THREE from 'three';
import { drawGroupsInView, markGroups, showGroups } from './batch.js';
import { createLandMaterial, joinLand } from './land.js';
import { castLightShadow } from './props.js';
import { CHUNK_SIZE, createGround } from './terrain.js';
import { WORLD_HALF } from './world-map.js';

const FIRST = Math.floor(-WORLD_HALF / CHUNK_SIZE);
const LAST = Math.ceil(WORLD_HALF / CHUNK_SIZE) - 1;
/** Full models and collision exist within this distance. */
const NEAR = 25;
/** This close, chunks are finished at once, whatever it costs, so nobody walks into nothing. */
const ESSENTIAL = 12;
/** Chunks are kept a little longer than needed, so walking back and forth does not rebuild them. */
const SLACK = 10;
const CHECK_EVERY = 1;

/** Builds the world around the player piece by piece and removes what is left behind. */
export class WorldStream {
  group = new THREE.Group();
  stats = { built: 0, removed: 0, slowest: 0 };
  #chunks = new Map();
  #queue = [];
  #props;
  #village;
  #collision;
  #ground = new THREE.MeshLambertMaterial({ vertexColors: true });
  /** Ground, plants and buildings of a far chunk in one. */
  #land;
  #view = 70;
  #grass = true;
  #checked = { x: Infinity, z: Infinity };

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

  /** True when full models and collision exist everywhere within `reach`. */
  isReady({ x, z }, reach) {
    for (const [dx, dz] of [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
      const [cx, cz] = [x + dx, z + dz].map((value) => Math.floor(value / CHUNK_SIZE));
      if (Math.min(cx, cz) >= FIRST && Math.max(cx, cz) <= LAST && !this.#chunks.get(`${cx},${cz}`)?.near) return false;
    }
    return true;
  }

  setView(distance, grass) {
    this.#view = distance;
    this.#grass = grass;
    this.#checked.x = Infinity;
    for (const { plants } of this.#chunks.values()) if (plants) showGroups(plants.geometry, grass ? 2 : 1);
  }

  /** Call once per frame. Builds at most one piece, unless the player is right beside it. */
  update({ x, z }) {
    if (Math.hypot(x - this.#checked.x, z - this.#checked.z) > CHECK_EVERY) this.#check(x, z);
    while (this.#queue.length) {
      const essential = this.#queue[0].distance < ESSENTIAL;
      this.#build(this.#queue.shift());
      if (!essential) break;
    }
  }

  /** Builds everything around a spot at once, for the start and after a long move. */
  settle({ x, z }) {
    this.#check(x, z);
    while (this.#queue.length) this.#build(this.#queue.shift());
  }

  #check(x, z) {
    this.#checked = { x, z };
    for (const chunk of this.#chunks.values()) {
      const distance = distanceTo(chunk, x, z);
      if (distance > this.#view + SLACK) this.#remove(chunk);
      else if (chunk.near && distance > NEAR + SLACK) this.#removeNear(chunk);
    }
    this.#queue = [];
    const reach = Math.ceil(this.#view / CHUNK_SIZE);
    const [mx, mz] = [Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)];
    for (let cz = Math.max(mz - reach, FIRST); cz <= Math.min(mz + reach, LAST); cz++) {
      for (let cx = Math.max(mx - reach, FIRST); cx <= Math.min(mx + reach, LAST); cx++) {
        const distance = distanceTo({ cx, cz }, x, z);
        if (distance > this.#view) continue;
        const chunk = this.#chunks.get(`${cx},${cz}`);
        const near = distance <= NEAR;
        if (!chunk || (near && !chunk.near)) this.#queue.push({ cx, cz, near, distance });
      }
    }
    this.#queue.sort((a, b) => a.distance - b.distance);
  }

  #build({ cx, cz, near }) {
    const started = performance.now();
    const key = `${cx},${cz}`;
    let chunk = this.#chunks.get(key);
    if (!chunk) {
      chunk = { key, cx, cz, near: false };
      this.#chunks.set(key, chunk);
      // Chunks that start near skip the light version until the player walks away.
      if (near) this.#addGround(chunk);
      else this.#addFar(chunk);
    }
    if (near) {
      const { plants, solids } = this.#props.near(cx, cz);
      chunk.near = true;
      chunk.plants = this.#add(plants, this.#props.material);
      if (chunk.plants) {
        castLightShadow(chunk.plants);
        if (plants.userData.groups) drawGroupsInView(chunk.plants);
        showGroups(plants, this.#grass ? 2 : 1);
      }
      const town = this.#village.near(cx, cz);
      chunk.town = this.#add(town.geometry, this.#village.material);
      if (chunk.town) castLightShadow(chunk.town);
      this.#showFar(chunk, false);
      this.#collision.add(key, [...solids, ...town.solids]);
    }
    this.stats.built++;
    this.stats.slowest = Math.max(this.stats.slowest, performance.now() - started);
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
    if (!isJoined(chunk.land)) this.#addFar(chunk);
    this.#showFar(chunk, true);
  }

  #addGround(chunk) {
    const ground = createGround(chunk.cx, chunk.cz);
    chunk.land = this.#add(ground, this.#ground);
    if (!ground.userData.inside) return;
    markGroups(ground, [[ground]]);
    drawGroupsInView(chunk.land);
  }

  #addFar(chunk) {
    const { cx, cz } = chunk;
    const ground = chunk.land?.geometry ?? createGround(cx, cz);
    const joined = joinLand(ground, this.#props.far(cx, cz), this.#village.far(cx, cz));
    this.#discard(chunk, 'land');
    chunk.land = this.#add(joined, this.#land);
    drawGroupsInView(chunk.land);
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
