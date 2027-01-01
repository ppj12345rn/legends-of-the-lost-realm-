import * as THREE from 'three';
import { ThirdPersonCamera } from '../camera/third-person-camera.js';
import { Altar } from '../interaction/altar.js';
import { Chests } from '../interaction/chests.js';
import { Gate } from '../interaction/gate.js';
import { Interactions } from '../interaction/interactions.js';
import { Signs } from '../interaction/signs.js';
import { Torches } from '../interaction/torches.js';
import { PlayerBody } from '../player/player-body.js';
import { PlayerModel } from '../player/player-model.js';
import { Collision } from '../world/collision.js';
import { createBridges } from '../world/bridges.js';
import { brightnessAt } from '../world/cave-light.js';
import { createEnvironment } from '../world/environment.js';
import { ModelKit } from '../world/model-kit.js';
import { depthInside } from '../world/hollows.js';
import { Props } from '../world/props.js';
import { Sites } from '../world/sites.js';
import { hollowOf } from '../world/terrain.js';
import { prewarm } from '../world/prewarm.js';
import { Village } from '../world/village.js';
import { Water } from '../world/water.js';
import { Work } from '../world/work.js';
import { WorldStream } from '../world/world-stream.js';

export const FOREST_MODELS = ['aeren', 'aeren-animations', 'forest', 'forest-light', 'riverside', 'village', 'village-light'];
/** Fetched later, when the player comes near the caves or the ruins. */
const SITE_MODELS = ['ruins', 'ruins-light'];
/** Closer than this, Aeren would fill the screen. */
const HIDE_PLAYER_DISTANCE = 1.1;
/** Milliseconds per frame for building the world ahead, and when something is missing close by. */
const BUILD_TIME = 1.5;
const URGENT_BUILD_TIME = 3.5;

/** Emerald Forest with Aeren in it. */
export function createForestScene([aeren, animations, forest, lightForest, riverside, villageModels, lightVillage], { assets, onRescue, onMessage }) {
  const scene = new THREE.Scene();
  const environment = createEnvironment(scene);
  const collision = new Collision();
  const kit = new ModelKit(riverside);
  const village = new Village(new ModelKit(villageModels), new ModelKit(lightVillage), kit.material('building_bridge_A'));
  const props = new Props(forest, lightForest);
  const stream = new WorldStream(props, village, collision);
  const bridges = createBridges(kit);
  collision.add('bridges', bridges.solids);
  const sites = new Sites({
    load: async () => {
      const [full, light] = await assets.load(SITE_MODELS);
      return { full: new ModelKit(full), light: new ModelKit(light) };
    },
    forest: (name, light) => props.model(name, light),
    leaves: props.material,
    map: kit.material('floor_wood_large').map,
    collision,
  });
  const water = new Water(kit);
  scene.add(stream.group, village.group, sites.group, water.group, ...bridges.meshes);
  const body = new PlayerBody(collision);
  const interactions = new Interactions(collision, body, () => model.reach());
  const signs = new Signs({ kit, collision, interactions, onMessage });
  const chests = new Chests({ sites, collision, interactions, onMessage });
  const gate = new Gate({ sites, collision, interactions, onMessage });
  const torches = new Torches({ sites, interactions });
  const altar = new Altar({ collision, interactions });
  scene.add(altar.group, signs.group, chests.group, gate.group, torches.group);
  const model = new PlayerModel(aeren, animations);
  scene.add(model.root);
  const view = new ThirdPersonCamera(collision, body.position);
  const direction = { x: 0, z: 0 };
  const work = new Work();
  let sitesFirst = false;
  let rescues = 0;
  let viewDistance = 0;
  let indoors = 0;
  const cave = new THREE.Color();
  // There is no sunlight in a cave to cast a shadow, so a soft round one keeps Aeren's feet on the floor.
  const shade = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20).rotateX(-Math.PI / 2), createShade());
  shade.renderOrder = 1;
  scene.add(shade);
  const light = new THREE.Color(1, 1, 1);
  const DAYLIGHT = new THREE.Color(1, 1, 1);

  /** Fades light, haze and camera distance between the open and a cave. */
  function adapt(elapsed, { x, y, z }) {
    const hollow = hollowOf(x, z, y + 1);
    const goal = hollow ? THREE.MathUtils.smoothstep(depthInside(hollow, x, z), -1, 6) : 0;
    indoors = Math.abs(goal - indoors) < 0.002 ? goal : THREE.MathUtils.damp(indoors, goal, 4, elapsed);
    view.indoors = indoors;
    environment.setIndoors(indoors);
    if (hollow) {
      brightnessAt(hollow, x, y, z, null, cave).addScalar(0.1);
      cave.setRGB(...cave.toArray().map((value) => Math.min(value, 1.1)));
    }
    shade.visible = indoors > 0.05;
    if (shade.visible) {
      shade.position.set(x, collision.groundAt(x, z, y) + 0.04, z);
      shade.material.opacity = indoors * 0.5 * Math.max(1 - (y - shade.position.y) / 2, 0);
    }
    model.setLight(light.copy(DAYLIGHT).lerp(cave, indoors));
  }


  return {
    scene,
    environment,
    view,
    body,
    model,
    collision,
    stream,
    sites,
    work,
    interactions,
    signs,
    chests,
    gate,
    torches,
    altar,
    get indoors() {
      return indoors;
    },
    villageMaterial: village.material,
    setQuality({ shadowSize, grass, view: distance }) {
      environment.setShadowSize(shadowSize);
      viewDistance = distance;
      environment.setView(distance);
      stream.setView(distance, grass);
      sites.setView(distance);
      stream.settle(body.position);
    },
    /** Makes shaders and textures ready. Call after the graphics quality is set. */
    prewarm(renderer) {
      prewarm(renderer, scene, view.camera, [...stream.materials, ...sites.materials]);
    },
    update(step, { right, forward }) {
      view.toWorld(right, forward, direction);
      body.update(step, direction.x, direction.z);
      model.update(step, body);
      if (body.rescues === rescues) return;
      rescues = body.rescues;
      stream.secure(body.position);
      sites.secure(body.position);
      view.snap(body.position);
      onRescue();
    },
    beforeRender(blend, elapsed) {
      // Chunks and places share the time and take turns at going first.
      work.begin(stream.isUrgent ? URGENT_BUILD_TIME : BUILD_TIME);
      sitesFirst = !sitesFirst;
      if (!sitesFirst) stream.update(body.position, work);
      sites.update(elapsed, body.position, view.camera.position, work);
      if (sitesFirst) stream.update(body.position, work);
      signs.update(body.position);
      chests.update(elapsed, body.position);
      gate.update(elapsed, body.position);
      torches.update(elapsed, body.position);
      altar.update(elapsed, body.position);
      interactions.update(elapsed);
      model.place(body, blend);
      adapt(elapsed, model.root.position);
      view.update(elapsed, model.root.position);
      model.root.visible = view.shownDistance > HIDE_PLAYER_DISTANCE;
      water.update(elapsed, body, viewDistance);
      village.update(elapsed, body.position, viewDistance);
      environment.follow(model.root.position);
      environment.updateShadow(view.camera);
    },
  };
}

/** Dark in the middle, clear at the edge. */
function createShade() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const distance = Math.hypot((i % size) - 15.5, Math.floor(i / size) - 15.5) / 15.5;
    data[i * 4 + 3] = 255 * THREE.MathUtils.smoothstep(1 - distance, 0, 0.8);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
}
