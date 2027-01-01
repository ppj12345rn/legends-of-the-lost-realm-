import * as THREE from 'three';
import { heightAt, hollowOf, normalAt, waterAt } from '../world/terrain.js';
import { isLost, isSafeSpot, keepInside } from '../world/world-map.js';

export const MOVE = {
  radius: 0.38,
  walkSpeed: 1.5,
  runSpeed: 4.6,
  /** Pushing the joystick past this point runs. */
  runThreshold: 0.72,
  jumpSpeed: 8.2,
  gravity: 21,
  maxFall: 24,
};

const ACCELERATION = 22;
const AIR_ACCELERATION = 9;
const TURN_RATE = 13;
/** Share of the speed lost in knee-deep water. */
const WADING_DRAG = 0.4;
const HEIGHT = 2.2;
/** Steepest walkable slope is about 42 degrees. */
const WALKABLE = Math.cos(THREE.MathUtils.degToRad(42));
/**
 * Furthest push out of an obstacle in one step. It is more than a step of running,
 * so nothing can be entered, yet sliding off a ledge stays smooth.
 */
const MAX_PUSH = 0.14;
const SNAP_DOWN = 0.3;
const COYOTE_TIME = 0.1;
const JUMP_MEMORY = 0.14;

/** Movement and physics of the player. Knows nothing about models or touch. */
export class PlayerBody {
  position = new THREE.Vector3();
  previous = new THREE.Vector3();
  velocity = new THREE.Vector3();
  facing = 0;
  grounded = true;
  airTime = 0;
  jumps = 0;
  /** How often Aeren was brought back to safe ground. */
  rescues = 0;
  /** How deep Aeren stands in water. */
  depth = 0;
  #collision;
  #normal = new THREE.Vector3();
  #safe = new THREE.Vector3();
  #jumpWish = 0;
  #rising = false;
  #sliding = false;

  constructor(collision) {
    this.#collision = collision;
    this.place(0, 0);
  }

  place(x, z) {
    this.position.set(x, heightAt(x, z), z);
    this.previous.copy(this.position);
    this.#safe.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.airTime = 0;
    this.#rising = false;
    this.#jumpWish = 0;
  }

  get speed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  requestJump() {
    this.#jumpWish = JUMP_MEMORY;
  }

  /** `moveX` and `moveZ` are a world direction; their length (0 to 1) is how far the joystick is pushed. */
  update(step, moveX, moveZ) {
    const { position, velocity } = this;
    this.previous.copy(position);
    const push = Math.min(Math.hypot(moveX, moveZ), 1);
    this.depth = Math.max(waterAt(position.x, position.z) - position.y, 0);
    const target = targetSpeed(push) * (1 - WADING_DRAG * Math.min(this.depth / 0.7, 1));
    const goalX = push ? (moveX / push) * target : 0;
    const goalZ = push ? (moveZ / push) * target : 0;
    approach(velocity, goalX, goalZ, (this.grounded ? ACCELERATION : AIR_ACCELERATION) * step);
    if (push) this.facing = turnTowards(this.facing, Math.atan2(moveX, moveZ), 1 - Math.exp(-TURN_RATE * step));

    this.#jumpWish -= step;
    if (this.#jumpWish > 0 && !this.#rising && !this.#sliding && this.airTime < COYOTE_TIME) {
      velocity.y = MOVE.jumpSpeed;
      this.#jumpWish = 0;
      this.#rising = true;
      this.grounded = false;
      this.jumps++;
    }

    this.#slide(step);
    position.x += velocity.x * step;
    position.z += velocity.z * step;
    this.#collision.resolve(position, MOVE.radius, MAX_PUSH, this.previous);
    keepInside(position);
    this.#stopAtRock();
    this.#fall(step);

    // Blocked movement should not keep its speed, or Aeren would run on the spot.
    const movedX = (position.x - this.previous.x) / step;
    const movedZ = (position.z - this.previous.z) / step;
    if (Math.hypot(movedX, movedZ) < this.speed) {
      velocity.x = movedX;
      velocity.z = movedZ;
    }
    this.#recover();
  }

  /** On slopes that are too steep, removes uphill movement and pulls downhill. */
  #slide(step) {
    const { position, velocity } = this;
    this.#sliding = false;
    const ground = heightAt(position.x, position.z, position.y);
    if (position.y > ground + 0.1) return;
    const normal = normalAt(position.x, position.z, this.#normal, position.y);
    if (normal.y >= WALKABLE) return;
    // Jumping again and again must not climb a cliff.
    this.#sliding = true;
    const flat = Math.hypot(normal.x, normal.z);
    const downX = normal.x / flat;
    const downZ = normal.z / flat;
    const along = velocity.x * downX + velocity.z * downZ;
    const wanted = Math.max(along, 2.5);
    const change = along < 0 ? wanted - along : Math.min(wanted - along, 30 * step);
    velocity.x += downX * change;
    velocity.z += downZ * change;
  }

  /** Above and below the mouth of a cave the rock is a sheer face, which cannot be walked onto. */
  #stopAtRock() {
    const { position, previous } = this;
    if (heightAt(position.x, position.z, position.y) - position.y < 0.5) return;
    if (!hollowOf(position.x, position.z, -99)) return;
    position.x = previous.x;
    position.z = previous.z;
  }

  #fall(step) {
    const { position, velocity } = this;
    const ground = this.#collision.groundAt(position.x, position.z, position.y);
    if (this.grounded && position.y - ground <= SNAP_DOWN) {
      position.y = ground;
      velocity.y = 0;
      this.airTime = 0;
      return;
    }
    velocity.y = Math.max(velocity.y - MOVE.gravity * step, -MOVE.maxFall);
    if (velocity.y > 0 && position.y + HEIGHT + velocity.y * step > this.#collision.ceilingAt(position.x, position.z, position.y, MOVE.radius)) velocity.y = 0;
    position.y += velocity.y * step;
    if (velocity.y <= 0) this.#rising = false;
    this.grounded = velocity.y <= 0 && position.y <= ground;
    if (this.grounded) {
      position.y = ground;
      velocity.y = 0;
      this.airTime = 0;
    } else {
      // Rising can bring a ledge within reach of the feet.
      position.y = Math.max(position.y, velocity.y > 0 ? this.#collision.groundAt(position.x, position.z, position.y) : ground);
      this.airTime += step;
    }
  }

  /** Returns to the last safe spot after a fall into the gorge or deep water, or if something ever goes badly wrong. */
  #recover() {
    const { position } = this;
    const valid = Number.isFinite(position.x + position.y + position.z);
    if (valid && position.y > heightAt(position.x, position.z, position.y) - 2 && !isLost(position)) {
      if (this.grounded && isSafeSpot(position.x, position.z)) this.#safe.copy(position);
      return;
    }
    position.copy(this.#safe);
    this.previous.copy(this.#safe);
    this.velocity.set(0, 0, 0);
    this.rescues++;
  }
}

function targetSpeed(push) {
  const { walkSpeed, runSpeed, runThreshold } = MOVE;
  if (push === 0) return 0;
  if (push < runThreshold) return walkSpeed * (0.55 + 0.45 * (push / runThreshold));
  return runSpeed * (0.75 + 0.25 * ((push - runThreshold) / (1 - runThreshold)));
}

function approach(velocity, x, z, amount) {
  const dx = x - velocity.x;
  const dz = z - velocity.z;
  const distance = Math.hypot(dx, dz);
  const share = distance <= amount ? 1 : amount / distance;
  velocity.x += dx * share;
  velocity.z += dz * share;
}

function turnTowards(from, to, share) {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * share;
}
