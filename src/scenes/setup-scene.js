import * as THREE from 'three';

/**
 * Temporary scene for the setup check: proves that the optimized models, textures
 * and animations load on a phone. The forest clearing replaces it.
 */
export const SETUP_MODELS = ['aeren', 'aeren-animations', 'forest'];

const PROPS = [
  ['Tree_1_B_Color1', -4.5, -3.5, 0.4],
  ['Tree_2_C_Color1', 4.6, -4, 2.1],
  ['Tree_4_B_Color1', 0.5, -6, 0],
  ['Rock_1_J_Color1', -6.5, 1.5, 1],
  ['Bush_1_E_Color1', 3.2, -1.2, 0.5],
  ['Grass_1_D_Singlesided_Color1', -1.8, -1, 0],
  ['Grass_2_C_Singlesided_Color1', 1.7, 1.2, 1.2],
];

export function createSetupScene([aeren, animations, forest]) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9d3e0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f8a55, 2));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(5, 8, 6);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshLambertMaterial({ color: 0x77a05a }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  for (const [name, x, z, turn] of PROPS) {
    const prop = forest.scene.getObjectByName(name).clone();
    prop.position.set(x, 0, z);
    prop.rotation.y = turn;
    scene.add(prop);
  }

  scene.add(aeren.scene);
  const mixer = new THREE.AnimationMixer(aeren.scene);
  mixer.clipAction(THREE.AnimationClip.findByName(animations.animations, 'Idle_A')).play();

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  let angle = 0;

  return {
    scene,
    camera,
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    update(step) {
      mixer.update(step);
      angle += step * 0.25;
      camera.position.set(Math.sin(angle) * 7, 3, Math.cos(angle) * 7);
      camera.lookAt(0, 1.2, 0);
    },
  };
}
