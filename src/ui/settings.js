import { DEFAULT_QUALITY } from '../core/quality.js';

const byId = (id) => document.getElementById(id);

/** Settings panel. Choices last until the page is closed, because saving is a later phase. */
export function createSettings({ onOpen, onSensitivity, onQuality }) {
  const panel = byId('settings');
  const open = byId('settings-open');
  const sensitivity = byId('sensitivity');
  const levels = [...panel.querySelectorAll('[data-quality]')];

  function choose(level) {
    for (const button of levels) button.setAttribute('aria-pressed', String(button.dataset.quality === level));
    onQuality(level);
  }
  function applySensitivity() {
    byId('sensitivity-value').textContent = `${sensitivity.value}%`;
    onSensitivity(sensitivity.value / 100);
  }

  open.hidden = false;
  open.addEventListener('click', () => {
    onOpen();
    panel.hidden = false;
  });
  byId('settings-close').addEventListener('click', () => {
    panel.hidden = true;
  });
  for (const button of levels) button.addEventListener('click', () => choose(button.dataset.quality));
  sensitivity.addEventListener('input', applySensitivity);
  choose(DEFAULT_QUALITY);
  applySensitivity();
}

/** Asks for landscape while the phone is upright. It can be dismissed if rotation is locked. */
export function createRotateNotice() {
  const notice = byId('rotate');
  const upright = matchMedia('(orientation: portrait) and (pointer: coarse)');
  const refresh = () => {
    notice.hidden = !upright.matches;
  };
  upright.addEventListener('change', refresh);
  byId('rotate-skip').addEventListener('click', () => {
    notice.hidden = true;
  });
  refresh();
}
