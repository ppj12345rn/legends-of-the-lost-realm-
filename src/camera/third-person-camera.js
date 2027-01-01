import * as THREE from 'three';
import { SITES } from '../world/sites-plan.js';
import { ceilingOver, heightAt, waterAt } from '../world/terrain.js';

const TARGET_HEIGHT = 1.5;
const MIN_PITCH = -0.3;
const MAX_PITCH = 1.25;
const MIN_DISTANCE = 2.6;
const MAX_DISTANCE = 10;
const GROUND_GAP = 0.35;
/** Space kept in front of an obstacle, so the picture never cuts into it. */
const WALL_GAP = 0.35;
const NEAR = 0.1;
/** In caves the camera comes closer, little by little, before the walls would push it. */
const CAVE_DISTANCE = 4.6;
/** Space between the camera and a ceiling. */
const CEILING_GAP = 0.3;
/** Around caves and ruins the camera looks this many seconds ahead, so it starts to move in before something blocks it. */
const LOOK_AHEAD = [0.12, 0.24, 0.36, 0.48];
/** How far outside such a place the looking ahead begins. */
const SITE_MARGIN = 12;
/** Fastest turn, in radians per second, that is carried on when looking ahead. */
const MAX_TURN = 5;
/** Speed, in units per second, at which the camera moves in for something it will meet. */
const MOVE_IN = 7;

/** Orbits the player, follows smoothly and moves in front of obstacles. */
export class ThirdPersonCamera {
  camera = new THREE.PerspectiveCamera(50, 1, NEAR, 120);
  yaw = Math.PI;
  pitch = 0.32;
  distance = 6;
  /** How far inside a cave the player is, 0 to 1. */
  indoors = 0;
  #collision;
  #shownDistance = 6;
  #wantedDistance = 6;
  #target = new THREE.Vector3();
  #direction = new THREE.Vector3();
  #from = new THREE.Vector3();
  #to = new THREE.Vector3();
  #last = new THREE.Vector3();
  #lastYaw = Math.PI;
  #ahead = new THREE.Vector3();
  #aheadDirection = new THREE.Vector3();

  constructor(collision, start) {
    this.#collision = collision;
    this.#target.copy(start);
    this.#target.y += TARGET_HEIGHT;
  }

  /** Jumps to the player at once, after being moved a long way. */
  snap(player) {
    this.#target.set(player.x, player.y + TARGET_HEIGHT, player.z);
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  rotate(yaw, pitch) {
    this.yaw -= yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, MIN_PITCH, MAX_PITCH);
  }

  zoom(factor) {
    this.#wantedDistance = THREE.MathUtils.clamp(this.#wantedDistance * factor, MIN_DISTANCE, MAX_DISTANCE);
  }

  get #goal() {
    const limit = THREE.MathUtils.lerp(MAX_DISTANCE, CAVE_DISTANCE, this.indoors);
    return Math.min(this.#wantedDistance, limit);
  }

  /** Turns a joystick direction (right, forward) into a world direction. */
  toWorld(right, forward, target) {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    target.x = right * cos - forward * sin;
    target.z = -right * sin - forward * cos;
    return target;
  }

