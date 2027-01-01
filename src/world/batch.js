import * as THREE from 'three';

// Several groups of models can share one mesh and one draw call. Each group is a run of triangles, and only the runs
// that the camera can see are drawn. So joining them does not draw more than separate meshes would.

const frustum = new THREE.Frustum();
const matrix = new THREE.Matrix4();
let frame = -1;

/** Remembers which triangles of the joined `geometry` belong to which group. Every group is a list of geometries. */
export function markGroups(geometry, groups) {
  let start = 0;
  geometry.userData.groups = groups.map((parts) => {
    const box = new THREE.Box3();
    let count = 0;
    for (const part of parts) {
      part.computeBoundingBox();
      box.union(part.boundingBox);
      count += part.getIndex().count;
    }
    start += count;
    return { start: start - count, count, box };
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
    }
    const { groups, shown } = geometry.userData;
    let [start, end] = [Infinity, 0];
    for (let i = 0; i < shown; i++) {
      const { start: first, count, box } = groups[i];
      if (!count || !frustum.intersectsBox(box)) continue;
      start = Math.min(start, first);
      end = first + count;
    }
    // A count below zero makes the renderer skip the mesh.
    if (end) geometry.setDrawRange(start, end - start);
    else geometry.setDrawRange(0, -1);
  };
}
