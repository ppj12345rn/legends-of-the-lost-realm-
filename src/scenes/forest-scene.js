import * as THREE from 'three';
import { ThirdPersonCamera } from '../camera/third-person-camera.js';
import { PlayerBody } from '../player/player-body.js';
import { PlayerModel } from '../player/player-model.js';
import { Collision } from '../world/collision.js';
import { createBridges } from '../world/bridges.js';
import { createEnvironment } from '../world/environment.js';
import { ModelKit } from '../world/model-kit.js';
import { Village } from '../world/village.js';
import { Water } from '../world/water.js';
import { WorldStream } from '../world/world-stream.js';

export const FOREST_MODELS = ['aeren', 'aeren-animations', 'forest', 'forest-light', 'riverside', 'village', 'village-light'];
/** Closer than this, Aeren would fill the screen. */
const HIDE_PLAYER_DISTANCE = 1.1;

/** Emerald Forest with Aeren in it. */
export function createForestScene([aeren, animations, forest, lightForest, riverside, villageModels, lightVillage], { onRescue }) {
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene);
  const collision = new Collision();
  const kit = new ModelKit(riverside);
  const village = new Village(new ModelKit(villageModels), new ModelKit(lightVillage), kit.material('building_bridge_A'));
  const stream = new WorldStream(forest, lightForest, village, collision);
  const bridges = createBridges(kit);
  collision.add('bridges', bridges.solids);
  const water = new Water(kit);
  scene.add(stream.group, village.group, water.group, ...bridges.meshes);
  const body = new PlayerBody(collision);
  const model = new PlayerModel(aeren, animations);
  scene.add(model.root);
  const view = new ThirdPersonCamera(collision, body.position);
  const direction = { x: 0, z: 0 };
  let rescues = 0;
  let viewDistance = 0;

  return {
    scene,
    view,
    body,
    model,
    collision,
    stream,
    villageMaterial: village.material,
    setQuality({ shadowSize, grass, view: distance }) {
      environment.setShadowSize(shadowSize);
      viewDistance = distance;
      environment.setView(distance);
      stream.setView(distance, grass);
      stream.settle(body.position);
    },
    update(step, { right, forward }) {
      view.toWorld(right, forward, direction);
      body.update(step, direction.x, direction.z);
      model.update(step, body);
      if (body.rescues === rescues) return;
      rescues = body.rescues;
      stream.settle(body.position);
      view.snap(body.position);
      onRescue();
    },
    beforeRender(blend, elapsed) {
      stream.update(body.position);
      model.place(body, blend);
      view.update(elapsed, model.root.position);
      model.root.visible = view.shownDistance > HIDE_PLAYER_DISTANCE;
      water.update(elapsed, body, viewDistance);
      village.update(elapsed, body.position, viewDistance);
      environment.follow(model.root.position);
    },
  };
}
