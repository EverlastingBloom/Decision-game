/**
 * The asset manifest check (D-151): it must catch a wrong size, a stray colour, a missing record,
 * a file nobody listed and an entry without a file, and pass what ships.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_ROOT, decodePng, lintArt } from '@mandate/content/loader';

const PALETTE = join(CONTENT_ROOT, 'art', 'palette.json');
const DOC = fileURLToPath(new URL('../../../docs/ASSETS.md', import.meta.url));

function png(w: number, h: number, rgba: readonly number[], filter = 0): Buffer {
  const part = (name: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(name, 4, 'ascii');
    return Buffer.concat([head, body, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    rows.push(filter);
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 4; k++) rows.push(filter === 1 && x > 0 ? 0 : (rgba[k] ?? 0));
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(Buffer.from(rows));
  return Buffer.concat([
    sig,
    part('IHDR', ihdr),
    part('IDAT', idat),
    part('IEND', Buffer.alloc(0)),
  ]);
}

const INK = [0x14, 0x0f, 0x1c, 255]; // ink0
const entry = {
  id: 'press.demo',
  file: 'press/demo.png',
  w: 4,
  h: 2,
  palette: 'press',
  source: 'test',
  licence: 'Project',
};
const ROW = '| Demo | `packages/content/art/press/` |';

describe('the asset manifest lint', () => {
  let dir = '';
  const put = (assets: unknown[], image: Buffer | null): void => {
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ version: 1, assets }));
    if (image) writeFileSync(join(dir, 'press', 'demo.png'), image);
  };
  const said = (doc = ROW): string[] => lintArt(dir, doc).map((i) => i.message);
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mandate-art-'));
    mkdirSync(join(dir, 'press'));
    writeFileSync(join(dir, 'palette.json'), readFileSync(PALETTE));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('passes a right image, whichever row filter it was saved with', () => {
    put([entry], png(4, 2, INK));
    expect(said()).toEqual([]);
    put([entry], png(4, 2, INK, 1));
    expect(said()).toEqual([]);
    expect([...decodePng(png(4, 2, INK, 1)).px.slice(12, 16)]).toEqual(INK);
  });

  it('says what is wrong with one that is not', () => {
    put([entry], png(5, 2, INK));
    expect(said()).toEqual(['press/demo.png is 5x2, the manifest says 4x2']);
    put([entry], png(4, 2, [1, 2, 3, 255]));
    expect(said()[0]).toContain('#010203');
    put([entry], png(4, 2, [0x14, 0x0f, 0x1c, 90]));
    expect(said()[0]).toContain('half-transparent');
    put([{ ...entry, w: 2, frames: 2 }], png(4, 2, INK));
    expect(said()).toEqual([]);
  });

  it('keeps the list, the folder and the record the same', () => {
    put([entry], png(4, 2, INK));
    expect(said('')).toEqual(['press/demo.png has no row in docs/ASSETS.md']);
    put([], null);
    expect(said()).toEqual(['this image is not in the manifest']);
    put([entry, entry], null);
    expect(said()).toContain('this id is listed twice');
    put([{ ...entry, file: 'press/other.png' }], null);
    expect(said()).toContain('press/other.png does not exist');
    put([{ ...entry, palette: 'nowhere' }], null);
    expect(said()).toContain('palette.json has no scene "nowhere"');
  });

  it('passes what the game ships', () => {
    expect(lintArt(join(CONTENT_ROOT, 'art'), readFileSync(DOC, 'utf8'))).toEqual([]);
  });
});