  update(elapsed, player) {
    const target = this.#target;
    this.#last.copy(target);
    target.x = THREE.MathUtils.damp(target.x, player.x, 16, elapsed);
    target.z = THREE.MathUtils.damp(target.z, player.z, 16, elapsed);
    target.y = THREE.MathUtils.damp(target.y, player.y + TARGET_HEIGHT, 9, elapsed);

    this.distance = THREE.MathUtils.damp(this.distance, this.#goal, 14 - 10 * this.indoors, elapsed);
    const flat = Math.cos(this.pitch);
    const direction = this.#direction.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch), Math.cos(this.yaw) * flat);
    const free = this.#freeDistance(target, direction, this.distance);
    // Under the sky it moves in at once, so nothing blocks the view. In caves that would jolt, so it glides in quickly.
    const soon = Math.min(free, this.#distanceAhead(target, direction, elapsed));
    this.#lastYaw = this.yaw;
    this.#shownDistance = THREE.MathUtils.damp(this.#shownDistance, soon, soon < this.#shownDistance ? 15 : 5, elapsed);
    if (free < this.#shownDistance) this.#shownDistance = THREE.MathUtils.damp(this.#shownDistance, free, THREE.MathUtils.lerp(90, 20, this.indoors), elapsed);
    // Loose things may cross the view for a moment in caves, but solid rock never does.
    if (this.#shownDistance > free) this.#shownDistance = this.indoors ? Math.min(this.#shownDistance, this.#freeDistance(target, direction, this.distance, true)) : free;

    const { camera } = this;
    camera.position.copy(target).addScaledVector(direction, this.#shownDistance);
    if (this.indoors || ceilingOver(target.x, target.z, target.y) < Infinity) {
      // In a tight corner even the shortest distance can end in the rock.
      while (this.#shownDistance > 0.05 && touchesRock(camera.position)) {
        this.#shownDistance *= 0.7;
        camera.position.copy(target).addScaledVector(direction, this.#shownDistance);
      }
      camera.lookAt(target);
      return;
    }
    const { x, y, z } = camera.position;
    camera.position.y = Math.max(y, Math.max(heightAt(x, z, y), waterAt(x, z)) + GROUND_GAP);
    camera.lookAt(target);
  }

  /** Shown distance to the player, used to hide the model when it would fill the screen. */
  get shownDistance() {
    return this.#shownDistance;
  }

  /** Room for the camera where the player will be in a moment. Only looked up around caves and ruins; elsewhere there is no limit. */
  #distanceAhead(target, direction, elapsed) {
    if (!elapsed || !SITES.some(({ center: [x, z], radius }) => Math.hypot(target.x - x, target.z - z) < radius + SITE_MARGIN)) return Infinity;
    const turn = THREE.MathUtils.clamp((this.yaw - this.#lastYaw) / elapsed, -MAX_TURN, MAX_TURN);
    const flat = Math.cos(this.pitch);
    let free = Infinity;
    for (const seconds of LOOK_AHEAD) {
      const yaw = this.yaw + turn * seconds;
      const ahead = this.#ahead.copy(target).addScaledVector(this.#last, -1).multiplyScalar(seconds / elapsed).add(target);
      // Aeren cannot walk through things, so what would be seen from behind them does not matter.
      if (this.#collision.clearFraction(target, ahead) < 1) break;
      free = Math.min(free, this.#freeDistance(ahead, this.#aheadDirection.set(Math.sin(yaw) * flat, direction.y, Math.cos(yaw) * flat), this.distance) + MOVE_IN * (seconds - LOOK_AHEAD[0]));
    }
    return free;
  }

  /** Checks the middle and the sides of the view. */
  #freeDistance(target, direction, distance, rockOnly = false) {
    let free = 1;
    const reach = distance + WALL_GAP;
    const sideX = Math.cos(this.yaw) * 0.25;
    const sideZ = -Math.sin(this.yaw) * 0.25;
    for (const side of [0, -1, 1]) {
      this.#from.set(target.x + sideX * side, target.y, target.z + sideZ * side);
      this.#to.copy(this.#from).addScaledVector(direction, reach);
      free = Math.min(free, this.#collision.clearFraction(this.#from, this.#to, rockOnly));
    }
    return Math.max(Math.min(free * reach - WALL_GAP, distance), 0.4);
  }
}

/** True when the picture would cut into the floor, a wall or the ceiling of a cave. */
function touchesRock({ x, y, z }) {
  for (const [dx, dz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) {
    if (y < heightAt(x + dx, z + dz, y + CEILING_GAP / 2) + 0.12) return true;
  }
  return false;
}
