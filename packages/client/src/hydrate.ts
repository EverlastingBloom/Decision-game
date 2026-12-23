/**
 * Before the first screen: read the profile and the save list from the device into memory, and,
 * once, bring over what older builds kept in localStorage (D-140, D-141).
 */
import {
  adoptStrays,
  checkSaves,
  indexSaves,
  loadSaveIndex,
  openPayload,
  SAVES_DIR,
  storePayload,
  type SaveMeta,
} from './saves';
import { Device, PROFILE, StorageError, useDevice, type StorageBackend } from './storage';

/** The old key-value store: read, never written. The old keys stay for one release. */
export type LegacyStore = (key: string) => string | null;

export const legacyWebStore: LegacyStore = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const OLD = {
  settings: 'mandate.settings',
  crt: 'mandate.crt',
  knowledge: 'mandate.knowledge.v1',
  saves: 'mandate.saves.index.v1',
  save: (id: string): string => `mandate.saves.data.${id}`,
};
const IMPORTED_FROM = 'localStorage';

function parse(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

type OldMeta = Omit<SaveMeta, 'file'> & { file?: string; dataKey?: string };

/** Everything an older build kept, whichever way it kept it. */
interface OldRecords {
  settings: unknown;
  knowledge: unknown;
  saves: { meta: OldMeta; packed: string }[];
}

/** Builds before slice 7b: one localStorage key for each thing. */
function fromKeys(old: LegacyStore): OldRecords {
  const list = parse(old(OLD.saves));
  const saves: OldRecords['saves'] = [];
  for (const meta of (Array.isArray(list) ? list : []) as (OldMeta | null)[]) {
    if (!meta || typeof meta.id !== 'string' || typeof meta.savedAt !== 'number') continue;
    const packed = old(meta.dataKey ?? OLD.save(meta.id));
    if (packed) saves.push({ meta, packed });
  }
  return {
    settings: parse(old(OLD.settings)) ?? (old(OLD.crt) === '1' ? { crt: true } : null),
    knowledge: parse(old(OLD.knowledge)),
    saves,
  };
}

/** The 7b build: today's records, in localStorage. */
async function fromDevice(old: Device): Promise<OldRecords> {
  await loadSaveIndex(old);
  const saves: OldRecords['saves'] = [];
  for (const meta of old.saves) {
    const text = await old.backend.read(meta.file).catch(() => null);
    const packed = text ? openPayload(text, meta.file)?.packed : null;
    if (packed) saves.push({ meta, packed });
  }
  return { settings: old.profile.settings, knowledge: old.profile.knowledge, saves };
}

/** Inside a job only. Take what this device does not have yet. */
async function take(dev: Device, old: OldRecords): Promise<void> {
  dev.profile = {
    ...dev.profile,
    settings: dev.profile.settings ?? old.settings,
    knowledge: dev.profile.knowledge ?? old.knowledge,
  };
  const found: SaveMeta[] = [];
  try {
    for (const { meta: was, packed } of old.saves) {
      if (dev.saves.some((have) => have.id === was.id)) continue;
      const { dataKey: _old, ...rest } = was;
      const meta: SaveMeta = { ...rest, file: `${SAVES_DIR}${was.id}.sav` };
      await storePayload(meta, packed, dev);
      found.push(meta);
    }
  } finally {
    // What did come over is kept even when a later one did not fit.
    await indexSaves(found, dev);
  }
}

/** Where older builds kept things. `web` is given when the device itself is not the web store. */
export interface OldPlaces {
  keys: LegacyStore;
  web?: StorageBackend;
}

/**
 * Read the old records, write the new ones, read them back, and only then note that it is done.
 * A failure part way leaves the note unset: the next start takes up what is still missing, and
 * this session plays on with the old settings and knowledge.
 */
async function importOld(dev: Device, { keys, web }: OldPlaces): Promise<void> {
  let done = false;
  if (web) {
    const old = new Device(web);
    await old.readProfile();
    // The 7b build had already taken the older keys, and the player may have deleted some since.
    done = old.profile.importedFrom !== null;
    await take(dev, await fromDevice(old));
  }
  if (!done) await take(dev, fromKeys(keys));
  dev.profile = { ...dev.profile, importedFrom: IMPORTED_FROM };
  const text = JSON.stringify(dev.profile);
  try {
    await dev.writeProfile();
    if ((await dev.backend.read(PROFILE)) !== text) throw new StorageError('corrupt', PROFILE);
  } catch (e) {
    dev.profile = { ...dev.profile, importedFrom: null };
    throw e;
  }
}

/** Open the device and make it the one in use. Never throws: a failure is reported on screen. */
export async function hydrate(
  backend: StorageBackend,
  old: OldPlaces | null = null,
): Promise<Device> {
  const dev = new Device(backend);
  useDevice(dev);
  await dev.inOrder(async () => {
    await dev.readProfile();
    if (dev.busy) return;
    await loadSaveIndex(dev);
    await adoptStrays(dev).catch((e: unknown) => dev.report(e));
    if (old && dev.profile.importedFrom === null)
      await importOld(dev, old).catch((e: unknown) => dev.report(e));
    await checkSaves(dev);
  });
  return dev;
}
