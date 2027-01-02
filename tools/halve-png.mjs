// Makes a PNG picture half as wide and half as high. Only for 8-bit pictures with four channels, which all textures here are.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Light, not the stored numbers, is averaged. The graphics chip does the same when it makes its smaller copies of a texture. */
const toLight = Float64Array.from({ length: 256 }, (_, i) => (i <= 10.31475 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const fromLight = (value) => Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055));

export function halvePng(data) {
  const { width, height, pixels } = decodePng(data);
  if (width % 2 || height % 2) throw new Error(`${width} x ${height} can't be halved`);
  const [w, h] = [width / 2, height / 2];
  const half = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let channel = 0; channel < 4; channel++) {
        const at = (y * 2 * width + x * 2) * 4 + channel;
        const four = [at, at + 4, at + width * 4, at + width * 4 + 4].map((i) => pixels[i]);
        const sum = four.reduce((total, value) => total + (channel < 3 ? toLight[value] : value), 0);
        half[(y * w + x) * 4 + channel] = channel < 3 ? fromLight(sum / 4) : Math.round(sum / 4);
      }
    }
  }
  return encodePng(w, h, half);
}

export function decodePng(data) {
  const buffer = Buffer.from(data);
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error('This is not a PNG file');
  const parts = [];
  let header;
  for (let at = 8; at < buffer.length;) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') parts.push(body);
    at += length + 12;
  }
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  if (header[8] !== 8 || header[9] !== 6 || header[12]) throw new Error('Only plain 8-bit RGBA pictures can be read');
  const raw = inflateSync(Buffer.concat(parts));
  const row = width * 4;
  const pixels = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const left = i < 4 ? 0 : pixels[y * row + i - 4];
      const up = y ? pixels[(y - 1) * row + i] : 0;
      const corner = y && i >= 4 ? pixels[(y - 1) * row + i - 4] : 0;
      pixels[y * row + i] = raw[y * (row + 1) + 1 + i] + [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter];
    }
  }
  return { width, height, pixels };
}

function paeth(left, up, corner) {
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

function encodePng(width, height, pixels) {
  const row = width * 4;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    // These textures hardly change from one row to the next, so the difference to the row above packs best.
    raw[y * (row + 1)] = 2;
    for (let i = 0; i < row; i++) raw[y * (row + 1) + 1 + i] = pixels[y * row + i] - (y ? pixels[(y - 1) * row + i] : 0);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(type, body) {
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(body.length);
  check.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, check]);
}
