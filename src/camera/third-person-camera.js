import * as THREE from 'three';
import { heightAt, waterAt } from '../world/terrain.js';

const TARGET_HEIGHT = 1.5;
const MIN_PITCH = -0.3;
const MAX_PITCH = 1.25;
const MIN_DISTANCE = 2.6;
const MAX_DISTANCE = 10;
const GROUND_GAP = 0.35;
/** Space kept in front of an obstacle, so the picture never cuts into it. */
const WALL_GAP = 0.35;
const NEAR = 0.1;

/** Orbits the player, follows smoothly and moves in front of obstacles. */
export class ThirdPersonCamera {
  camera = new THREE.PerspectiveCamera(50, 1, NEAR, 120);
  yaw = Math.PI;
  pitch = 0.32;
  distance = 6;
  #collision;
  #shownDistance = 6;
  #wantedDistance = 6;
  #target = new THREE.Vector3();
  #direction = new THREE.Vector3();
  #from = new THREE.Vector3();
  #to = new THREE.Vector3();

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
    target.x = THREE.MathUtils.damp(target.x, player.x, 16, elapsed);
    target.z = THREE.MathUtils.damp(target.z, player.z, 16, elapsed);
    target.y = THREE.MathUtils.damp(target.y, player.y + TARGET_HEIGHT, 9, elapsed);

    this.distance = THREE.MathUtils.damp(this.distance, this.#wantedDistance, 14, elapsed);
    const flat = Math.cos(this.pitch);
    const direction = this.#direction.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch), Math.cos(this.yaw) * flat);
    const free = this.#freeDistance(target, direction, this.distance);
    // Moves in at once, so nothing blocks the view, and eases back out.
    this.#shownDistance = free < this.#shownDistance ? free : THREE.MathUtils.damp(this.#shownDistance, free, 5, elapsed);

    const { camera } = this;
    camera.position.copy(target).addScaledVector(direction, this.#shownDistance);
    const { x, z } = camera.position;
    camera.position.y = Math.max(camera.position.y, Math.max(heightAt(x, z), waterAt(x, z)) + GROUND_GAP);
    camera.lookAt(target);
  }

  /** Shown distance to the player, used to hide the model when it would fill the screen. */
  get shownDistance() {
    return this.#shownDistance;
  }

  /** Checks the middle and the sides of the view. */
  #freeDistance(target, direction, distance) {
    let free = 1;
    const reach = distance + WALL_GAP;
    const sideX = Math.cos(this.yaw) * 0.25;
    const sideZ = -Math.sin(this.yaw) * 0.25;
    for (const side of [0, -1, 1]) {
      this.#from.set(target.x + sideX * side, target.y, target.z + sideZ * side);
      this.#to.copy(this.#from).addScaledVector(direction, reach);
      free = Math.min(free, this.#collision.clearFraction(this.#from, this.#to));
    }
    return Math.max(Math.min(free * reach - WALL_GAP, distance), 0.4);
  }
}
