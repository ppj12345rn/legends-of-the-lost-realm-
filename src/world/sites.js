import * as THREE from 'three';
import { drawGroupsInView, markGroups } from './batch.js';
import { allTorches, brightnessAt, insideNormal, lightAt } from './cave-light.js';
import { HOLLOWS, depthInside } from './hollows.js';
import { castLightShadow, withShadow } from './props.js';
import { TORCHES } from '../interaction/objects-plan.js';
import { OPEN_TORCHES, SCREENS, SITES } from './sites-plan.js';
import { heightAt } from './terrain.js';
import { Work, finish, join } from './work.js';

const UP = new THREE.Vector3(0, 1, 0);
/** The models are fetched when the player comes this close, well before anything could be seen. */
const FETCH = 10;
/** Full models are shown within this distance from the edge of a place. */
const NEAR = 10;
const COLLISION = 30;
const SLACK = 8;
/** This close, a place is finished at once, whatever it costs, so nobody walks into nothing. */
const ESSENTIAL = 6;
const RETRY_AFTER = 5;
/** Milliseconds of building per frame when nobody else shares the time. */
const BUDGET = 3;
/** Fields of the dungeon texture, as column and row, for plants and rocks of the forest pack. */
const PAINT = { pink: [2, 2], yellow: [4, 2], white: [0, 1], rock: [7, 0] };
const BARK = [2, 0];

/** The caves and ruins. Their models are fetched, built and removed as the player comes and goes. */
export class Sites {
  group = new THREE.Group();
  /** 'none', 'loading' or 'ready'. */
  state = 'none';
  stats = { built: 0, removed: 0, slowest: 0, late: 0 };
  #sites;
  #load;
  #forest;
  #collision;
  #kits = null;
  #wait = 0;
  #material;
  #insideMaterial;
  #movingMaterial;
  #flames;
  #screens;
  #view = 70;
  #work = new Work();

