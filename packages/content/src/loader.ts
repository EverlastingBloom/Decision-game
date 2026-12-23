/**
 * Content compiler (section 19): YAML -> zod validation -> reference checks -> lint -> data.
 * Node-only (reads the filesystem). Hashing is done by the caller with core's stable hash,
 * because `content` must not depend on `core`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import type { ZodError, ZodTypeAny } from 'zod';
import {
  CONTENT_SCHEMA_VERSION,
  archetypeSchema,
  bundleDataSchema,
  constitutionSchema,
  namesSchema,
  nationTemplateSchema,
  stringsSchema,
  tunablesSchema,
  verbSchema,
  economySchema,
  shockSchema,
  telemetrySchema,
  checksSchema,
  difficultySchema,
  militarySchema,
  foreignSchema,
  diplomacySchema,
  politicsSchema,
  coalitionSchema,
  clauseDefSchema,
  lawSchema,
  billTemplateSchema,
  scenarioPackSchema,
  eventTemplateSchema,
  sproutSchema,
  scenarioDefSchema,
  butterflySchema,
  infoSchema,
  pressSchema,
  dossierSchema,
  counterSchema,
  baitSchema,
  verbEngineSchema,
  synergySchema,
  actorEngineSchema,
  type ContentData,
} from '../schema/index';
import { lintFictionality, parseBlocklist } from './fictionality';
import { lintContent, type LintIssue } from './lint';

/** Absolute path of the content package root (where the YAML folders live). */
export const CONTENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export interface CompileResult {
  data: ContentData | null;
  errors: LintIssue[];
  warnings: LintIssue[];
}

function listYaml(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of entries.sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listYaml(full));
    else if (name.endsWith('.yaml') || name.endsWith('.yml')) out.push(full);
  }
  return out;
}

function formatZod(file: string, err: ZodError): LintIssue[] {
  return err.issues.map((i) => ({
    rule: 'schema',
    file,
    path: i.path.join('.'),
    message: i.message,
    suggestion:
      i.code === 'unrecognized_keys'
        ? 'Remove the unknown key or add it to the schema in packages/content/schema.'
        : i.code === 'invalid_union_discriminator'
          ? 'Use an effect from the Effect union (see EFFECT_KINDS).'
          : null,
  }));
}

/**
 * Compile all content under `root`. Returns `data: null` if any error occurred.
 * Each folder maps to one bundle field; files that hold a list are flattened.
 */
