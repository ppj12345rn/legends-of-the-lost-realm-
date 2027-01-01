import * as THREE from 'three';

/** Ground speed at which each clip's feet stay still on the floor. */
const WALK_STRIDE = 0.77;
const RUN_STRIDE = 3.3;
const FADE = { Idle_A: 0.2, Walking_A: 0.18, Running_A: 0.18, Jump_Start: 0.06, Jump_Idle: 0.14, Jump_Land: 0.07, Interact: 0.12 };
/** Seconds into the clip after which Aeren is only standing again. */
const GESTURE_TIME = 1.1;
/** The jump clip begins with a crouch. Starting after it makes the button feel instant. */
const JUMP_START_AT = 0.27;
/** The landing clip begins in the air. */
const LAND_START_AT = 0.1;
/** The walk and airborne clips place the toes slightly below the floor. */
const FOOT_LIFT = { Walking_A: 0.05 };

/** Aeren's visible model and the choice of animation. */
export class PlayerModel {
  root = new THREE.Group();
  state = 'Idle_A';
  #materials = [];
  #mixer;
  #actions = {};
  #weights = {};
  #jumps = 0;
  #landing = 0;
  #gesture = 0;
  #lift = 0;
  #wasGrounded = true;
  #airTime = 0;

  constructor(aeren, animations) {
    const model = aeren.scene;
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.frustumCulled = false;
      node.material = new THREE.MeshLambertMaterial({ map: node.material.map });
      this.#materials.push(node.material);
    });
    this.root.add(model);
    this.#mixer = new THREE.AnimationMixer(model);
    for (const clip of animations.animations) {
      const action = this.#mixer.clipAction(clip);
      if (['Jump_Start', 'Jump_Land', 'Interact'].includes(clip.name)) {
        action.setLoop(THREE.LoopOnce);
        action.clampWhenFinished = true;
      }
      this.#actions[clip.name] = action;
      this.#weights[clip.name] = clip.name === this.state ? 1 : 0;
    }
    this.#actions.Idle_A.play();
  }

  /** Reaches out once. Walking or jumping ends it, so it never holds Aeren back. */
  reach() {
    this.#gesture = GESTURE_TIME;
  }

  /** Colors the whole model, for the light in caves. */
  setLight(color) {
    for (const material of this.#materials) material.color.copy(color);
  }

  update(step, body) {
    const next = this.#choose(step, body);
    if (next !== this.state) this.#play(next);
    if (next === 'Walking_A') this.#actions.Walking_A.timeScale = THREE.MathUtils.clamp(body.speed / WALK_STRIDE, 0.7, 2);
    if (next === 'Running_A') this.#actions.Running_A.timeScale = THREE.MathUtils.clamp(body.speed / RUN_STRIDE, 0.8, 1.6);
    this.#lift = THREE.MathUtils.damp(this.#lift, FOOT_LIFT[next] ?? 0, 12, step);
    this.#blend(step);
    this.#mixer.update(step);
  }

  /** Places the model between two physics steps for smooth motion. */
  place(body, blend) {
    this.root.position.lerpVectors(body.previous, body.position, blend);
    this.root.position.y += this.#lift;
    this.root.rotation.y = body.facing;
  }

  #choose(step, body) {
    const landed = body.grounded && !this.#wasGrounded;
    const fellFor = this.#airTime;
    this.#wasGrounded = body.grounded;
    this.#airTime = body.airTime;
    this.#landing -= step;
    this.#gesture -= step;
    if (!body.grounded || body.speed > 0.25) this.#gesture = 0;

    if (body.jumps !== this.#jumps) {
      this.#jumps = body.jumps;
      this.#landing = 0;
      return 'Jump_Start';
    }
    if (!body.grounded) {
      if (this.state === 'Jump_Start' && this.#actions.Jump_Start.isRunning()) return 'Jump_Start';
      // Short drops, such as the edge of a stone, keep the walking or running clip.
      return body.airTime > 0.12 || this.state.startsWith('Jump') ? 'Jump_Idle' : this.state;
    }
    if (landed && fellFor > 0.2 && body.speed < 1) this.#landing = 0.38;
    if (body.speed > 0.25) this.#landing = 0;
    if (this.#landing > 0) return 'Jump_Land';
    if (this.#gesture > 0) return 'Interact';
    if (body.speed < 0.15) return 'Idle_A';
    // Two limits keep the clip from flickering near the change of speed.
    const runFrom = this.state === 'Running_A' ? 2.3 : 2.7;
    return body.speed > runFrom ? 'Running_A' : 'Walking_A';
  }

  #play(name) {
    const from = this.#actions[this.state];
    const to = this.#actions[name];
    // A looping clip that is still fading out just fades back in from where it is.
    const restart = to.loop === THREE.LoopOnce || this.#weights[name] === 0;
    if (restart) {
      to.reset();
      const swap = [this.state, name].every((clip) => clip === 'Walking_A' || clip === 'Running_A');
      if (swap) to.time = (from.time / from.getClip().duration) * to.getClip().duration;
      if (name === 'Jump_Start') to.time = JUMP_START_AT;
      if (name === 'Jump_Land') to.time = LAND_START_AT;
      to.play();
    }
    this.state = name;
  }

  /** Moves every clip's share towards the current state. The shares always add up to 1. */
  #blend(step) {
    const weights = this.#weights;
    const gain = Math.min(step / FADE[this.state], 1 - weights[this.state]);
    const others = 1 - weights[this.state];
    for (const [name, action] of Object.entries(this.#actions)) {
      if (name === this.state) weights[name] += gain;
      else if (others > 0) weights[name] *= 1 - gain / others;
      if (weights[name] < 1e-4) weights[name] = 0;
      action.setEffectiveWeight(weights[name]);
    }
  }
}
