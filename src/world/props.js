import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layoutFor } from './forest-layout.js';
import { heightAt } from './terrain.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Plants and rocks of one chunk, joined into one mesh so the forest needs few
 * draw calls. Near chunks use the full models, far chunks the light ones.
 */
export class Props {
  material;
  #full;
  #light;

  constructor(forest, lightForest) {
    this.#full = readModels(forest);
    this.#light = readModels(lightForest);
    this.material = new THREE.MeshLambertMaterial({ map: firstMap(forest.scene) });
  }

  /** Returns joined geometries, or null where nothing grows, and the solid ones for collision. */
  near(cx, cz) {
    const parts = { standing: [], grass: [], solids: [] };
    for (const prop of layoutFor(cx, cz)) {
      const geometry = this.#place(this.#full, prop);
      parts[prop.kind === 'grass' ? 'grass' : 'standing'].push(geometry);
      if (prop.kind === 'tree' || prop.kind === 'rock') parts.solids.push({ kind: prop.kind, geometry });
    }
    return { standing: join(parts.standing), grass: join(parts.grass), solids: parts.solids };
  }

  far(cx, cz) {
    return join(layoutFor(cx, cz).filter(({ kind }) => kind !== 'grass').map((prop) => this.#place(this.#light, prop)));
  }

  #place(models, { model, kind, x, z, turn, scale }) {
    // Both versions rest at the height measured from the full model.
    const y = restingHeight(this.#full.get(model), kind, x, z, scale);
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(UP, turn),
      new THREE.Vector3(scale, scale, scale),
    );
    return models.get(model).clone().applyMatrix4(matrix);
  }
}

function readModels({ scene }) {
  scene.updateMatrixWorld(true);
  const models = new Map();
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    geometry.computeBoundingBox();
    models.set(node.name, geometry);
  });
  return models;
}

const join = (geometries) => (geometries.length ? mergeGeometries(geometries) : null);

/** Sinks wide objects to the lowest ground under them, so no edge floats on a slope. */
function restingHeight({ boundingBox: { min, max } }, kind, x, z, scale) {
  if (kind === 'grass') return heightAt(x, z) - 0.02;
  const reach = kind === 'tree' ? 0.35 : Math.max(max.x - min.x, max.z - min.z) * 0.55 * scale;
  let lowest = heightAt(x, z);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    lowest = Math.min(lowest, heightAt(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach));
  }
  return lowest - 0.05;
}

function firstMap(root) {
  let map = null;
  root.traverse((node) => {
    map ??= node.material?.map;
  });
  return map;
}
