import * as THREE from 'three';

/** Gives out copies of the named models in a kit, and one light material per texture. */
export class ModelKit {
  #models = new Map();
  #materials = new Map();

  constructor({ scene }) {
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!node.isMesh) return;
      // Each model is made ready when it is first needed, which spreads that work.
      this.#models.set(node.name, { node, geometry: null, map: node.material.map, origin: new THREE.Vector3().setFromMatrixPosition(node.matrixWorld) });
    });
  }

  geometry(name) {
    const model = this.#models.get(name);
    model.geometry ??= model.node.geometry.clone().applyMatrix4(model.node.matrixWorld);
    return model.geometry.clone();
  }

  /** The point a part turns around. */
  origin(name) {
    return this.#models.get(name).origin.clone();
  }

  material(name) {
    const { map } = this.#models.get(name);
    if (!this.#materials.has(map)) this.#materials.set(map, new THREE.MeshLambertMaterial({ map }));
    return this.#materials.get(map);
  }
}
