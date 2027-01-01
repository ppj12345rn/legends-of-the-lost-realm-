import * as THREE from 'three';

/** Creates the WebGL renderer and keeps it matched to the visible screen. */
export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  const listeners = new Set();
  let width = 0;
  let height = 0;
  let maxPixelRatio = 1;

  function resize() {
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
    width = nextWidth;
    height = nextHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(width, height, false);
    for (const listener of listeners) listener(width, height);
  }

  // Safari resizes the page when its bars move and when the phone rotates.
  new ResizeObserver(resize).observe(canvas);
  resize();

  return {
    renderer,
    setMaxPixelRatio(ratio) {
      maxPixelRatio = ratio;
      width = 0;
      resize();
    },
    onResize(listener) {
      listeners.add(listener);
      if (width) listener(width, height);
      return () => listeners.delete(listener);
    },
  };
}
