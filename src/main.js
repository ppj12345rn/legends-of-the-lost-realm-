import { Controls } from './controls/controls.js';
import { Assets } from './core/assets.js';
import { manageLifecycle } from './core/lifecycle.js';
import { createLoop } from './core/loop.js';
import { QUALITY } from './core/quality.js';
import { createRenderer } from './core/renderer.js';
import { openNewestRelease } from './core/updates.js';
import { FOREST_MODELS, createForestScene } from './scenes/forest-scene.js';
import { createMessagePanel } from './ui/message-panel.js';
import { fadeIn, hideLoading, setLoadingProgress, showError, showNotice } from './ui/screens.js';
import * as hollows from './world/hollows.js';
import { layoutFor } from './world/forest-layout.js';
import * as sitesPlan from './world/sites-plan.js';
import * as terrain from './world/terrain.js';
import { CROSSINGS } from './world/bridges.js';
import * as village from './world/village-plan.js';
import * as map from './world/world-map.js';
import { createRotateNotice, createSettings } from './ui/settings.js';
import { createStatus } from './ui/status.js';

async function start() {
  if (await openNewestRelease()) return;
  const canvas = document.getElementById('game');
  const { renderer, onResize, setMaxPixelRatio } = createRenderer(canvas);
  const assets = new Assets();
  const world = createForestScene(await assets.load(FOREST_MODELS, setLoadingProgress), { assets, onRescue: fadeIn, onMessage: createMessagePanel() });
  onResize((width, height) => world.view.resize(width, height));
  const controls = new Controls({
    action: (id) => world.interactions.use(id),
    jump: () => world.body.requestJump(),
    rotate: (yaw, pitch) => world.view.rotate(yaw, pitch),
    zoom: (factor) => world.view.zoom(factor),
  });
  createSettings({
    onOpen: () => controls.releaseAll(),
    onSensitivity: (value) => {
      controls.sensitivity = value;
    },
    onQuality: (level) => {
      setMaxPixelRatio(QUALITY[level].pixelRatio);
      world.setQuality(QUALITY[level]);
      world.prewarm(renderer);
    },
  });
  createRotateNotice();
  const updateStatus = createStatus(renderer);

  // Opening the page with #slow plays everything at quarter speed, to inspect animations.
  const timeScale = location.hash === '#slow' ? 0.25 : 1;
  const loop = createLoop({
    timeScale,
    update: (step) => world.update(step, controls.move),
    render(blend, elapsed) {
      world.beforeRender(blend, elapsed);
      controls.action.show(world.interactions.target);
      renderer.render(world.scene, world.view.camera);
      updateStatus(elapsed);
    },
  });
  manageLifecycle({
    canvas,
    loop,
    onLost: () => showNotice('Restoring graphics…'),
    onRestored: () => showNotice(''),
    onFailed: () => showError(new Error('The phone ran out of graphics memory.')),
  });
  hideLoading();
  document.getElementById('touch').hidden = false;
  document.getElementById('jump').hidden = false;
  // The automated tests read the game state from here.
  if (location.hash === '#test') globalThis.__game = Object.assign(world, { map: { ...map, CROSSINGS }, village, heightAt: terrain.heightAt, renderer, loop, controls, hollows, sitesPlan, terrain, props: (x, z) => JSON.stringify(layoutFor(Math.floor(x / 20), Math.floor(z / 20)).filter((prop) => prop.kind !== 'grass' && Math.hypot(prop.x - x, prop.z - z) < 4)) });
}

start().catch(showError);
