// The crystals, rings and sparks of the Aether altar. Nothing here is a real light, and all movement is worked out
// by the graphics chip, so the altar costs the same whether it sleeps or shines.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../world/random.js';

/** Height of the big crystal above the courtyard, asleep on the stone. Awake it floats higher. */
const REST = 2.72;
const RISE = 0.75;
const SHARDS = 7;
const SPARKS = 64;
/** Kinds of crystals and lights, told apart in the shaders. */
const [STANDING, FLOATING, SHARD] = [0, 1, 2];
const [GROUND, RING, BEAM, HALO, WAVE] = [0, 1, 2, 3, 4];

const COMMON = `
  uniform float time;
  uniform float power;
  mat2 turn(float angle) { float c = cos(angle), s = sin(angle); return mat2(c, -s, s, c); }`;
const FLOAT_HEIGHT = `(${REST.toFixed(2)} + power * (${RISE.toFixed(2)} + 0.1 * sin(time * 1.3)))`;

const uniforms = () => ({ time: { value: 0 }, power: { value: 0 } });

/** A six-sided crystal standing on the origin, with a flat look. */
function crystal(radius, height, shoulder = 0.68) {
  const points = [[0, 0], [radius * 0.72, height * 0.02], [radius, height * shoulder], [0, height]].map(([x, y]) => new THREE.Vector2(x, y));
  const geometry = new THREE.LatheGeometry(points, 6).toNonIndexed();
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}

/** Gives every corner of a part the same four numbers. */
function tag(geometry, name, values) {
  const { count } = geometry.getAttribute('position');
  const data = new Float32Array(count * values.length);
  for (let i = 0; i < count; i++) data.set(values, i * values.length);
  return geometry.setAttribute(name, new THREE.BufferAttribute(data, values.length));
}

