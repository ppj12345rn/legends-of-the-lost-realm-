import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLayout } from './forest-layout.js';
import { heightAt } from './terrain.js';

const CHUNK = 20;

/**
 * Plants and rocks. Everything standing in one chunk is joined into one mesh,
 * so the whole forest needs only a few draw calls.
 */
export function createProps(forest) {
  const source = forest.scene;
  source.updateMatrixWorld(true);
  const material = new THREE.MeshLambertMaterial({ map: firstMaterial(source).map });
  const chunks = new Map();
  const solids = [];
  const matrix = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  for (const { model, kind, x, z, turn, scale } of createLayout()) {
    const mesh = source.getObjectByName(model);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    matrix.compose(
      new THREE.Vector3(x, restingHeight(geometry, kind, x, z, scale), z),
      spin.setFromAxisAngle(up, turn),
      new THREE.Vector3(scale, scale, scale),
    );
    geometry.applyMatrix4(matrix);

    const key = `${kind === 'grass' ? 'grass' : 'solid'} ${Math.floor(x / CHUNK)} ${Math.floor(z / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push(geometry);
    if (kind === 'tree' || kind === 'rock') solids.push({ kind, x, z, geometry });
  }

  const group = new THREE.Group();
  group.name = 'Props';
  const grass = new THREE.Group();
  grass.name = 'Grass';
  group.add(grass);
  for (const [key, geometries] of chunks) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = key.startsWith('solid');
    mesh.receiveShadow = true;
    if (key.startsWith('grass')) grass.add(mesh);
    else group.add(mesh);
  }
  return { group, grass, solids };
}

/** Sinks wide objects to the lowest ground under them, so no edge floats on a slope. */
function restingHeight(geometry, kind, x, z, scale) {
  if (kind === 'grass') return heightAt(x, z) - 0.02;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const reach = kind === 'tree' ? 0.35 : Math.max(max.x - min.x, max.z - min.z) * 0.55 * scale;
  let lowest = heightAt(x, z);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    lowest = Math.min(lowest, heightAt(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach));
  }
  return lowest - 0.05;
}

function firstMaterial(root) {
  let found = null;
  root.traverse((node) => {
    found ??= node.material;
  });
  return found;
}
