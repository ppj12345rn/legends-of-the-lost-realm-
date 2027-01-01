import * as THREE from 'three';

let map = null;

/** A soft light that always faces the camera. It looks like light, yet costs no more than a picture. */
export function createGlow(color, size) {
  map ??= softSpot();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glow.scale.setScalar(2.6 * size);
  glow.visible = false;
  return glow;
}

function softSpot() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const distance = Math.hypot((i % size) - 31.5, Math.floor(i / size) - 31.5) / 31.5;
    const light = Math.max(1 - distance, 0) ** 3 * 255;
    data.set([light, light, light, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
