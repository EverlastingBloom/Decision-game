// Writes the placeholder app icon source (1024x1024 PNG) for the desktop build.
// Usage: node scripts/make-icon.mjs <out.png>, then `pnpm tauri icon <out.png>`.
// Final art replaces this through the asset manifest (spec section 17).
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const GRID = [
  '................',
  '.......##.......',
  '.....######.....',
  '...##########...',
  '..############..',
  '................',
  '..#.#.#..#.#.#..',
  '..#.#.#..#.#.#..',
  '..#.#.#..#.#.#..',
  '..#.#.#..#.#.#..',
  '..#.#.#..#.#.#..',
  '................',
  '.##############.',
  '.##############.',
  '................',
  '................',
];
const SIZE = 1024;
const CELL = SIZE / GRID.length;
const BG = [0x1b, 0x1f, 0x2a, 0xff];
const FG = [0xd4, 0xa6, 0x40, 0xff];

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  const row = y * (SIZE * 4 + 1);
  raw[row] = 0; // filter: none
  const line = GRID[Math.floor(y / CELL)] ?? '';
  for (let x = 0; x < SIZE; x++) {
    const px = line[Math.floor(x / CELL)] === '#' ? FG : BG;
    raw.set(px, row + 1 + x * 4);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/make-icon.mjs <out.png>');
writeFileSync(out, png);
console.log(`wrote ${out}`);
