const RESTORE_TIMEOUT = 5000;

/**
 * Stops the game while the page is hidden and while Safari has taken the
 * graphics memory away, and starts it again when both are back.
 */
export function manageLifecycle({ canvas, loop, onLost, onRestored, onFailed }) {
  let lost = false;
  let timer = 0;
  const refresh = () => (document.hidden || lost ? loop.stop() : loop.start());

  document.addEventListener('visibilitychange', refresh);
  addEventListener('pagehide', () => loop.stop());
  addEventListener('pageshow', refresh);

  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    refresh();
    onLost();
    timer = setTimeout(onFailed, RESTORE_TIMEOUT);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    clearTimeout(timer);
    onRestored();
    refresh();
  });
  refresh();
}
