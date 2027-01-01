import { Assets } from './core/assets.js';
import { createLoop } from './core/loop.js';
import { createRenderer } from './core/renderer.js';
import { SETUP_MODELS, createSetupScene } from './scenes/setup-scene.js';
import { hideLoading, setLoadingProgress, showError } from './ui/screens.js';
import { createStatus } from './ui/status.js';

async function start() {
  const { renderer, onResize } = createRenderer(document.getElementById('game'));
  const view = createSetupScene(await new Assets().load(SETUP_MODELS, setLoadingProgress));
  onResize(view.resize);
  const updateStatus = createStatus(renderer);

  createLoop({
    update: view.update,
    render(_blend, elapsed) {
      renderer.render(view.scene, view.camera);
      updateStatus(elapsed);
    },
  }).start();
  hideLoading();
}

start().catch(showError);
