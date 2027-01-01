import * as THREE from 'three';
import { createGlow } from './glow.js';
import { CHESTS, LABELS, NOTES } from './objects-plan.js';
import { floorAt } from '../world/sites.js';

const OPEN_ANGLE = -1.75;
const OPEN_TIME = 0.9;
/** Aeren's hand needs this long to reach the lid. */
const DELAY = 0.3;
/** Lids and glows are left out from further away than this. */
const SHOWN = 40;
/** The same for someone this far above, such as in the courtyard over the secret room. */
const SHOWN_BELOW = 4.5;

/**
 * Treasure chests in the hidden places. The lower part belongs to the place (see sites-plan.js), only the lid moves.
 * What is inside can be seen, but not taken before there is an inventory.
 */
export class Chests {
  group = new THREE.Group();
  #sites;
  #chests;

  constructor({ sites, collision, interactions, onMessage }) {
    this.group.name = 'Chests';
    this.#sites = sites;
    this.#chests = CHESTS.map(({ id, model, hollow, x, z, turn, shine }) => {
      const y = floorAt(x, z);
      const glow = createGlow('#ffc24a', shine);
      glow.position.set(x, y + 1, z);
      this.group.add(glow);
      const chest = { id, model, hollow, item: [model, x, z, { turn }], shine, glow, lid: null, opened: false, time: 0 };
      interactions.add({
        id, x, y, z,
        size: 0.85,
        front: turn,
        height: 0.9,
        label: LABELS.open,
        icon: 'chest',
        gesture: true,
        enabled: () => !chest.opened,
        act: () => {
          chest.opened = true;
          onMessage({ text: NOTES.chest });
        },
      });
      return chest;
    });
    // A plain box around each chest, closed or open, is all that can be bumped into.
    collision.add('chests', this.#chests.map(({ item: [, x, z, { turn }] }) => ({
      kind: 'tree', geometry: new THREE.BoxGeometry(1.7, 1.3, 1.45).translate(0, 0.65, 0).rotateY(turn).translate(x, floorAt(x, z), z),
    })));
  }

  /** How far a chest is open, 0 to 1. */
  openness(id) {
    return this.#chests.find((chest) => chest.id === id).time / OPEN_TIME;
  }

  update(elapsed, position) {
    for (const chest of this.#chests) {
      const [, x, z] = chest.item;
      const near = Math.hypot(x - position.x, z - position.z) < SHOWN && Math.abs(position.y - chest.glow.position.y) < SHOWN_BELOW;
      if (near && !chest.lid && this.#sites.state === 'ready') {
        chest.lid = this.#sites.movingPart(`${chest.model}_lid`, chest.item, chest.hollow);
        this.group.add(chest.lid);
      }
      if (chest.lid) chest.lid.visible = near;
      if (chest.opened && chest.time < OPEN_TIME) chest.time = Math.min((chest.time || -DELAY) + elapsed, OPEN_TIME) || 1e-6;
      const share = Math.max(chest.time / OPEN_TIME, 0);
      if (chest.lid) chest.lid.rotation.x = OPEN_ANGLE * swing(share);
      chest.glow.visible = near && share > 0;
      // Bright when it opens, then a calm shine.
      chest.glow.material.opacity = chest.shine * (0.45 * share + Math.sin(Math.PI * share) * 0.55);
    }
  }
}

/** Starts heavily, swings a little too far and settles. */
function swing(share) {
  const eased = share * share * (3 - 2 * share);
  return eased + Math.sin(Math.PI * eased) * 0.07 * share;
}
