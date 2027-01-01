/** A button that has just appeared under a thumb does not react for this long, in milliseconds. */
const ARM_TIME = 250;

const ICONS = {
  read: 'M4 5.5C7 4.5 9.5 4.8 12 6.3c2.5-1.5 5-1.8 8-.8v13c-3-1-5.5-.7-8 .8-2.5-1.5-5-1.8-8-.8zM12 6.3v13',
  close: 'M6 6l12 12M18 6 6 18',
};

/**
 * The Action button. It is there only while something can be used. It reacts when the thumb is lifted on it, and only
 * if that same thumb was put down on it for the same thing.
 */
export class ActionButton {
  #button = document.getElementById('action');
  #label = document.getElementById('action-label');
  #icon = document.getElementById('action-icon');
  #shown = null;
  #since = 0;
  #press = null;
  #onUse;

  constructor(onUse) {
    this.#onUse = onUse;
    const button = this.#button;
    button.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      if (this.#press || !this.#shown || performance.now() - this.#since < ARM_TIME) return;
      this.#press = { pointer: event.pointerId, id: this.#shown.id };
      button.setPointerCapture(event.pointerId);
      button.classList.add('pressed');
    });
    button.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.#press?.pointer) button.classList.toggle('pressed', this.#isOn(event));
    });
    button.addEventListener('pointerup', (event) => {
      if (event.pointerId !== this.#press?.pointer) return;
      const { id } = this.#press;
      const use = this.#isOn(event) && this.#shown?.id === id;
      this.release();
      if (use) this.#onUse(id);
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, (event) => event.pointerId === this.#press?.pointer && this.release());
    }
  }

  /** `target` is { id, label, icon } or null. */
  show(target) {
    if (target?.id !== this.#shown?.id) {
      this.release();
      this.#since = performance.now();
      this.#button.hidden = !target;
    }
    if (target && (target.label !== this.#shown?.label || target.icon !== this.#shown?.icon)) {
      this.#label.textContent = target.label;
      this.#button.setAttribute('aria-label', target.label);
      this.#icon.setAttribute('d', ICONS[target.icon]);
    }
    this.#shown = target && { id: target.id, label: target.label, icon: target.icon };
  }

  /** For the keyboard. */
  press() {
    if (this.#shown) this.#onUse(this.#shown.id);
  }

  release() {
    this.#press = null;
    this.#button.classList.remove('pressed');
  }

  #isOn({ clientX, clientY }) {
    const { left, top, width, height } = this.#button.getBoundingClientRect();
    return Math.hypot(clientX - left - width / 2, clientY - top - height / 2) <= width / 2 + 10;
  }
}
