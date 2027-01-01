const byId = (id) => document.getElementById(id);

export function setLoadingProgress(fraction) {
  byId('loading-fill').style.transform = `scaleX(${fraction})`;
  byId('loading-text').textContent = `Loading… ${Math.round(fraction * 100)}%`;
}

export function hideLoading() {
  byId('loading').hidden = true;
}

/** Covers the jump back to safe ground. */
export function fadeIn() {
  byId('fade').getAnimations().forEach((animation) => animation.cancel());
  byId('fade').animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
}

export function showNotice(text) {
  byId('notice').textContent = text;
  byId('notice').hidden = !text;
}

export function showError(error) {
  console.error(error);
  hideLoading();
  byId('error-text').textContent = error?.message || String(error);
  byId('error-reload').onclick = () => location.reload();
  byId('error').hidden = false;
}
