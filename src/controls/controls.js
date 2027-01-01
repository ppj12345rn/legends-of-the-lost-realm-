import { ActionButton } from './action-button.js';

const STICK_RADIUS = 56;
const DEAD_ZONE = 0.14;
/** Share of the screen width that belongs to the joystick. */
const STICK_SIDE = 0.42;
const TURN_PER_PIXEL = 0.0062;
const KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/**
 * Touch input. Every finger keeps the job it got when it landed: joystick, camera,
 * Jump or Action. Two camera fingers pinch to zoom. Keys and a mouse work for testing.
 */
export class Controls {
  #layer = document.getElementById('touch');
  #base = document.getElementById('stick');
  #knob = document.getElementById('stick-knob');
  #jump = document.getElementById('jump');
  #stick = null;
  #view = new Map();
  #jumpPointer = null;
  #keys = new Set();
  #move = { right: 0, forward: 0 };
  #on;
  /** The Action button. `show()` tells it what it is for. */
  action;
  /** Camera turning speed. 1 is normal. */
  sensitivity = 1;

  constructor(handlers) {
    this.#on = handlers;
    this.action = new ActionButton(handlers.action);
    const layer = this.#layer;
    layer.addEventListener('pointerdown', (event) => this.#down(event));
    layer.addEventListener('pointermove', (event) => this.#moved(event));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      layer.addEventListener(type, (event) => this.#up(event.pointerId));
    }
    layer.addEventListener('wheel', (event) => this.#on.zoom(Math.exp(event.deltaY * 0.001)), { passive: true });

    this.#jump.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      this.#jumpPointer = event.pointerId;
      this.#jump.setPointerCapture(event.pointerId);
      this.#jump.classList.add('pressed');
      this.#on.jump();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.#jump.addEventListener(type, (event) => event.pointerId === this.#jumpPointer && this.#releaseJump());
    }

    addEventListener('keydown', (event) => {
      if (event.code === 'Space' && !event.repeat) this.#on.jump();
      if (event.code === 'KeyE' && !event.repeat) this.action.press();
      if (event.code in KEYS || event.code === 'Space') event.preventDefault();
      if (event.code in KEYS) this.#keys.add(event.code);
    });
    addEventListener('keyup', (event) => this.#keys.delete(event.code));

    this.#blockBrowserGestures();
    const release = () => this.releaseAll();
    addEventListener('blur', release);
    addEventListener('pagehide', release);
    document.addEventListener('visibilitychange', release);
    matchMedia('(orientation: portrait)').addEventListener('change', release);
  }

  /** Joystick or key direction. The length is how far it is pushed, 0 to 1. */
  get move() {
    if (this.#stick || !this.#keys.size) return this.#move;
    let [right, forward] = [0, 0];
    for (const key of this.#keys) {
      right += KEYS[key][0];
      forward += KEYS[key][1];
    }
    const length = Math.hypot(right, forward) || 1;
    return { right: right / length, forward: forward / length };
  }

  releaseAll() {
    this.#releaseStick();
    this.#releaseJump();
    this.action.release();
    this.#view.clear();
    this.#keys.clear();
  }

  #down(event) {
    // Keeps later moves coming here even if the finger slides over the Jump button.
    this.#layer.setPointerCapture(event.pointerId);
    const { left, width, top, height } = this.#layer.getBoundingClientRect();
    const isStick = event.pointerType !== 'mouse' && event.clientX - left < width * STICK_SIDE;
    if (isStick) {
      if (this.#stick) return;
      const margin = STICK_RADIUS + 10;
      const x = Math.min(Math.max(event.clientX - left, margin), width - margin);
      const y = Math.min(Math.max(event.clientY - top, margin), height - margin);
      this.#stick = { id: event.pointerId, x: x + left, y: y + top };
      this.#base.style.left = `${x}px`;
      this.#base.style.top = `${y}px`;
      this.#base.classList.add('active');
      this.#pushStick(event.clientX, event.clientY);
    } else if (this.#view.size < 2) {
      this.#view.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  }

  #moved(event) {
    if (event.pointerId === this.#stick?.id) {
      this.#pushStick(event.clientX, event.clientY);
      return;
    }
    const finger = this.#view.get(event.pointerId);
    if (!finger) return;
    const before = this.#spread();
    const dx = event.clientX - finger.x;
    const dy = event.clientY - finger.y;
    finger.x = event.clientX;
    finger.y = event.clientY;
    if (this.#view.size === 2) {
      const after = this.#spread();
      if (before > 0 && after > 0) this.#on.zoom(before / after);
    } else {
      const turn = TURN_PER_PIXEL * this.sensitivity;
      this.#on.rotate(dx * turn, dy * turn);
    }
  }

  #up(id) {
    if (id === this.#stick?.id) this.#releaseStick();
    this.#view.delete(id);
  }

  #spread() {
    if (this.#view.size < 2) return 0;
    const [a, b] = this.#view.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  #pushStick(clientX, clientY) {
    let x = (clientX - this.#stick.x) / STICK_RADIUS;
    let y = (clientY - this.#stick.y) / STICK_RADIUS;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    this.#knob.style.transform = `translate(${x * STICK_RADIUS}px, ${y * STICK_RADIUS}px)`;
    const push = Math.min(length, 1);
    const strength = push < DEAD_ZONE ? 0 : (push - DEAD_ZONE) / (1 - DEAD_ZONE) / push;
    this.#move = { right: x * strength, forward: -y * strength };
  }

  #releaseStick() {
    this.#stick = null;
    this.#move = { right: 0, forward: 0 };
    this.#base.classList.remove('active');
    this.#base.style.left = '';
    this.#base.style.top = '';
    this.#knob.style.transform = '';
  }

  #releaseJump() {
    this.#jumpPointer = null;
    this.#jump.classList.remove('pressed');
  }

  #blockBrowserGestures() {
    const stop = (event) => event.cancelable && event.preventDefault();
    // Buttons such as Reload still need their normal taps.
    const stopOnGame = (event) => event.target.closest('#touch, #jump, #action, #game') && stop(event);
    for (const type of ['touchstart', 'touchmove', 'touchend']) document.addEventListener(type, stopOnGame, { passive: false });
    for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart', 'dragstart']) {
      document.addEventListener(type, stop, { passive: false });
    }
  }
}
