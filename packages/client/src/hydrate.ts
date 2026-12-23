/**
 * Before the first screen: read the profile and the save list from the device into memory, and,
 * once, bring over what builds before slice 7b kept in localStorage (D-140).
 */
import { indexSaves, loadSaveIndex, SAVES_DIR, storePayload, type SaveMeta } from './saves';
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

/**
 * Read the old records, write the new ones, read them back, and only then note that it is done.
 * A failure part way leaves the note unset: the next start takes up what is still missing, and
 * this session plays on with the old settings and knowledge.
 */
async function importOld(dev: Device, old: LegacyStore): Promise<void> {
  const crtOnly = old(OLD.crt) === '1' ? { crt: true } : null;
  dev.profile = {
    ...dev.profile,
    settings: dev.profile.settings ?? parse(old(OLD.settings)) ?? crtOnly,
    knowledge: dev.profile.knowledge ?? parse(old(OLD.knowledge)),
  };
  type OldMeta = Omit<SaveMeta, 'file'> & { dataKey?: string };
  const list = parse(old(OLD.saves));
  const found: SaveMeta[] = [];
  try {
    for (const m of (Array.isArray(list) ? list : []) as (OldMeta | null)[]) {
      if (!m || typeof m.id !== 'string' || typeof m.savedAt !== 'number') continue;
      if (dev.saves.some((have) => have.id === m.id)) continue;
      const { dataKey, ...rest } = m;
      const packed = old(dataKey ?? OLD.save(m.id));
      if (!packed) continue;
      const meta: SaveMeta = { ...rest, file: `${SAVES_DIR}${m.id}.sav` };
      await storePayload(meta, packed, dev);
      found.push(meta);
    }
  } finally {
    // What did come over is kept even when a later one did not fit.
    await indexSaves(found, dev);
  }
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
  old: LegacyStore | null = null,
): Promise<Device> {
  const dev = new Device(backend);
  await dev.inOrder(async () => {
    await dev.readProfile();
    await loadSaveIndex(dev);
    if (old && dev.profile.importedFrom === null)
      await importOld(dev, old).catch((e: unknown) => dev.report(e));
  });
  useDevice(dev);
  return dev;
}