  /**
   * `load` fetches the kits, `forest` gives out forest models, `leaves` is their material,
   * `map` is the texture of the dungeon pack.
   */
  constructor({ load, forest, leaves, map, collision }) {
    this.group.name = 'Sites';
    this.#load = load;
    this.#forest = forest;
    this.#collision = collision;
    this.#material = new THREE.MeshLambertMaterial({ map });
    this.#insideMaterial = new THREE.MeshLambertMaterial({ map, vertexColors: true });
    // What moves would turn its normals, so it carries all of its light itself.
    this.#movingMaterial = new THREE.MeshBasicMaterial({ map, vertexColors: true });
    this.#sites = SITES.map((site) => ({ ...site, hollow: HOLLOWS.find(({ name }) => name === site.hollow), meshes: {} }));
    this.#flames = createFlames();
    this.group.add(this.#flames);
    this.#screens = SCREENS.map(([model, x, z, turn, scale]) => {
      const bush = new THREE.Mesh(forest(`${model}_Color1`, false), leaves);
      bush.position.set(x, lowestAround(x, z, scale) - 0.1, z);
      bush.rotation.y = turn;
      bush.castShadow = bush.receiveShadow = true;
      bush.userData.scale = scale;
      this.group.add(bush);
      return bush;
    });
  }

  setView(distance) {
    this.#view = distance;
  }

  /** True when everything solid within `reach` of this spot exists. */
  isReady(position, reach = COLLISION) {
    return this.#sites.every((site) => edgeDistance(site, position) > reach || site.solid);
  }

  /** Every material that a cave or ruin can have. */
  get materials() {
    return [this.#material, this.#insideMaterial, this.#movingMaterial];
  }

  /** Call once per frame. Builds for as long as `work` has time. */
  update(elapsed, position, camera, work = null) {
    if (!work) {
      work = this.#work;
      work.begin(BUDGET);
    }
    this.#bend(elapsed, position, camera);
    this.#flames.material.uniforms.time.value = (this.#flames.material.uniforms.time.value + elapsed) % 100;
    this.#wait -= elapsed;
    // The nearest place comes first.
    this.#sites.sort((a, b) => edgeDistance(a, position) - edgeDistance(b, position));
    for (const site of this.#sites) {
      const distance = edgeDistance(site, position);
      if (!this.#kits) {
        if (distance < this.#view + FETCH) this.#fetch();
        continue;
      }
      this.#secure(site, distance);
      if (distance > this.#view + SLACK || work.hasTime) this.#change(site, distance, work);
      this.#show(site, distance);
    }
  }

  /** Makes sure that nothing is missing right beside a spot. The rest is left to update(). */
  secure(position) {
    if (this.#kits) for (const site of this.#sites) this.#secure(site, edgeDistance(site, position));
  }

  #secure(site, distance) {
    if (distance >= ESSENTIAL || site.solid) return;
    this.stats.late++;
    while (!site.solid) this.#change(site, distance, null);
  }

  /** Builds everything needed at a spot at once, after a long move. */
  settle(position) {
    if (!this.#kits) return;
    for (const site of this.#sites) {
      const distance = edgeDistance(site, position);
      while (this.#change(site, distance, null));
      this.#show(site, distance);
    }
  }

  /** Bushes give way to Aeren and to the camera, so that the view stays free. */
  #bend(elapsed, position, camera) {
    for (const bush of this.#screens) {
      const { x, z } = bush.position;
      const distance = Math.min(Math.hypot(position.x - x, position.z - z), Math.hypot(camera.x - x, camera.z - z));
      bush.visible = distance < this.#view;
      const goal = 0.22 + 0.78 * THREE.MathUtils.smoothstep(distance, 1.6, 4.4);
      const now = bush.userData.height ?? goal;
      bush.userData.height = THREE.MathUtils.damp(now, goal, 7, elapsed);
      const { scale, height } = bush.userData;
      bush.scale.set(scale * (1.15 - 0.15 * height), scale * height, scale * (1.15 - 0.15 * height));
    }
  }

  #fetch() {
    if (this.state === 'loading' || this.#wait > 0) return;
    this.state = 'loading';
    this.#load().then((kits) => {
      this.#kits = kits;
      this.state = 'ready';
    }, () => {
      // No signal, perhaps. The world stays playable and the next try comes soon.
      this.state = 'none';
      this.#wait = RETRY_AFTER;
    });
  }

  /** Goes on with the most urgent work for a place, or finishes it if there is no `work` to share time. Returns whether there was any. */
  #change(site, distance, work) {
    const { meshes } = site;
    if (distance > this.#view + SLACK) {
      if (!site.job && !meshes.far && !site.solid) return false;
      this.#remove(site);
      return true;
    }
    if (!site.job) {
      if (distance < COLLISION && !site.solid) site.job = this.#buildSolids(site);
      else if (distance < this.#view && !meshes.far) site.job = this.#buildFar(site);
      else if (distance < NEAR && !meshes.full) site.job = this.#buildFull(site);
      else return false;
    }
    if (work) {
      const done = work.run(site.job);
      this.stats.slowest = Math.max(this.stats.slowest, work.stats.slowest);
      if (!done) return true;
    } else finish(site.job);
    site.job = null;
    this.stats.built++;
    return true;
  }

  #remove(site) {
    for (const [name, mesh] of Object.entries(site.meshes)) {
      this.group.remove(mesh);
      mesh.geometry?.dispose();
      delete site.meshes[name];
    }
    this.#collision.remove(`site ${site.name}`);
    site.solid = false;
    site.job = null;
    this.stats.removed++;
  }

  // The builders pause often, so that the work spreads over several frames.

  *#buildFar({ above, below, hollow, meshes }) {
    const parts = [];
    // What stands in the open part of a hollow comes first. The rest is only drawn while it can be seen.
    const [open, deep] = [[], []];
    for (const item of above) yield parts.push(this.#place(item, this.#kits.light));
    for (const item of below) {
      const model = this.#place(item, this.#kits.full, true);
      yield;
      yield* this.#light(model, hollow, item[3].steps);
      yield;
      (yield* isUnderRoof(model, hollow)) ? deep.push(model) : open.push(model);
    }
    const far = parts.length ? yield* join(parts) : null;
    const inside = yield* join([...open, ...deep]);
    meshes.below = this.#mesh(inside, this.#insideMaterial);
    markGroups(meshes.below.geometry, [open, deep], [null, hollow]);
    drawGroupsInView(meshes.below);
    meshes.far = this.#mesh(far, this.#material);
  }

  *#buildFull({ above, meshes }) {
    const parts = [];
    for (const item of above) yield parts.push(this.#place(item, this.#kits.full));
    // The light models for the shadow are the ones that are seen from afar.
    meshes.full = this.#mesh(parts.length ? yield* withShadow(parts, [meshes.far.geometry]) : null, this.#material);
    if (parts.length) castLightShadow(meshes.full);
  }

  *#buildSolids(site) {
    const solids = [];
    for (const list of [site.above, site.below]) {
      for (const item of list) if (item[3].solid) yield solids.push(this.#solid(item, list === site.below));
    }
    yield* this.#collision.prepare(solids);
    this.#collision.add(`site ${site.name}`, solids);
    site.solid = true;
  }

  #show({ meshes }, distance) {
    const near = Boolean(meshes.full) && distance < NEAR + (meshes.full.visible ? SLACK : 0);
    if (meshes.full) meshes.full.visible = near;
    if (meshes.far) meshes.far.visible = !near;
  }

  #mesh(geometry, material) {
    const mesh = geometry ? new THREE.Mesh(geometry, material) : new THREE.Group();
    mesh.receiveShadow = material === this.#material;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  #place(item, kit, inside = false) {
    return this.#model(item[0], kit).applyMatrix4(matrixOf(item, inside));
  }

  #model(name, kit) {
    const [paint, model] = name.split(':');
    return model ? repaint(this.#forest(`${model}_Color1`, kit === this.#kits.light), PAINT[paint]) : kit.geometry(name);
  }

  /** A part of a model that moves by itself, such as a lid. It turns around its own hinge. Needs the kits. */
  movingPart(name, item, hollowName) {
    const hollow = HOLLOWS.find((other) => other.name === hollowName);
    const placed = matrixOf(item, true);
    const origin = this.#kits.full.origin(name);
    const geometry = this.#kits.full.geometry(name);
    const inWorld = geometry.clone().applyMatrix4(placed);
    const [position, normals] = [inWorld.getAttribute('position'), inWorld.getAttribute('normal')];
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      normal.fromBufferAttribute(normals, i);
      brightnessAt(hollow, position.getX(i), position.getY(i), position.getZ(i), normal, color).toArray(colors, i * 3);
    }
    geometry.translate(-origin.x, -origin.y, -origin.z).setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geometry, this.#movingMaterial);
    mesh.rotation.order = 'YXZ';
    mesh.position.copy(origin).applyMatrix4(placed);
    mesh.rotation.y = item[3].turn ?? 0;
    return mesh;
  }

  /** A copy of a model, for things that stand under the sky and move. Needs the kits. */
  part(name) {
    return this.#kits.full.geometry(name);
  }

  get material() {
    return this.#material;
  }

  /** Strength of the flame, 0 to 1, on one of the torches that can be lit. */
  setFlame(index, power) {
    const attribute = this.#flames.geometry.getAttribute('power');
    const first = attribute.count - (TORCHES.length - index) * 2;
    attribute.setX(first, power);
    attribute.setX(first + 1, power);
    attribute.needsUpdate = true;
  }

  /** Paints the light of the torches on a model, in small steps. */
  *#light(geometry, hollow, steps) {
    const position = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      if (i % 100 === 99) yield;
      normal.fromBufferAttribute(normals, i);
      lightAt(hollow, position.getX(i), position.getY(i), position.getZ(i), normal, color);
      // The back of every step is darker, or a staircase would look flat from above.
      if (steps) color.multiplyScalar(THREE.MathUtils.clamp(0.72 + 0.9 * (position.getY(i) - floorAt(position.getX(i), position.getZ(i))), 0.45, 1.1));
      color.toArray(colors, i * 3);
      normals.setXYZ(i, insideNormal.x, insideNormal.y, insideNormal.z);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  /** Light models are exact enough to bump into, and quick to check. */
  #solid(item, inside) {
    const { solid } = item[3];
    if (solid !== 'slab') return { kind: solid === 'rock' ? 'rock' : 'tree', geometry: this.#place(item, this.#kits.light, inside) };
    const geometry = this.#kits.full.geometry(item[0]);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    // Rocks on a tile are low enough to step over, so only the tile itself counts.
    const box = new THREE.BoxGeometry(max.x - min.x, 0.2, max.z - min.z);
    return { kind: 'structure', geometry: box.applyMatrix4(matrixOf(item, inside)) };
  }
}

