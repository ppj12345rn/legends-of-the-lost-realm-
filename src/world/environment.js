import * as THREE from 'three';

const SKY_TOP = new THREE.Color('#5aa9dc');
const HORIZON = new THREE.Color('#cfe6dc');
const SUN_OFFSET = new THREE.Vector3(9, 16, 7);
const SHADOW_REACH = 14;
/** The sun moves in steps of this many units, which stops shadow edges from shimmering. */
const SUN_STEP = (SHADOW_REACH * 2) / 128;

/** Sky, fog and sunlight. The shadow area follows the player. */
export function createEnvironment(scene) {
  scene.background = HORIZON;
  scene.fog = new THREE.Fog(HORIZON, 26, 66);
  const sky = createSky();
  scene.add(sky);
  scene.add(new THREE.HemisphereLight('#e6f4ff', '#7d8f52', 1.9));

  const sun = new THREE.DirectionalLight('#fff0cf', 2.5);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH, near: 1, far: 50 });
  scene.add(sun, sun.target);

  return {
    /** A size of 0 turns shadows off. */
    setShadowSize(size) {
      sun.castShadow = size > 0;
      if (!size) return;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    setView(distance) {
      scene.fog.near = distance * 0.38;
      scene.fog.far = distance - 4;
    },
    follow(position) {
      sky.position.copy(position);
      const snap = (value) => Math.round(value / SUN_STEP) * SUN_STEP;
      sun.target.position.set(snap(position.x), snap(position.y), snap(position.z));
      sun.position.copy(sun.target.position).add(SUN_OFFSET);
    },
  };
}

function createSky() {
  const geometry = new THREE.SphereGeometry(90, 24, 12);
  const position = geometry.getAttribute('position');
  const colors = [];
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const height = Math.min(Math.max(position.getY(i) / 55, 0), 1);
    colors.push(...color.copy(HORIZON).lerp(SKY_TOP, height));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.name = 'Sky';
  sky.renderOrder = -1;
  return sky;
}
