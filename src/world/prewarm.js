import * as THREE from 'three';

/**
 * Draws one picture with every material there is, before it is needed. Shaders are translated and textures go to the
 * graphics memory right then, not in the middle of a walk. Call while a screen or a menu covers the game.
 * `materials` are those that nothing in the scene uses yet. What is hidden is shown for this one picture.
 */
export function prewarm(renderer, scene, camera, materials) {
  // A triangle without any size: it is processed, but leaves no trace.
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  const samples = new THREE.Group();
  for (const material of materials) {
    const sample = new THREE.Mesh(geometry, material);
    sample.frustumCulled = false;
    sample.castShadow = sample.receiveShadow = true;
    samples.add(sample);
  }
  const hidden = [];
  scene.traverse((node) => {
    if (!node.visible) hidden.push(node);
  });
  for (const node of hidden) node.visible = true;
  scene.add(samples);
  renderer.render(scene, camera);
  scene.remove(samples);
  for (const node of hidden) node.visible = false;
  geometry.dispose();
}
