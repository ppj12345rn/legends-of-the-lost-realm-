import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROOT = `${import.meta.env.BASE_URL}assets/`;

/** Loads models by the names in public/assets/manifest.json, each file at most once. */
export class Assets {
  #loader = new GLTFLoader();
  #manifest = null;
  #cache = new Map();

  async load(names, onProgress = () => {}) {
    this.#manifest ??= await fetchManifest();
    const total = names.reduce((sum, name) => sum + this.#entry(name).bytes, 0);
    let done = 0;
    return Promise.all(
      names.map(async (name) => {
        const gltf = await this.#loadOne(name);
        done += this.#entry(name).bytes;
        onProgress(done / total);
        return gltf;
      }),
    );
  }

  #entry(name) {
    const entry = this.#manifest.models[name];
    if (!entry) throw new Error(`Unknown model "${name}"`);
    return entry;
  }

  #loadOne(name) {
    let pending = this.#cache.get(name);
    if (!pending) {
      const { file, hash } = this.#entry(name);
      pending = this.#loader.loadAsync(`${ROOT}${file}?v=${hash}`).catch((cause) => {
        this.#cache.delete(name);
        throw new Error(`Could not load ${file}`, { cause });
      });
      this.#cache.set(name, pending);
    }
    return pending;
  }
}

async function fetchManifest() {
  const response = await fetch(`${ROOT}manifest.json`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Could not load the asset list (${response.status})`);
  return response.json();
}
