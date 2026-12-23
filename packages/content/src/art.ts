/**
 * The asset manifest (section 18, D-151): every image in packages/content/art, with its size,
 * palette and where it came from. The game runs with none of them (section 18, test 2); this
 * check keeps the list and the folder honest. Node only: `pnpm content:lint` and tests use it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inflateSync } from 'node:zlib';
import { z } from 'zod';
import type { LintIssue } from './lint';

export const ArtAssetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/),
    /** Path inside packages/content/art. */
    file: z.string().regex(/^[a-z0-9_/-]+\.png$/),
    /** Size of one frame; a strip of `frames` runs to the right. */
    w: z.number().int().positive(),
    h: z.number().int().positive(),
    frames: z.number().int().min(2).optional(),
    /** A scene subset of palette.json, or `global` for all 32 colours. */
    palette: z.string(),
    source: z.string().min(1),
    licence: z.string().min(1),
  })
  .strict();
export const ArtManifestSchema = z
  .object({ version: z.literal(1), assets: z.array(ArtAssetSchema) })
  .strict();
export type ArtAsset = z.infer<typeof ArtAssetSchema>;

export interface Picture {
  w: number;
  h: number;
  /** RGBA, row by row. */
  px: Uint8Array;
}

/** Reads the PNGs our own scripts write: 8 bit, RGBA or indexed, not interlaced. */
export function decodePng(buf: Buffer): Picture {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const [depth, type, , , interlace] = buf.subarray(24, 29);
  if (depth !== 8 || (type !== 6 && type !== 3) || interlace !== 0)
    throw new Error('must be an 8-bit RGBA or indexed PNG, not interlaced');
  const data: Buffer[] = [];
  let plte = Buffer.alloc(0);
  let trns = Buffer.alloc(0);
  for (let at = 8; at + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(at);
    const name = buf.toString('ascii', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (name === 'IDAT') data.push(body);
    else if (name === 'PLTE') plte = Buffer.from(body);
    else if (name === 'tRNS') trns = Buffer.from(body);
    at += len + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const bpp = type === 6 ? 4 : 1;
  const stride = w * bpp;
  const flat = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? (flat[y * stride + x - bpp] ?? 0) : 0;
      const up = y > 0 ? (flat[(y - 1) * stride + x] ?? 0) : 0;
      const diag = x >= bpp && y > 0 ? (flat[(y - 1) * stride + x - bpp] ?? 0) : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - diag;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - diag)];
        add = a <= b && a <= c ? left : b <= c ? up : diag;
      }
      flat[y * stride + x] = (raw[y * (stride + 1) + 1 + x] ?? 0) + add;
    }
  }
  if (type === 6) return { w, h, px: flat };
  const px = new Uint8Array(w * h * 4);
  flat.forEach((c, i) => {
    px.set(plte.subarray(c * 3, c * 3 + 3), i * 4);
    px[i * 4 + 3] = trns[c] ?? 255;
  });
  return { w, h, px };
}

interface PaletteFile {
  colors: { id: string; hex: string }[];
  scenes: Record<string, { colors: string[] }>;
}

function pngs(dir: string, root = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return pngs(p, root);
    return e.name.endsWith('.png') ? [relative(root, p).replace(/\\/g, '/')] : [];
  });
}

/** Every file listed and every entry on disk, the right size, only palette colours, on record. */
export function lintArt(artDir: string, assetsDoc: string): LintIssue[] {
  const out: LintIssue[] = [];
  const file = 'art/manifest.json';
  const fail = (path: string, message: string): void => {
    out.push({ rule: 'art', file, path, message, suggestion: null });
  };
  const parsed = ArtManifestSchema.safeParse(
    JSON.parse(readFileSync(join(artDir, 'manifest.json'), 'utf8')),
  );
  if (!parsed.success) {
    for (const i of parsed.error.issues) fail(i.path.join('.'), i.message);
    return out;
  }
  const palette = JSON.parse(readFileSync(join(artDir, 'palette.json'), 'utf8')) as PaletteFile;
  const hexOf = new Map(palette.colors.map((c) => [c.id, c.hex.toLowerCase()]));
  const ids = new Set<string>();
  const listed = new Set<string>();
  for (const a of parsed.data.assets) {
    if (ids.has(a.id)) fail(a.id, 'this id is listed twice');
    if (listed.has(a.file)) fail(a.id, `${a.file} is listed twice`);
    ids.add(a.id);
    listed.add(a.file);
    const folder = a.file.includes('/') ? a.file.slice(0, a.file.lastIndexOf('/') + 1) : a.file;
    const recorded = [a.file, folder].some((p) =>
      assetsDoc.includes(`packages/content/art/${p}\``),
    );
    if (!recorded) fail(a.id, `${a.file} has no row in docs/ASSETS.md`);
    const scene = a.palette === 'global' ? [...hexOf.keys()] : palette.scenes[a.palette]?.colors;
    if (!scene) {
      fail(a.id, `palette.json has no scene "${a.palette}"`);
      continue;
    }
    if (!existsSync(join(artDir, a.file))) {
      fail(a.id, `${a.file} does not exist`);
      continue;
    }
    let pic: Picture;
    try {
      pic = decodePng(readFileSync(join(artDir, a.file)));
    } catch (e) {
      fail(a.id, `${a.file}: ${(e as Error).message}`);
      continue;
    }
    const wide = a.w * (a.frames ?? 1);
    if (pic.w !== wide || pic.h !== a.h)
      fail(a.id, `${a.file} is ${pic.w}x${pic.h}, the manifest says ${wide}x${a.h}`);
    const allowed = new Set(scene.map((id) => hexOf.get(id)));
    const stray = new Set<string>();
    for (let i = 0; i < pic.px.length; i += 4) {
      const alpha = pic.px[i + 3] ?? 0;
      if (alpha === 0) continue;
      const hex = `#${[0, 1, 2].map((k) => (pic.px[i + k] ?? 0).toString(16).padStart(2, '0')).join('')}`;
      if (alpha !== 255) stray.add('a half-transparent pixel');
      else if (!allowed.has(hex)) stray.add(hex);
    }
    if (stray.size > 0)
      fail(
        a.id,
        `${a.file} is not in palette "${a.palette}": ${[...stray].slice(0, 5).join(', ')}`,
      );
  }
  for (const p of pngs(artDir)) if (!listed.has(p)) fail(p, 'this image is not in the manifest');
  return out;
}
