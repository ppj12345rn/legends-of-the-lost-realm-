import * as THREE from 'three';

/** Gives out copies of the named models in a kit, and one light material per texture. */
export class ModelKit {
  #models = new Map();
  #materials = new Map();

  constructor({ scene }) {
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!node.isMesh) return;
      this.#models.set(node.name, { geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), map: node.material.map });
    });
  }

  geometry(name) {
    return this.#models.get(name).geometry.clone();
  }

  material(name) {
    const { map } = this.#models.get(name);
    if (!this.#materials.has(map)) this.#materials.set(map, new THREE.MeshLambertMaterial({ map }));
    return this.#materials.get(map);
  }
}
