/**
 * Content linter (section 19). M0 ships the trivial-but-real rules below; section 15 rules
 * (positive-only effects, unreachable states, sprouts that can never hold) land with M6.
 *
 * Rules now: duplicate ids, dangling references (constitution, archetypes, string keys),
 * Brief Guide limits (section 1A: at most 90 words, no numbers), orphan flags (warning until
 * sprouts exist in M6; see DECISIONS.md), every verb defines all five outcome tiers (schema).
 */
import type { ContentData } from '../schema/index';

export interface LintIssue {
  rule: string;
  file: string;
  path: string;
  message: string;
  suggestion: string | null;
}

/** Maximum Brief Guide length in words (section 1A). */
export const BRIEF_GUIDE_MAX_WORDS = 90;

function dupes(ids: string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) out.add(id);
    seen.add(id);
  }
  return [...out].sort();
}

/** Strip `{placeholder}` segments so `coerced:{target}` and `coerced:gen_okoro` share a family. */
export function flagFamily(key: string): string {
  return key
    .split(':')
    .filter((seg) => !/^\{.*\}$/.test(seg))
    .join(':');
}

export function lintContent(data: ContentData): { errors: LintIssue[]; warnings: LintIssue[] } {
  const errors: LintIssue[] = [];
  const warnings: LintIssue[] = [];
  const err = (
    rule: string,
    file: string,
    path: string,
    message: string,
    suggestion: string | null = null,
  ): void => {
    errors.push({ rule, file, path, message, suggestion });
  };

  // duplicate ids
  const collections: [string, string[]][] = [
    ['archetypes', data.archetypes.map((a) => a.id)],
    ['constitutions', data.constitutions.map((c) => c.id)],
    ['nations', data.nations.map((n) => n.id)],
    ['verbs', data.verbs.map((v) => v.id)],
  ];
  for (const [name, ids] of collections) {
    for (const d of dupes(ids)) err('duplicate-id', name, d, `duplicate id "${d}"`);
  }

  const en = data.strings['en'];
  if (en === undefined)
    err('missing-strings', 'strings/', 'en', 'English strings (en.yaml) are required');
  const hasString = (key: string): boolean => en !== undefined && key in en;
  const needString = (file: string, path: string, key: string): void => {
    if (!hasString(key))
      err(
        'missing-string',
        file,
        path,
        `string key "${key}" not found in strings/en.yaml`,
        `Add "${key}: ..." to strings/en.yaml`,
      );
  };

  // references and strings
  const archetypeIds = new Set(data.archetypes.map((a) => a.id));
  const constitutionIds = new Set(data.constitutions.map((c) => c.id));
  for (const a of data.archetypes) needString(`archetypes/${a.id}`, 'labelKey', a.labelKey);
  for (const c of data.constitutions) {
    needString(`constitutions/${c.id}`, 'labelKey', c.labelKey);
    c.chambers.forEach((ch, i) =>
      needString(`constitutions/${c.id}`, `chambers.${i}.nameKey`, ch.nameKey),
    );
  }
  for (const n of data.nations) {
    const file = `nations/${n.id}`;
    if (!constitutionIds.has(n.constitution))
      err('dangling-ref', file, 'constitution', `unknown constitution "${n.constitution}"`);
    if (n.parties.pool.length < n.parties.count)
      err(
        'range',
        file,
        'parties',
        `pool has ${n.parties.pool.length} parties but count is ${n.parties.count}`,
      );
    const officeIds = new Set(n.offices.map((o) => o.id));
    for (const d of dupes(n.offices.map((o) => o.id)))
      err('duplicate-id', file, 'offices', `duplicate office "${d}"`);
    for (const d of dupes(n.factions.map((f) => f.id)))
      err('duplicate-id', file, 'factions', `duplicate faction "${d}"`);
    n.offices.forEach((o, i) => needString(file, `offices.${i}.labelKey`, o.labelKey));
    n.factions.forEach((f, i) => needString(file, `factions.${i}.nameKey`, f.nameKey));
    for (const key of [
      'headOfGovernmentOffice',
      'headOfStateOffice',
      'militaryChiefOffice',
    ] as const) {
      const v = n[key];
      if (v !== null && !officeIds.has(v)) err('dangling-ref', file, key, `unknown office "${v}"`);
    }
    const factionIds = new Set(n.factions.map((f) => f.id));
    [...n.cast, n.filler].forEach((c, i) => {
      if (c.office !== null && !officeIds.has(c.office))
        err('dangling-ref', file, `cast.${i}.office`, `unknown office "${c.office}"`);
      if (c.faction !== null && !factionIds.has(c.faction))
        err('dangling-ref', file, `cast.${i}.faction`, `unknown faction "${c.faction}"`);
      for (const a of Object.keys(c.archetypes).sort()) {
        if (!archetypeIds.has(a))
          err('dangling-ref', file, `cast.${i}.archetypes.${a}`, `unknown archetype "${a}"`);
      }
    });
    if (n.cast.filter((c) => c.party === 'player').length !== 1)
      err('structure', file, 'cast', 'exactly one cast entry must have party: player');
  }

  // M3: constitutions and politics.
  for (const c of data.constitutions) {
    const file = `constitutions/${c.id}`;
    const chamberIds = c.chambers.map((ch) => ch.id);
    for (const d of dupes(chamberIds))
      err('duplicate-id', file, 'chambers', `duplicate chamber "${d}"`);
    for (const ch of chamberIds)
      if (!(ch in c.electoral))
        err('dangling-ref', file, `electoral.${ch}`, `chamber "${ch}" has no electoral rule`);
    for (const k of Object.keys(c.electoral).sort())
      if (!chamberIds.includes(k))
        err('dangling-ref', file, `electoral.${k}`, `electoral rule for unknown chamber "${k}"`);
    if (c.chambers.filter((ch) => ch.role === 'lower').length !== 1)
      err('structure', file, 'chambers', 'exactly one lower chamber is required');
    if (c.veto.holder !== 'none' && c.veto.override === null)
      err('structure', file, 'veto.override', 'a veto needs an override rule (or null holder)');
  }
  const P = data.politics;
  for (const d of dupes(P.blocs.map((b) => b.id)))
    err('duplicate-id', 'politics', 'blocs', `duplicate bloc "${d}"`);
  P.blocs.forEach((b, i) => needString('politics', `blocs.${i}.labelKey`, b.labelKey));
  for (const a of Object.keys(P.legislators.archetypes).sort())
    if (!archetypeIds.has(a))
      err('dangling-ref', 'politics', `legislators.archetypes.${a}`, `unknown archetype "${a}"`);
  for (const a of Object.keys(P.whip.archetypeWeights).sort())
    if (!archetypeIds.has(a))
      err('dangling-ref', 'politics', `whip.archetypeWeights.${a}`, `unknown archetype "${a}"`);
  const cat = P.whip.categories;
  if (!(cat.yes > cat.leanYes && cat.leanYes > cat.undecided && cat.undecided > cat.leanNo))
    err('range', 'politics', 'whip.categories', 'categories must be strictly descending');

  // M2 content: shocks, curves, check tables, economy coverage.
  for (const d of dupes(data.shocks.map((s) => s.id)))
    err('duplicate-id', 'shocks', d, `duplicate shock "${d}"`);
  for (const d of dupes(data.telemetry.curves.map((c) => c.id)))
    err('duplicate-id', 'telemetry', d, `duplicate curve "${d}"`);
  data.shocks.forEach((s, i) => needString(`shocks/${s.id}`, `${i}.labelKey`, s.labelKey));
  data.checks.odds.words.forEach((w, i) => needString('checks', `odds.words.${i}.key`, w.key));
  const sectorSet = new Set(Object.keys(data.economy.sectors));
  for (const s of data.shocks) {
    for (const sec of Object.keys(s.sectorGrowth).sort()) {
      if (!sectorSet.has(sec))
        err('dangling-ref', `shocks/${s.id}`, `sectorGrowth.${sec}`, `unknown sector "${sec}"`);
    }
    if (s.duration[0] < 1)
      err('range', `shocks/${s.id}`, 'duration', 'shocks last at least one cycle');
  }
  const words = data.checks.odds.words;
  if (words[words.length - 1]?.min !== 0)
    err(
      'range',
      'checks',
      'odds.words',
      'the last odds word must have min: 0 so every p maps to a word',
    );
  for (let i = 1; i < words.length; i++) {
    if ((words[i]?.min ?? 0) >= (words[i - 1]?.min ?? 1))
      err('range', 'checks', `odds.words.${i}`, 'odds words must be sorted by descending min');
  }
  for (const [metric, [lo, hi]] of Object.entries(data.economy.ranges).sort()) {
    if (lo >= hi) err('range', 'economy', `ranges.${metric}`, 'empty range');
  }

  // Brief Guide (section 1A): <= 90 words, no numbers or formulas.
  const guide = en?.['guide.brief'];
  if (guide === undefined)
    err('missing-string', 'strings/en', 'guide.brief', 'the Brief Guide string is required');
  else {
    const words = guide.trim().split(/\s+/).filter(Boolean).length;
    if (words > BRIEF_GUIDE_MAX_WORDS)
      err(
        'fafo-guide',
        'strings/en',
        'guide.brief',
        `Brief Guide has ${words} words (max ${BRIEF_GUIDE_MAX_WORDS})`,
      );
    if (/[0-9%=+*/]/.test(guide))
      err(
        'fafo-guide',
        'strings/en',
        'guide.brief',
        'Brief Guide must not contain numbers or formulas',
      );
  }

  // Orphan flags: planted but never read. Readers (sprouts, check modifiers) arrive in M6.
  const readFamilies = new Set<string>(data.checks.flagModifiers.map((m) => flagFamily(m.flag)));
  for (const v of data.verbs) {
    for (const tier of Object.values(v.outcomes)) {
      for (const e of tier) {
        if (e.effect === 'plantFlag') {
          const fam = flagFamily(e.key);
          if (!readFamilies.has(fam)) {
            warnings.push({
              rule: 'orphan-flag',
              file: `verbs/${v.id}`,
              path: 'outcomes',
              message: `flag "${e.key}" is planted but nothing reads it yet`,
              suggestion: 'Add a sprout or check modifier that reads it (becomes an error in M6).',
            });
          }
        }
      }
    }
  }

  return { errors, warnings };
}
