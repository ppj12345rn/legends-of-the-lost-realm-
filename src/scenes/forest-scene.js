import * as THREE from 'three';
import { ThirdPersonCamera } from '../camera/third-person-camera.js';
import { PlayerBody } from '../player/player-body.js';
import { PlayerModel } from '../player/player-model.js';
import { Collision } from '../world/collision.js';
import { createEnvironment } from '../world/environment.js';
import { createProps } from '../world/props.js';
import { createTerrain } from '../world/terrain.js';

export const FOREST_MODELS = ['aeren', 'aeren-animations', 'forest'];
/** Closer than this, Aeren would fill the screen. */
const HIDE_PLAYER_DISTANCE = 1.1;

/** The Phase 1 clearing with Aeren in it. */
export function createForestScene([aeren, animations, forest]) {
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene);
  const { group, grass, solids } = createProps(forest);
  scene.add(createTerrain(), group);

  const collision = new Collision(solids);
  const body = new PlayerBody(collision);
  const model = new PlayerModel(aeren, animations);
  scene.add(model.root);
  const view = new ThirdPersonCamera(collision, body.position);
  const direction = { x: 0, z: 0 };

  return {
    scene,
    view,
    body,
    model,
    collision,
    setQuality({ shadowSize, grass: showGrass }) {
      environment.setShadowSize(shadowSize);
      grass.visible = showGrass;
    },
    update(step, { right, forward }) {
      view.toWorld(right, forward, direction);
      body.update(step, direction.x, direction.z);
      model.update(step, body);
    },
    beforeRender(blend, elapsed) {
      model.place(body, blend);
      view.update(elapsed, model.root.position);
      model.root.visible = view.shownDistance > HIDE_PLAYER_DISTANCE;
      environment.follow(model.root.position);
    },
  };
}
