import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from './random.js';
import { heightAt } from './terrain.js';
import { POND, POOL, levelAlong, naturalRim, riverDepth, riverPoints, smoothstep } from './world-map.js';

/** The river is cut into pieces, so that only the part in view is drawn. */
const PIECES = 8;
const HALF_WIDTH = 8;
const ACROSS = 8;
const GORGE_FALL = 17;

/** River, waterfalls, spray and water plants. Everything moves in the shader. */
export class Water {
  group = new THREE.Group();
  #time = { value: 0 };
  #ripple;
  #parts = [];

  constructor(models) {
    this.group.name = 'Water';
    const material = createWaterMaterial(this.#time);
    const size = (riverPoints.length - 1) / PIECES;
    for (let i = 0; i < PIECES; i++) this.#add(new THREE.Mesh(riverPiece(i * size, (i + 1) * size), material));
    this.#add(new THREE.Mesh(poolSurface(POOL, POOL.radius + HALF_WIDTH, levelAlong(0) - 0.02), material));
    this.#add(new THREE.Mesh(poolSurface(POND, POND.radius, POND.level), material));
    this.#add(new THREE.Mesh(waterfall(), material));
    const spray = createSprayMaterial(this.#time);
    const edge = riverPoints.find(({ x, z }) => z > 100 && naturalRim(x, z) > 0);
    for (const [x, y, z, width, count] of [
      [POOL.x, levelAlong(0), WATERFALL_FOOT + 1, 7, 70],
      [...stepSpot(), 6, 26],
      [edge.x, levelAlong(0.95), edge.z + 3, 6, 26],
    ]) this.#add(new THREE.Points(sprayPoints(x, y, z, width, count), spray));
    for (const geometry of waterPlants(models)) this.#add(new THREE.Mesh(geometry, models.material('waterlily_A')));

    const ring = new THREE.RingGeometry(0.42, 0.55, 20).rotateX(-Math.PI / 2);
    this.#ripple = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: '#e9fbfa', transparent: true, depthWrite: false }));
    this.#ripple.renderOrder = 2;
    this.group.add(this.#ripple);
  }

  update(elapsed, player, view) {
    // Starting again after 100 s keeps the numbers small enough for phones.
    this.#time.value = (this.#time.value + elapsed) % 100;
    for (const part of this.#parts) {
      const { center, radius } = part.geometry.boundingSphere;
      part.visible = Math.hypot(center.x - player.position.x, center.z - player.position.z) - radius < view;
    }
    this.#ripple.visible = player.depth > 0.15 && player.grounded;
    if (!this.#ripple.visible) return;
    const phase = (this.#time.value * (player.speed > 0.3 ? 1.6 : 0.7)) % 1;
    this.#ripple.position.set(player.position.x, player.position.y + player.depth + 0.02, player.position.z);
    this.#ripple.scale.setScalar(0.8 + phase * 1.8);
    this.#ripple.material.opacity = 0.7 * (1 - phase);
  }

  #add(object) {
    object.geometry.computeBoundingSphere();
    object.receiveShadow = object.material.isMeshLambertMaterial === true;
    this.#parts.push(object);
    this.group.add(object);
  }
}

/** Builds a grid surface. `at(row, column)` gives position, depth, distance along the flow and how steeply it falls. */
function surface(rows, columns, at) {
  const position = [];
  const flow = [];
  const index = [];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const { x, y, z, depth, along, across, fall } = at(row, column);
      position.push(x, y, z);
      flow.push(along, across, depth, fall);
      if (!row || !column) continue;
      const d = position.length / 3 - 1;
      const [a, b, c] = [d - columns - 2, d - columns - 1, d - 1];
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4));
  geometry.setIndex(index);
  return geometry;
}

const SPACING = Math.hypot(riverPoints[1].x - riverPoints[0].x, riverPoints[1].z - riverPoints[0].z);

/** Water height at a river point. It plunges where the river reaches the southern gorge. */
function surfaceHeight(i) {
  const { x, z } = riverPoints[i];
  const rim = z > 0 ? naturalRim(x, z) : 0;
  return levelAlong(i / (riverPoints.length - 1)) - GORGE_FALL * smoothstep(1, 7, rim);
}

function riverPiece(first, last) {
  return surface(last - first, ACROSS, (row, column) => {
    const i = first + row;
    const [before, after] = [riverPoints[Math.max(i - 1, 0)], riverPoints[Math.min(i + 1, riverPoints.length - 1)]];
    const length = Math.hypot(after.x - before.x, after.z - before.z);
    const side = (column / ACROSS) * 2 - 1;
    const x = riverPoints[i].x - ((after.z - before.z) / length) * side * HALF_WIDTH;
    const z = riverPoints[i].z + ((after.x - before.x) / length) * side * HALF_WIDTH;
    const y = surfaceHeight(i);
    const drop = (surfaceHeight(Math.max(i - 1, 0)) - surfaceHeight(Math.min(i + 1, riverPoints.length - 1))) / length;
    // In the gorge the water falls freely, so the ground below says nothing about its depth.
    const free = z > 100 && naturalRim(x, z) > 0;
    const depth = free ? 1.2 - Math.abs(side) * 1.3 : y - heightAt(x, z);
    return { x, y, z, depth, along: i * SPACING, across: side * HALF_WIDTH, fall: smoothstep(0.15, 0.6, drop) };
  });
}

/** Round water, `reach` units wide from its middle. */
function poolSurface(middle, reach, y) {
  return surface(6, 28, (row, column) => {
    const angle = (column / 28) * Math.PI * 2;
    const radius = (row / 6) * reach;
    const x = middle.x + Math.sin(angle) * radius;
    const z = middle.z + Math.cos(angle) * radius;
    return { x, y, z, depth: y - heightAt(x, z), along: radius, across: angle * 5, fall: 0 };
  });
}

/** The bottom of the cliff behind the pool. */
const WATERFALL_FOOT = (() => {
  let z = POOL.z;
  while (naturalRim(POOL.x, z) < 0.3) z -= 0.25;
  return z;
})();
const WATERFALL_HALF = 3.6;

function waterfall() {
  const bottom = levelAlong(0) - 0.3;
  const top = heightAt(POOL.x, WATERFALL_FOOT - 7) + 0.15;
  const rows = 16;
  return surface(rows, 6, (row, column) => {
    // The first rows run over the edge, the rest fall in front of the cliff.
    const t = Math.max((row - 2) / (rows - 2), 0);
    const side = (column / 6) * 2 - 1;
    const y = row < 2 ? top : top + (bottom - top) * t;
    const lip = WATERFALL_FOOT - 4.6 + (row < 2 ? (row - 2) * 2 : 0);
    return {
      x: POOL.x + side * WATERFALL_HALF * (0.8 + 0.2 * t),
      y,
      z: lip + 5.2 * Math.sqrt(t) + (1 - side * side) * 0.5,
      depth: 1.4 - Math.abs(side) ** 3 * 1.3,
      along: (top - bottom) * t,
      across: side * WATERFALL_HALF,
      fall: row < 2 ? 0.2 : 1,
    };
  });
}

function stepSpot() {
  let best = 1;
  for (let i = 2; i < riverPoints.length * 0.6; i++) {
    if (surfaceHeight(i - 1) - surfaceHeight(i) > surfaceHeight(best - 1) - surfaceHeight(best)) best = i;
  }
  const { x, z } = riverPoints[best + 1];
  return [x, surfaceHeight(best + 2), z];
}

function createWaterMaterial(time) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time },
    vertexShader: `
      attribute vec4 flow;
      varying vec4 vFlow;
      #include <fog_pars_vertex>
      void main() {
        vFlow = flow;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float time;
      varying vec4 vFlow;
      #include <common>
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(mod(p, 97.0), vec2(12.9898, 78.233))) * 437.585); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float depth = vFlow.z;
        if (depth < 0.0) discard;
        float fall = vFlow.w;
        float along = vFlow.x - time * mix(1.3, 9.0, fall);
        float waves = noise(vec2(along * 0.55, vFlow.y * 1.1)) * 0.6 + noise(vec2(along * 1.3 + 5.0, vFlow.y * 2.3)) * 0.4;
        vec3 color = mix(vec3(0.42, 0.80, 0.79), vec3(0.10, 0.44, 0.58), smoothstep(0.1, 1.5, depth));
        color = mix(color, vec3(0.50, 0.80, 0.86), fall * 0.75);
        color += smoothstep(0.62, 0.72, waves) * 0.13;
        // Foam along the banks and where the water falls.
        float bank = 1.0 - smoothstep(0.06, 0.34, depth + (waves - 0.5) * 0.28);
        float streaks = noise(vec2(along * 0.35, vFlow.y * 3.2)) * 0.65 + waves * 0.35;
        float foam = max(bank * 0.8, fall * smoothstep(0.34, 0.66, streaks));
        color = mix(color, vec3(0.93, 0.99, 0.98), foam);
        float alpha = mix(mix(0.5, 0.86, smoothstep(0.0, 1.2, depth)), 0.95, max(foam, fall * 0.8));
        gl_FragColor = vec4(pow(color, vec3(2.2)), alpha * smoothstep(0.0, 0.05, depth));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

function sprayPoints(x, y, z, width, count) {
  const random = createRandom(count);
  const position = [];
  const seed = [];
  for (let i = 0; i < count; i++) {
    position.push(x + (random() * 2 - 1) * width * 0.6, y, z + random() * 2.5);
    seed.push(random(), random());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 2));
  return geometry;
}

function createSprayMaterial(time) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time },
    vertexShader: `
      attribute vec2 seed;
      uniform float time;
      varying float vAge;
      #include <fog_pars_vertex>
      void main() {
        vAge = fract(time * (0.3 + floor(seed.y * 3.0) * 0.1) + seed.x);
        vec3 place = position + vec3((seed.y - 0.5) * 2.0 * vAge, vAge * (1.0 + seed.x * 1.6), vAge * 1.6);
        vec4 mvPosition = modelViewMatrix * vec4(place, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = min((120.0 + 260.0 * vAge) / -mvPosition.z, 90.0);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying float vAge;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float soft = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(0.95, 1.0, 1.0), soft * 0.34 * sin(vAge * 3.14159));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Lilies in quiet water and reeds along the banks, joined into a few meshes. */
function waterPlants(models) {
  const random = createRandom(21);
  const groups = Array.from({ length: PIECES }, () => []);
  for (let i = 8; i < riverPoints.length - 24; i += 3) {
    const near = riverPoints[i];
    const level = levelAlong(i / (riverPoints.length - 1));
    if (Math.abs(levelAlong((i + 4) / (riverPoints.length - 1)) - level) > 0.3 || random() < 0.25) continue;
    const [before, after] = [riverPoints[i - 1], riverPoints[i + 1]];
    const length = Math.hypot(after.x - before.x, after.z - before.z);
    const lily = random() < 0.45 && riverDepth(near.x, near.z) > 1;
    const offset = (lily ? 4 + random() : 5.6 + random() * 0.6) * (random() < 0.5 ? -1 : 1);
    const x = near.x - ((after.z - before.z) / length) * offset;
    const z = near.z + ((after.x - before.x) / length) * offset;
    const names = lily ? ['waterlily_A', 'waterlily_B'] : ['waterplant_A', 'waterplant_B', 'waterplant_C'];
    const scale = lily ? 5 + random() * 2 : 5.5 + random() * 2.5;
    const geometry = models.geometry(names[Math.floor(random() * names.length)]);
    geometry.scale(scale, scale, scale).rotateY(random() * 7).translate(x, lily ? level + 0.03 : heightAt(x, z) - 0.05, z);
    groups[Math.floor((i / riverPoints.length) * PIECES)].push(geometry);
  }
  groups.push([[-1.4, 0.6, 5.5], [0.3, -1.5, 6.5], [1.5, 1, 5]].map(([x, z, scale], i) =>
    models.geometry(i % 2 ? 'waterlily_B' : 'waterlily_A').scale(scale, scale, scale).rotateY(i * 2).translate(POND.x + x, POND.level + 0.03, POND.z + z)));
  return groups.filter((parts) => parts.length).map((parts) => mergeGeometries(parts));
}
