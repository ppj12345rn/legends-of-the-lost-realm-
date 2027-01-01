import { REVISION } from 'three';

/** Small technical readout used to confirm the game runs on a real device. */
export function createStatus(renderer) {
  const element = document.getElementById('status');
  element.hidden = false;
  let frames = 0;
  let time = 0;

  return function update(elapsed) {
    frames += 1;
    time += elapsed;
    if (time < 0.5) return;
    const { calls, triangles } = renderer.info.render;
    element.textContent = [
      `Setup test   build ${__BUILD_ID__}   Three.js r${REVISION}`,
      `${Math.round(frames / time)} FPS   ${calls} draws   ${triangles.toLocaleString('en-US')} triangles`,
      `${window.innerWidth} x ${window.innerHeight}   pixel ratio ${renderer.getPixelRatio()}`,
    ].join('\n');
    frames = 0;
    time = 0;
  };
}