const normal = new THREE.Vector3();
const color = new THREE.Color();

const edgeDistance = ({ center: [x, z], radius }, position) => Math.max(Math.hypot(position.x - x, position.z - z) - radius, 0);

/** True when a model is behind the mouth and nowhere reaches through the ground above. */
function* isUnderRoof(geometry, hollow) {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    if (i % 300 === 299) yield;
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (depthInside(hollow, x, z) < 0 || y > heightAt(x, z) - 0.3) return false;
  }
  return true;
}

/** The floor of a hollow. */
export const floorAt = (x, z) => heightAt(x, z, -99);

function lowestAround(x, z, reach) {
  return Math.min(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => heightAt(x + dx * reach * 0.5, z + dz * reach * 0.5)));
}

function matrixOf([, x, z, { y, turn = 0, scale = 1, lift = 0 }], inside) {
  const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y ?? (inside ? floorAt(x, z) : heightAt(x, z)) + lift - 0.02, z),
    new THREE.Quaternion().setFromAxisAngle(UP, turn),
    new THREE.Vector3(sx, sy, sz),
  );
}

/** Moves a forest model's colors to other fields of the dungeon texture. Both textures are palettes of 8 columns. */
function repaint(geometry, [column, row]) {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const field = Math.min(Math.floor(uv.getY(i) * 4), 2);
    const [toColumn, toRow] = field === 1 ? BARK : [column, row];
    uv.setXY(i, (toColumn + 0.4) / 8, (uv.getY(i) * 4 - field + toRow) / 4);
  }
  return geometry;
}

