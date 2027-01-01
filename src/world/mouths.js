import * as THREE from 'three';
import { mouthEdges } from './terrain.js';

// The inside of a cave is rock on all sides, so from elsewhere it can only be seen through its mouths. What lies inside
// is therefore left out of the picture unless the camera is in there, or looks through a mouth that is in view.

/** Space added around a mouth, so that nothing at its edge is ever missed. */
const MARGIN = 0.3;
/** This close to a mouth, everything inside counts as visible. */
const CLOSE = 1.5;
/** Sunlight reaches this far into a mouth, see paintInside() in terrain.js. */
const SUNLIT = 4;

/** The mouths of a hollow: an upright opening each, `side` points out of the cave. */
const mouths = new Map();
function mouthsOf(hollow) {
  if (!mouths.has(hollow)) mouths.set(hollow, mouthEdges(hollow).map(createMouth));
  return mouths.get(hollow);
}

function createMouth({ axis, at, side, from, to, low, high }) {
  const across = axis === 'x' ? 'z' : 'x';
  const box = new THREE.Box3();
  box.min[axis] = box.max[axis] = at;
  [box.min[across], box.max[across]] = [from - MARGIN, to + MARGIN];
  [box.min.y, box.max.y] = [low - MARGIN, high + MARGIN];
  // The sunlit floor behind the mouth belongs to what can be seen of the outside.
  const sunlit = box.clone();
  if (side > 0) sunlit.min[axis] -= SUNLIT;
  else sunlit.max[axis] += SUNLIT;
  const corners = [[box.min[across], box.min.y], [box.max[across], box.min.y], [box.max[across], box.max.y], [box.min[across], box.max.y]].map(([along, y]) => {
    const corner = new THREE.Vector3(0, y, 0);
    corner[axis] = at;
    corner[across] = along;
    return corner;
  });
  return { axis, at, side, box, sunlit, corners, middle: box.getCenter(new THREE.Vector3()) };
}

const plane = new THREE.Plane();

/** Whether a straight line from `eye`, outside, can pass through the mouth and meet the box. */
function seesThrough({ axis, at, side, corners, middle, box: opening }, eye, box) {
  if (opening.distanceToPoint(eye) < CLOSE) return true;
  // From above or behind, only the back of the opening could be seen.
  if ((eye[axis] - at) * side <= 0) return false;
  for (let i = 0; i < 4; i++) {
    plane.setFromCoplanarPoints(eye, corners[i], corners[(i + 1) % 4]);
    if (plane.distanceToPoint(middle) < 0) plane.negate();
    const { normal } = plane;
    // The corner of the box that lies farthest inwards.
    const farthest = normal.x * (normal.x > 0 ? box.max.x : box.min.x) + normal.y * (normal.y > 0 ? box.max.y : box.min.y) + normal.z * (normal.z > 0 ? box.max.z : box.min.z) + plane.constant;
    if (farthest < 0) return false;
  }
  return true;
}

/** Whether something in `box`, inside `hollow`, can be seen. `within` is the hollow that the camera is in, or null. */
export const canSeeInside = (hollow, box, eye, frustum, within) =>
  within === hollow || mouthsOf(hollow).some((mouth) => frustum.intersectsBox(mouth.box) && seesThrough(mouth, eye, box));

/** Whether a camera in `hollow` can see anything that the sun shines on. */
export const canSeeDaylight = (hollow, frustum) => mouthsOf(hollow).some(({ sunlit }) => frustum.intersectsBox(sunlit));
