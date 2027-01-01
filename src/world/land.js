import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { markGroups } from './batch.js';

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

/** Joins the parts of a far chunk. `plants` and `town` may be null. The ground comes first, so it can be drawn alone. */
export function joinLand(ground, plants, town) {
  const count = ground.getAttribute('position').count;
  ground.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(NO_TEXTURE), 2));
  const parts = [ground];
  for (const [part, shift] of [[plants, 0], [town, SECOND_TEXTURE]]) {
    if (!part) continue;
    const uv = part.getAttribute('uv');
    for (let i = 0; shift && i < uv.count; i++) uv.setXY(i, uv.getX(i) + shift, uv.getY(i) + shift);
    part.setAttribute('color', new THREE.BufferAttribute(new Float32Array(uv.count * 3).fill(1), 3));
    parts.push(part);
  }
  const geometry = mergeGeometries(parts);
  markGroups(geometry, [[ground], plants ? [plants] : [], town ? [town] : []]);
  return geometry;
}
