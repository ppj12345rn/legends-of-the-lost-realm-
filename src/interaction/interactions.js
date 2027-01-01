import * as THREE from 'three';

/** Aeren must face a thing within this angle. Once it is chosen, a wider angle keeps it, so the button does not flicker. */
const FACING = Math.cos(THREE.MathUtils.degToRad(65));
const FACING_KEPT = Math.cos(THREE.MathUtils.degToRad(85));
const REACH_KEPT = 0.35;
/** Another thing takes over only when it is clearly the better choice. */
const SWITCH = 0.35;
/** Things on another floor are out of reach. */
const SAME_FLOOR = 1.6;
/** Small steps and edges do not count as being in the air. */
const AIR_TIME = 0.15;
const CHEST_HEIGHT = 1.3;
/** Seconds between two uses. */
const PAUSE = 0.5;

/**
 * Knows everything that can be used and picks the one the Action button is for.
 * A thing is { id, x, y, z, size, reach, label, icon, act, enabled?, gesture? }: `y` is the floor it stands on, `size` how far
 * it extends, `front` the direction it faces, `reach` how close to its edge Aeren must be. `label` and `icon` may be functions.
 */
export class Interactions {
  /** The thing in reach, as { id, label, icon }, or null. */
  target = null;
  uses = 0;
  #things = new Map();
  #collision;
  #body;
  #chosen = null;
  #pause = 0;
  #eye = new THREE.Vector3();
  #goal = new THREE.Vector3();
  #turnTo = null;

  #gesture;

  /** `gesture` makes Aeren reach out, for things that ask for it. */
  constructor(collision, body, gesture = () => {}) {
    this.#gesture = gesture;
    this.#collision = collision;
    this.#body = body;
  }

  add(thing) {
    this.#things.set(thing.id, { size: 0.4, reach: 1.5, height: CHEST_HEIGHT, ...thing });
  }

  get(id) {
    return this.#things.get(id);
  }

  get all() {
    return [...this.#things.values()];
  }

  /** Distance from Aeren to the edge of a thing. */
  distanceTo({ x, z, size }) {
    const { position } = this.#body;
    return Math.max(Math.hypot(x - position.x, z - position.z) - size, 0);
  }

  update(elapsed) {
    this.#pause -= elapsed;
    this.#chosen = this.#choose();
    const thing = this.#chosen;
    const value = (field) => (typeof field === 'function' ? field() : field);
    this.target = thing && { id: thing.id, label: value(thing.label), icon: value(thing.icon), thing };
    this.#turn(elapsed);
  }

  /** Uses a thing. Nothing happens when it is no longer the chosen one. */
  use(id) {
    if (!this.#chosen || this.#chosen.id !== id || this.#pause > 0) return false;
    this.#pause = PAUSE;
    this.uses++;
    const { x, z } = this.#chosen;
    this.#turnTo = { angle: Math.atan2(x - this.#body.position.x, z - this.#body.position.z), left: 0.4 };
    if (this.#chosen.gesture) this.#gesture();
    this.#chosen.act();
    return true;
  }

  #choose() {
    if (this.#body.airTime > AIR_TIME) return null;
    let best = null;
    let bestScore = Infinity;
    for (const thing of this.#things.values()) {
      const kept = thing === this.#chosen;
      const score = this.#score(thing, kept) - (kept ? SWITCH : 0);
      if (score < bestScore && this.#isInSight(thing)) [best, bestScore] = [thing, score];
    }
    return best;
  }

  /** Lower is better, Infinity is out of reach. */
  #score(thing, kept) {
    const { position, facing } = this.#body;
    const [dx, dz] = [thing.x - position.x, thing.z - position.z];
    const distance = this.distanceTo(thing);
    if (distance > thing.reach + (kept ? REACH_KEPT : 0) || Math.abs(thing.y - position.y) > SAME_FLOOR) return Infinity;
    if (thing.enabled && !thing.enabled()) return Infinity;
    const front = (dx * Math.sin(facing) + dz * Math.cos(facing)) / (Math.hypot(dx, dz) || 1);
    if (front < (kept ? FACING_KEPT : FACING)) return Infinity;
    return distance + (1 - front) * 1.5;
  }

  /** False when a wall stands between. What belongs to the thing itself does not count. */
  #isInSight({ x, y, z, size, height }) {
    const { position } = this.#body;
    this.#eye.set(position.x, position.y + CHEST_HEIGHT, position.z);
    this.#goal.set(x, y + height, z);
    const length = this.#eye.distanceTo(this.#goal);
    return this.#collision.clearFraction(this.#eye, this.#goal) * length > length - size - 0.25;
  }

  /** Aeren turns towards what is used, unless the joystick is pushed. */
  #turn(elapsed) {
    if (!this.#turnTo) return;
    this.#turnTo.left -= elapsed;
    const body = this.#body;
    if (body.speed > 0.2 || this.#turnTo.left < 0) {
      this.#turnTo = null;
      return;
    }
    const angle = this.#turnTo.angle - body.facing;
    body.facing += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-14 * elapsed));
  }
}
