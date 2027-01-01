// Everything Aeren can use, and every word shown for it. Plain lists, so places and texts are easy to change.

/** Words on the Action button. */
export const LABELS = { read: 'อ่าน', close: 'ปิด', open: 'เปิด', pull: 'ดึง', light: 'จุดไฟ', douse: 'ดับไฟ', wake: 'ปลุกพลัง' };

/** Short notes after something was used. */
export const NOTES = {
  gate: 'ประตูซากโบราณกำลังเปิด',
  chest: 'หีบเต็มไปด้วยเหรียญโบราณ\n(ยังเก็บไม่ได้ในตอนนี้)',
};

/** `turn` is the direction the front faces. */
export const SIGNS = [
  { id: 'sign-west', x: -32, z: 8, turn: Math.PI / 2, title: 'ทางแยกตะวันตก', text: 'ซ้าย: หมู่บ้าน Willowbrook\nขวา: ถ้ำป่า' },
  { id: 'sign-east', x: 27, z: -17.5, turn: -Math.PI / 2, title: 'ทางแยกตะวันออก', text: 'ซ้าย: จุดชมวิวและน้ำตก\nขวา: สะพานหินและซากโบราณ' },
  { id: 'sign-ruins', x: 75, z: 10.5, turn: -1.03, title: 'ซากโบราณ', text: 'ประตูเปิดด้วยคันโยกข้างทาง' },
  { id: 'sign-cave', x: -81.8, z: -67.5, turn: 0.4, title: 'ถ้ำป่า', text: 'ข้างในมืด เดินตามแสงคบไฟ' },
  { id: 'sign-village', x: -65.8, z: 64.3, turn: 2.5, title: 'Willowbrook', text: 'ยินดีต้อนรับ นักเดินทาง' },
];

/** One in each hidden place. `turn` is the direction the front faces, `shine` the strength of the light inside. */
export const CHESTS = [
  { id: 'chest-cave', model: 'chest', hollow: 'cave', x: -92, z: -97.7, turn: -0.21, shine: 0.9 },
  { id: 'chest-falls', model: 'chest', hollow: 'falls', x: 60.5, z: -119, turn: 0.2, shine: 0.9 },
  { id: 'chest-cellar', model: 'chest_gold', hollow: 'cellar', x: 95.8, z: 12.2, turn: 0, shine: 1.25 },
];

/** The opening in the west wall of the ruins, and the lever beside the road in front of it. */
export const GATE = { x: 83, z: 19, height: 4.2 };
export const LEVER = { x: 80.8, z: 22.8 };

/** The old column in the middle of the courtyard carries the Aether crystal. */
export const ALTAR = { x: 92, y: 4.2, z: 25 };

/** Around the altar in the courtyard of the ruins. */
export const TORCHES = [
  { id: 'torch-1', x: 89.1, z: 22.1 },
  { id: 'torch-2', x: 94.9, z: 22.1 },
  { id: 'torch-3', x: 89.1, z: 27.9 },
  { id: 'torch-4', x: 94.9, z: 27.9 },
];
