import * as THREE from 'three';
import { canSeeInside } from './mouths.js';
import { hollowOf } from './terrain.js';

// Several groups of models can share one mesh and one draw call. Each group is a run of triangles, and only the runs
// that the camera can see are drawn. So joining them does not draw more than separate meshes would.

const frustum = new THREE.Frustum();
const matrix = new THREE.Matrix4();
const eye = new THREE.Vector3();
let within = null;
let frame = -1;

/**
 * Remembers which triangles of the joined `geometry` belong to which group. Every group is a list of geometries.
 * A group that lies inside a cave has its hollow in `hollows`. A group that begins with ground keeps the part under a roof.
 */
export function markGroups(geometry, groups, hollows = []) {
  let start = 0;
  geometry.userData.groups = groups.map((parts, i) => {
    const box = new THREE.Box3();
    let count = 0;
    for (const part of parts) {
      if (!part.boundingBox) part.computeBoundingBox();
      box.union(part.boundingBox);
      count += part.getIndex().count;
    }
    start += count;
    return { start: start - count, count, box, hollow: hollows[i], inside: parts[0]?.userData.inside };
  });
  showGroups(geometry, groups.length);
}

/** Draws only the first groups. */
export function showGroups(geometry, shown) {
  geometry.userData.shown = shown;
}

/** Lets a mesh draw just the runs of its geometry that are in view. Its geometry must be in world coordinates. */
export function drawGroupsInView(mesh) {
  const { geometry } = mesh;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (frame !== renderer.info.render.frame) {
      frame = renderer.info.render.frame;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      eye.setFromMatrixPosition(camera.matrixWorld);
      within = hollowOf(eye.x, eye.z, eye.y);
    }
    const { groups, shown } = geometry.userData;
    let [start, end] = [Infinity, 0];
    for (let i = 0; i < shown; i++) {
      const { start: first, count, box, hollow, inside } = groups[i];
      if (!count || !frustum.intersectsBox(box) || (hollow && !isSeen(hollow, box))) continue;
      const hidden = inside && !(frustum.intersectsBox(inside.box) && inside.hollows.some((other) => isSeen(other, inside.box)));
      start = Math.min(start, hidden ? first + inside.count : first);
      end = first + count;
    }
    // A count below zero makes the renderer skip the mesh.
    if (end) geometry.setDrawRange(start, end - start);
    else geometry.setDrawRange(0, -1);
  };
}

const isSeen = (hollow, box) => canSeeInside(hollow, box, eye, frustum, within);
