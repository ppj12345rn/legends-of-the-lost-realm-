const byId = (id) => document.getElementById(id);

export function setLoadingProgress(fraction) {
  byId('loading-fill').style.transform = `scaleX(${fraction})`;
  byId('loading-text').textContent = `Loading… ${Math.round(fraction * 100)}%`;
}

export function hideLoading() {
  byId('loading').hidden = true;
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