export function compileContent(root: string = CONTENT_ROOT): CompileResult {
  const errors: LintIssue[] = [];
  const rel = (f: string): string => relative(root, f).replace(/\\/g, '/');

  const isDefault = (n: unknown): boolean =>
    typeof n === 'object' && n !== null && (n as { default?: boolean }).default === true;

  function load<S extends ZodTypeAny>(folder: string, schema: S, many: boolean): unknown[] {
    const items: unknown[] = [];
    for (const file of listYaml(join(root, folder))) {
      let raw: unknown;
      try {
        raw = parse(readFileSync(file, 'utf8'));
      } catch (e) {
        errors.push({
          rule: 'yaml',
          file: rel(file),
          path: '',
          message: String(e),
          suggestion: null,
        });
        continue;
      }
      const list = many && Array.isArray(raw) ? raw : [raw];
      list.forEach((entry, idx) => {
        const r = schema.safeParse(entry);
        if (r.success) items.push(r.data);
        else errors.push(...formatZod(`${rel(file)}${list.length > 1 ? `#${idx}` : ''}`, r.error));
      });
    }
    return items;
  }

  const tunables = load('tunables', tunablesSchema, false);
  const archetypes = load('archetypes', archetypeSchema, true);
  const constitutions = load('constitutions', constitutionSchema, true);
  // The default nation first (D-131): `nations[0]` is the default everywhere.
  const nations = load('nations', nationTemplateSchema, true).sort(
    (a, b) => Number(isDefault(b)) - Number(isDefault(a)),
  );
  const names = load('names', namesSchema, false);
  const verbs = load('verbs', verbSchema, true);
  const economy = load('economy', economySchema, false);
  const shocks = load('shocks', shockSchema, true);
  const telemetry = load('telemetry', telemetrySchema, false);
  const checks = load('checks', checksSchema, false);
  const difficulty = load('difficulty', difficultySchema, false);
  const politics = load('politics', politicsSchema, false);
  const verbEngine = load('verbengine', verbEngineSchema, false);
  const synergies = load('synergies', synergySchema, true);
  const actorEngine = load('actors', actorEngineSchema, false);
  const coalition = load('coalition', coalitionSchema, false);
  const clauses = load('clauses', clauseDefSchema, true);
  const law = load('law', lawSchema, false);
  const billTemplates = load('bills', billTemplateSchema, true);
  const packs = load('packs', scenarioPackSchema, true);
  const events = load('events', eventTemplateSchema, true);
  const sprouts = load('sprouts', sproutSchema, true);
  const scenarios = load('scenarios', scenarioDefSchema, true);
  const butterfly = load('butterfly', butterflySchema, false);
  const info = load('info', infoSchema, false);
  const press = load('press', pressSchema, false);
  const dossier = load('dossier', dossierSchema, false);
  const counters = load('counters', counterSchema, true);
  const baits = load('baits', baitSchema, true);
  const military = load('military', militarySchema, false);
  const foreign = load('foreign', foreignSchema, false);
  const diplomacy = load('diplomacy', diplomacySchema, false);
  const singles: [string, unknown[]][] = [
    ['economy', economy],
    ['telemetry', telemetry],
    ['checks', checks],
    ['difficulty', difficulty],
    ['politics', politics],
    ['verbengine', verbEngine],
    ['actors', actorEngine],
    ['coalition', coalition],
    ['law', law],
    ['butterfly', butterfly],
    ['info', info],
    ['press', press],
    ['dossier', dossier],
    ['military', military],
    ['foreign', foreign],
    ['diplomacy', diplomacy],
  ];
  for (const [folder, items] of singles) {
    if (items.length !== 1)
      errors.push({
        rule: 'structure',
        file: folder + '/',
        path: '',
        message: 'expected exactly one ' + folder + ' file, found ' + items.length,
        suggestion: null,
      });
  }

  const strings: Record<string, unknown> = {};
  for (const file of listYaml(join(root, 'strings'))) {
    const lang =
      file
        .replace(/\\/g, '/')
        .split('/')
        .pop()
        ?.replace(/\.ya?ml$/, '') ?? 'en';
    const r = stringsSchema.safeParse(parse(readFileSync(file, 'utf8')));
    if (r.success) strings[lang] = r.data;
    else errors.push(...formatZod(rel(file), r.error));
  }

  if (tunables.length !== 1) {
    errors.push({
      rule: 'structure',
      file: 'tunables/',
      path: '',
      message: `expected exactly one tunables file, found ${tunables.length}`,
      suggestion: null,
    });
  }
  if (names.length !== 1) {
    errors.push({
      rule: 'structure',
      file: 'names/',
      path: '',
      message: `expected exactly one names file, found ${names.length}`,
      suggestion: null,
    });
  }
  if (errors.length > 0) return { data: null, errors, warnings: [] };

  const candidate = {
    schemaVersion: CONTENT_SCHEMA_VERSION,
    tunables: tunables[0],
    archetypes,
    constitutions,
    nations,
    names: names[0],
    verbs,
    strings,
    economy: economy[0],
    shocks,
    telemetry: telemetry[0],
    checks: checks[0],
    difficulty: difficulty[0],
    politics: politics[0],
    verbEngine: verbEngine[0],
    synergies,
    actorEngine: actorEngine[0],
    coalition: coalition[0],
    clauses,
    law: law[0],
    billTemplates,
    packs,
    events,
    sprouts,
    scenarios,
    butterfly: butterfly[0],
    info: info[0],
    press: press[0],
    dossier: dossier[0],
    counters,
    baits,
    military: military[0],
    foreign: foreign[0],
    diplomacy: diplomacy[0],
  };
  const parsed = bundleDataSchema.safeParse(candidate);
  if (!parsed.success)
    return { data: null, errors: formatZod('<bundle>', parsed.error), warnings: [] };

  const lint = lintContent(parsed.data);
  // D-132: no real names anywhere (the list is read here and never shipped in the bundle).
  const blockFile = join(root, 'blocklist.txt');
  const fiction = existsSync(blockFile)
    ? lintFictionality(parsed.data, parseBlocklist(readFileSync(blockFile, 'utf8')))
    : [];
  const lintErrors = [...lint.errors, ...fiction];
  return {
    data: lintErrors.length === 0 ? parsed.data : null,
    errors: lintErrors,
    warnings: lint.warnings,
  };
}

export type { LintIssue } from './lint';
export { lintContent } from './lint';
export { ArtManifestSchema, decodePng, lintArt, type ArtAsset } from './art';
export { lintFictionality, parseBlocklist } from './fictionality';
export { extendLock, lintIdLock, saveableIds, unlockedIds, type IdLock } from './id-lock';
export { contentInventory, formatInventory, type InventoryRow } from './inventory';
export { lintClientSource, lintUiLabels, VALUE_JUDGING } from './ui-lint';
