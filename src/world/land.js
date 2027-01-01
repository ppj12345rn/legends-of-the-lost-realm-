import * as THREE from 'three';
import { markGroups } from './batch.js';
import { join } from './work.js';

// A far chunk is one mesh: the ground, then its plants and rocks, then its buildings. Nothing in it moves or can be
// used, and collision knows nothing of it. The texture coordinates say which texture a vertex belongs to.
const NO_TEXTURE = -8;
const SECOND_TEXTURE = 8;

/** Draws ground by its painted colors, plants with the texture of the forest and buildings with that of the village. */
export function createLandMaterial(forestMap, villageMap) {
  const material = new THREE.MeshLambertMaterial({ map: forestMap, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.villageMap = { value: villageMap };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D villageMap;')
      .replace('#include <map_fragment>', `
        vec4 forestColor = texture2D(map, vMapUv);
        vec4 villageColor = texture2D(villageMap, vMapUv - ${SECOND_TEXTURE.toFixed(1)});
        if (vMapUv.x > ${(SECOND_TEXTURE / 2).toFixed(1)}) diffuseColor *= villageColor;
        else if (vMapUv.x > ${(NO_TEXTURE / 2).toFixed(1)}) diffuseColor *= forestColor;`);
  };
  material.customProgramCacheKey = () => 'land';
  return material;
}

/**
 * Joins the parts of a far chunk in small steps, see work.js. `plants` and `town` may be null. The ground comes first, so
 * it can be drawn alone. It may be in use already, so it is not changed.
 */
export function* joinLand(ground, plants, town) {
  const land = new THREE.BufferGeometry();
  const vertices = ground.getAttribute('position').count;
  for (const name of ['position', 'normal', 'color']) land.setAttribute(name, ground.getAttribute(name));
  land.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vertices * 2).fill(NO_TEXTURE), 2));
  land.setIndex(ground.getIndex());
  Object.assign(land.userData, { inside: ground.userData.inside });
  const parts = [land];
  for (const [part, shift] of [[plants, 0], [town, SECOND_TEXTURE]]) {
    if (!part) continue;
    const uv = part.getAttribute('uv');
    for (let i = 0; shift && i < uv.count; i++) uv.setXY(i, uv.getX(i) + shift, uv.getY(i) + shift);
    part.setAttribute('color', new THREE.BufferAttribute(new Float32Array(uv.count * 3).fill(1), 3));
    parts.push(part);
    yield;
  }
  const geometry = yield* join(parts);
  geometry.userData.plants = plants ? { first: vertices, count: plants.getAttribute('position').count } : null;
  markGroups(geometry, [[land], plants ? [plants] : [], town ? [town] : []]);
  return geometry;
}

/** The plants of a joined chunk as a geometry of its own, which shares its arrays. Null where there are none. */
export function plantsOf({ attributes, index, userData }) {
  if (!userData.plants) return null;
  const { first, count } = userData.plants;
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const { array, itemSize } = attributes[name];
    geometry.setAttribute(name, new THREE.BufferAttribute(array.subarray(first * itemSize, (first + count) * itemSize), itemSize));
  }
  const { start, count: corners } = userData.groups[1];
  geometry.setIndex(new THREE.BufferAttribute(index.array.subarray(start, start + corners), 1));
  geometry.userData.first = first;
  return geometry;
}