/** One soft glowing point per torch, all in one draw call. */
function createFlames() {
  const spots = [
    ...allTorches(floorAt).map(({ x, y, z, strength }) => [x, y, z, strength]),
    ...OPEN_TORCHES.map(([x, y, z]) => [x, y, z, 0.7]),
    // Out until Aeren lights them. They come last, see setFlame().
    ...TORCHES.map(({ x, z }) => [x, heightAt(x, z) + 1.32, z, 1, 0]),
  ];
  const position = [];
  const seed = [];
  const power = [];
  spots.forEach(([x, y, z, strength, burning = 1], i) => {
    for (const [size, lift] of [[1.5, 0], [0.3, 0]]) {
      position.push(x, y + lift, z);
      seed.push(size * (0.7 + strength * 0.3), i * 1.7);
      power.push(burning);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 2));
  geometry.setAttribute('power', new THREE.Float32BufferAttribute(power, 1));
  const flames = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, scale: { value: 400 } },
    vertexShader: `
      attribute vec2 seed;
      attribute float power;
      uniform float time;
      uniform float scale;
      varying float vGlow;
      varying float vSmall;
      void main() {
        float flicker = 0.9 + 0.07 * sin(time * 11.0 + seed.y) + 0.05 * sin(time * 23.0 + seed.y * 2.3);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // A little closer to the camera, so the torch itself does not cover its light.
        mvPosition.xyz *= 1.0 - 0.25 / max(-mvPosition.z, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = min(scale * seed.x * flicker * power / -mvPosition.z, 400.0);
        vSmall = step(seed.x, 0.6);
        vGlow = flicker * power * (1.0 - smoothstep(26.0, 46.0, -mvPosition.z));
      }`,
    fragmentShader: `
      varying float vGlow;
      varying float vSmall;
      void main() {
        float soft = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0);
        vec3 color = mix(vec3(1.0, 0.40, 0.10) * soft * soft * 0.3, vec3(1.0, 0.66, 0.25) * soft * soft, vSmall);
        gl_FragColor = vec4(color * vGlow, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  flames.frustumCulled = false;
  flames.onBeforeRender = (renderer, scene, camera) => {
    flames.material.uniforms.scale.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5;
  };
  return flames;
}
