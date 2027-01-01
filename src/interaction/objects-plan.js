// Everything Aeren can use, and every word shown for it. Plain lists, so places and texts are easy to change.

/** Words on the Action button. */
export const LABELS = { read: 'อ่าน', close: 'ปิด' };

/** [x, z, the direction its front faces, title, text]. */
export const SIGNS = [
  { id: 'sign-west', x: -32, z: 8, turn: Math.PI / 2, title: 'ทางแยกตะวันตก', text: 'ซ้าย: หมู่บ้าน Willowbrook\nขวา: ถ้ำป่า' },
  { id: 'sign-east', x: 27, z: -17.5, turn: -Math.PI / 2, title: 'ทางแยกตะวันออก', text: 'ซ้าย: จุดชมวิวและน้ำตก\nขวา: สะพานหินและซากโบราณ' },
  { id: 'sign-ruins', x: 75, z: 10.5, turn: -1.03, title: 'ซากโบราณ', text: 'ประตูเปิดด้วยคันโยกข้างทาง' },
  { id: 'sign-cave', x: -81.8, z: -67.5, turn: 0.4, title: 'ถ้ำป่า', text: 'ข้างในมืด เดินตามแสงคบไฟ' },
  { id: 'sign-village', x: -65.8, z: 64.3, turn: 2.5, title: 'Willowbrook', text: 'ยินดีต้อนรับ นักเดินทาง' },
];