export function createCrystals() {
  const random = createRandom(11);
  const parts = [];
  // Clusters that grow from the foot of the stone, in the four corners.
  for (let corner = 0; corner < 4; corner++) {
    for (const [side, height] of [[0, 1.05], [-0.34, 0.68], [0.34, 0.56]]) {
      const angle = Math.PI / 4 + (corner * Math.PI) / 2 + side;
      const lean = 0.22 + random() * 0.14;
      parts.push(tag(
        crystal(0.13 + height * 0.06, height * (0.9 + random() * 0.25), 0.72).rotateX(lean).rotateY(angle).translate(Math.sin(angle) * 0.72, 0.28, Math.cos(angle) * 0.72),
        'kind', [STANDING, random(), 0, 0],
      ));
    }
  }
  // The big one has a point at both ends.
  parts.push(tag(mergeGeometries([crystal(0.44, 1.05, 0.12), crystal(0.44, 0.85, 0.12).rotateX(Math.PI)]), 'kind', [FLOATING, 0, 0, 0]));
  for (let i = 0; i < SHARDS; i++) {
    const size = 0.7 + random() * 0.6;
    parts.push(tag(
      mergeGeometries([crystal(0.1 * size, 0.27 * size, 0.1), crystal(0.1 * size, 0.2 * size, 0.1).rotateX(Math.PI)]),
      'kind', [SHARD, (i / SHARDS) * Math.PI * 2, 1.15 + (i % 2) * 0.5, random() * 6],
    ));
  }
  const geometry = mergeGeometries(parts);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 3.4);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, uniforms()]),
    vertexShader: `
      attribute vec4 kind;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vGlow;
      #include <fog_pars_vertex>
      ${COMMON}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float beat = 0.5 + 0.5 * sin(time * 2.1 + kind.y * 6.0);
        vGlow = 0.16 + power * (0.55 + 0.25 * beat);
        if (kind.x > 1.5) {
          float angle = kind.y + time * 0.8;
          p *= power;
          p.xz *= turn(time * 1.7 + kind.w);
          n.xz *= turn(time * 1.7 + kind.w);
          p += vec3(sin(angle) * kind.z * power, ${FLOAT_HEIGHT} + 0.45 * sin(time * 1.1 + kind.w), cos(angle) * kind.z * power);
          vGlow = power * 0.95;
        } else if (kind.x > 0.5) {
          p.xz *= turn(time * 0.7 * power);
          n.xz *= turn(time * 0.7 * power);
          p.y += ${FLOAT_HEIGHT};
          vGlow = 0.2 + power * (0.7 + 0.15 * beat);
        }
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vNormal = normalMatrix * n;
        vView = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vGlow;
      #include <fog_pars_fragment>
      void main() {
        vec3 n = normalize(vNormal);
        float facing = abs(dot(n, normalize(vView)));
        float day = 0.5 + 0.5 * n.y + 0.2 * n.x;
        // Dark glass with a cold edge while asleep, light from within when awake.
        vec3 asleep = mix(vec3(0.03, 0.20, 0.25), vec3(0.16, 0.52, 0.56), day);
        vec3 awake = mix(vec3(0.02, 0.42, 0.58), vec3(0.34, 1.0, 0.94), facing * 0.75 + day * 0.25);
        vec3 color = mix(asleep, awake, clamp(vGlow, 0.0, 1.0));
        color += vec3(0.45, 0.9, 0.88) * pow(1.0 - facing, 3.0) * (0.25 + 0.6 * vGlow);
        color += vec3(0.7, 0.9, 0.85) * pow(facing, 10.0) * vGlow * 0.45;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mesh.castShadow = false;
  return mesh;
}

/** A flat ring around the y axis. uv is the way around, 0 to 1, and from the inner to the outer edge, 0 to 1. */
function ring(inner, outer, segments) {
  const geometry = new THREE.RingGeometry(inner, outer, segments, 1).rotateX(-Math.PI / 2);
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')];
  for (let i = 0; i < position.count; i++) uv.setXY(i, (i % (segments + 1)) / segments, i > segments ? 1 : 0);
  return geometry;
}

/** Rings of energy, signs on the ground, a pillar of light, a halo and the wave of waking up. */
export function createEnergy() {
  const beam = (angle) => new THREE.PlaneGeometry(1.5, 9).rotateY(angle).translate(0, 5.6, 0);
  const geometry = mergeGeometries([
    tag(ring(1.25, 2.9, 40), 'kind', [GROUND, 0, 0, 0]).translate(0, 0.33, 0),
    tag(ring(1.05, 1.22, 36), 'kind', [RING, 0.5, 0.9, 0]),
    tag(ring(1.42, 1.56, 40), 'kind', [RING, -0.75, -0.65, 2.1]),
    tag(ring(1.82, 1.93, 44), 'kind', [RING, 0.22, 0.45, 4.2]),
    tag(beam(0), 'kind', [BEAM, 0, 0, 0]),
    tag(beam(Math.PI / 2), 'kind', [BEAM, 0, 0, 0]),
    tag(new THREE.PlaneGeometry(4.2, 4.2), 'kind', [HALO, 0, 0, 0]),
    tag(ring(0.8, 1, 40), 'kind', [WAVE, 0, 0, 0]).translate(0, 0.25, 0),
  ]);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 0), 9);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Mostly light, but a little solid, or it would vanish in front of a bright sky.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...uniforms(), wave: { value: 0 } },
    vertexShader: `
      attribute vec4 kind;
      uniform float wave;
      varying vec2 vUv;
      varying float vKind;
      varying float vFade;
      ${COMMON}
      void main() {
        vec3 p = position;
        vUv = uv;
        vKind = kind.x;
        vFade = power;
        vec4 mvPosition;
        if (kind.x > 2.5 && kind.x < 3.5) {
          mvPosition = modelViewMatrix * vec4(0.0, ${FLOAT_HEIGHT}, 0.0, 1.0);
          mvPosition.xy += p.xy * (0.6 + 0.4 * power) * (1.0 + 0.05 * sin(time * 2.1));
        } else {
          if (kind.x > 0.5 && kind.x < 1.5) {
            // The rings open out of the crystal, lean over and turn in different ways.
            p *= 0.25 + 0.75 * power;
            p.yz *= turn(kind.y + 0.16 * sin(time * 0.7 + kind.w));
            p.xz *= turn(time * kind.z + kind.w);
            p.y += ${FLOAT_HEIGHT};
          }
          if (kind.x > 1.5 && kind.x < 2.5) p.xz *= 0.35 + 0.65 * power;
          if (kind.x > 3.5) {
            p.xz *= 1.0 + wave * 8.0;
            vFade = wave > 0.0 && wave < 1.0 ? (1.0 - wave) : 0.0;
          }
          mvPosition = modelViewMatrix * vec4(p, 1.0);
        }
        vFade *= 1.0 - smoothstep(30.0, 46.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      varying float vKind;
      varying float vFade;
      float band(float at, float middle, float width) { return 1.0 - smoothstep(0.0, width, abs(at - middle)); }
      void main() {
        vec3 color = vec3(0.22, 0.95, 0.90);
        float light = 0.0;
        if (vKind < 0.5) {
          // Two lines with signs between them, slowly turning.
          float cell = fract(vUv.x * 16.0 + time * 0.10);
          float mark = step(0.28, cell) * step(cell, 0.72) * band(vUv.y, 0.52, 0.2) * step(0.42, fract(sin(floor(vUv.x * 16.0 + time * 0.10) * 12.99) * 43.7) + 0.22);
          float strokes = mark * step(0.34, abs(fract(cell * 4.5) - 0.5) + 0.12);
          light = band(vUv.y, 0.16, 0.06) + band(vUv.y, 0.9, 0.05) + strokes * 0.85 + 0.14 * (1.0 - vUv.y);
          light *= 0.75 + 0.25 * sin(time * 2.1 - vUv.y * 5.0);
        } else if (vKind < 1.5) {
          float run = fract(vUv.x * 2.0 - time * 0.35);
          light = (0.35 + 0.95 * run * run) * band(vUv.y, 0.5, 0.5);
          color = mix(color, vec3(0.85, 1.0, 0.9), run * run * 0.7);
        } else if (vKind < 2.5) {
          float side = max(1.0 - abs(vUv.x - 0.5) * 2.0, 0.0);
          light = side * side * (1.0 - vUv.y) * (1.0 - vUv.y) * smoothstep(0.0, 0.06, vUv.y) * (0.6 + 0.12 * sin(vUv.y * 26.0 - time * 5.0));
        } else if (vKind < 3.5) {
          float soft = max(1.0 - length(vUv - 0.5) * 2.0, 0.0);
          light = soft * soft * soft * 0.9;
        } else {
          light = vUv.y * vUv.y * 1.1;
        }
        light *= vFade;
        gl_FragColor = vec4(color * light, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.a = clamp(light * 0.55, 0.0, 1.0);
      }`,
  }));
  mesh.renderOrder = 2;
  return mesh;
}

/** Sparks that spiral up around the altar. */
export function createSparks() {
  const random = createRandom(23);
  const seed = new Float32Array(SPARKS * 4).map(() => random());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const sparks = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...uniforms(), scale: { value: 400 } },
    vertexShader: `
      attribute vec4 seed;
      uniform float scale;
      varying float vFade;
      varying float vGold;
      ${COMMON}
      void main() {
        float life = fract(seed.x + time * (0.10 + 0.10 * seed.y));
        float angle = seed.z * 6.283 + time * 0.5 + life * 3.0;
        float away = mix(2.7, 0.5 + seed.w * 0.9, sqrt(life)) * (0.3 + 0.7 * power);
        vec4 mvPosition = modelViewMatrix * vec4(sin(angle) * away, 0.3 + life * 5.2, cos(angle) * away, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vFade = power * smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.65, 1.0, life)) * (0.7 + 0.3 * sin(time * 6.0 + seed.y * 40.0));
        vFade *= 1.0 - smoothstep(28.0, 46.0, -mvPosition.z);
        vGold = step(0.72, seed.w);
        gl_PointSize = min(scale * (0.13 + 0.12 * seed.y) / -mvPosition.z, 48.0);
      }`,
    fragmentShader: `
      varying float vFade;
      varying float vGold;
      void main() {
        float soft = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0);
        vec3 color = mix(vec3(0.35, 1.0, 0.95), vec3(1.0, 0.85, 0.4), vGold);
        gl_FragColor = vec4(color * (soft * soft + step(0.72, soft)) * vFade, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sparks.onBeforeRender = (renderer, scene, camera) => {
    sparks.material.uniforms.scale.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5;
  };
  sparks.renderOrder = 3;
  return sparks;
}
