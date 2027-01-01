import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** The single-file build for the ZIP package carries every model inside the page. */
const EMBEDDED = JSON.parse(document.getElementById('embedded-assets')?.textContent ?? 'null');
const ROOT = `${import.meta.env.BASE_URL}assets/`;

/** Loads models by the names in public/assets/manifest.json, each file at most once. */
export class Assets {
  #loader = new GLTFLoader();
  #manifest = null;
  #cache = new Map();

  async load(names, onProgress = () => {}) {
    this.#manifest ??= EMBEDDED?.manifest ?? await fetchJson(`${ROOT}manifest.json`, { cache: 'no-cache' });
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
      const { file, hash, encoding } = this.#entry(name);
      const url = `${ROOT}${file}?v=${hash}`;
      let request;
      if (EMBEDDED) request = this.#parse(EMBEDDED.files[file]);
      else if (encoding === 'base64') request = fetchJson(url).then(({ data }) => this.#parse(data));
      else request = this.#loader.loadAsync(url);
      pending = request.catch((cause) => {
        this.#cache.delete(name);
        throw new Error(`Could not load ${file}`, { cause });
      });
      this.#cache.set(name, pending);
    }
    return pending;
  }

  /** The Claude page cannot serve GLB files, so its build stores them as text. */
  #parse(data) {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    return this.#loader.parseAsync(bytes.buffer, '');
  }
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}
