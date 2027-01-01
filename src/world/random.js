/** Repeatable random numbers, so the forest looks the same on every visit. */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function latticeValue(x, z) {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise between 0 and 1. */
export function noise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fade = (t) => t * t * (3 - 2 * t);
  const u = fade(x - ix);
  const v = fade(z - iz);
  const near = latticeValue(ix, iz) * (1 - u) + latticeValue(ix + 1, iz) * u;
  const far = latticeValue(ix, iz + 1) * (1 - u) + latticeValue(ix + 1, iz + 1) * u;
  return near * (1 - v) + far * v;
}
