import { Controls } from './controls/controls.js';
import { Assets } from './core/assets.js';
import { manageLifecycle } from './core/lifecycle.js';
import { createLoop } from './core/loop.js';
import { QUALITY } from './core/quality.js';
import { createRenderer } from './core/renderer.js';
import { openNewestRelease } from './core/updates.js';
import { FOREST_MODELS, createForestScene } from './scenes/forest-scene.js';
import { fadeIn, hideLoading, setLoadingProgress, showError, showNotice } from './ui/screens.js';
import { heightAt } from './world/terrain.js';
import { CROSSINGS } from './world/bridges.js';
import * as village from './world/village-plan.js';
import * as map from './world/world-map.js';
import { createRotateNotice, createSettings } from './ui/settings.js';
import { createStatus } from './ui/status.js';

async function start() {
  if (await openNewestRelease()) return;
  const canvas = document.getElementById('game');
  const { renderer, onResize, setMaxPixelRatio } = createRenderer(canvas);
  const world = createForestScene(await new Assets().load(FOREST_MODELS, setLoadingProgress), { onRescue: fadeIn });
  onResize((width, height) => world.view.resize(width, height));
  const controls = new Controls({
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
  if (location.hash === '#test') globalThis.__game = { ...world, map: { ...map, CROSSINGS }, village, heightAt, renderer, loop, controls };
}

start().catch(showError);
