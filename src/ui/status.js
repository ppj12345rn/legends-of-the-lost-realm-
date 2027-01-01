/** Shown on screen, so that it is clear which version is running. Change it with every release. */
const RELEASE = 'Phase 2.4.1';

/** Small technical readout for testing performance on a real phone. */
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
      RELEASE,
      `${Math.round(frames / time)} FPS`,
      `${calls} draws`,
      `${Math.round(triangles / 1000)}k triangles`,
      __BUILD_ID__,
    ].join('  ');
    frames = 0;
    time = 0;
  };
}
