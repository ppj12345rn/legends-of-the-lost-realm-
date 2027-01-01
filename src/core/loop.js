const STEP = 1 / 60;
const MAX_FRAME = 0.1;

/**
 * Runs game logic at a fixed 60 steps per second and draws once per screen frame.
 * Long gaps, such as returning from the background, are cut to MAX_FRAME.
 */
export function createLoop({ update, render, timeScale = 1 }) {
  let request = 0;
  let previous = 0;
  let accumulator = 0;

  function frame(now) {
    request = requestAnimationFrame(frame);
    const elapsed = Math.min((now - previous) / 1000, MAX_FRAME);
    previous = now;
    accumulator += elapsed * timeScale;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    render(accumulator / STEP, elapsed);
  }

  return {
    start() {
      if (request) return;
      previous = performance.now();
      accumulator = 0;
      request = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(request);
      request = 0;
    },
  };
}
