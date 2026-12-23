/**
 * Content linter (section 19). M0 ships the trivial-but-real rules below; section 15 rules
 * (positive-only effects, unreachable states, sprouts that can never hold) land with M6.
 *
 * Rules now: duplicate ids, dangling references (constitution, archetypes, string keys),
 * Brief Guide limits (section 1A: at most 90 words, no numbers), orphan flags (warning until
 * sprouts exist in M6; see DECISIONS.md), every verb defines all five outcome tiers (schema).
 */
import { AXIS_IDS, ENTITY_FIELDS, type ContentData, type EffectDef } from '../schema/index';
import { lintUiLabels } from './ui-lint';

const TIER_NAMES = [
  'critical_success',
  'success',
  'partial',
  'failure',
  'critical_failure',
] as const;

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
    .filter((seg) => !/^\{.*\}$/.test(seg) && !seg.startsWith('$'))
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
    ['clauses', data.clauses.map((c) => c.id)],
    ['bills', data.billTemplates.map((b) => b.id)],
    ['packs', data.packs.map((p) => p.id)],
  ];
  for (const [name, ids] of collections) {
    for (const d of dupes(ids)) err('duplicate-id', name, d, `duplicate id "${d}"`);
  }

  // D-131: with more than one nation, exactly one is the default a new game starts in.
  const defaults = data.nations.filter((n) => n.default === true);
  if (data.nations.length > 1 && defaults.length !== 1)
    err(
      'nation-default',
      'nations',
      'default',
      `${defaults.length} nation templates are marked default`,
      'mark exactly one with default: true',
    );

  // M5 clause library (section 10): deltas read only the clause's parameters; metrics are
  // from the supported vocabulary; every effect does something.
  const METRIC =
    /^(?:(?:econ|society|security)\.[a-zA-Z]+|policy\.(?:spendingPct|transfersPct|taxAdjust|regulation|playerRate)|sector\.(?:agriculture|industry|energy|tech|finance|services|public)\.(?:subsidy|tax)|society\.regions\.(?:rural|urban|all)\.(?:unrest|separatism))$/;
  for (const c of data.clauses) {
    // D-128: a default off its step is not what the slider shows (the engine rounds to the step).
    for (const p of c.params)
      if (
        p.default < p.min ||
        p.default > p.max ||
        Math.abs(Math.round(p.default / p.step) * p.step - p.default) > 1e-9
      )
        err(
          'clause-param',
          `clauses/${c.id}`,
          `params.${p.name}`,
          `default ${p.default} is not a multiple of ${p.step} in ${p.min}..${p.max}`,
        );
    const names = new Set(c.params.map((p) => p.name));
    for (const p of c.params)
      if (p.default < p.min || p.default > p.max)
        err(
          'clause-param',
          `clauses/${c.id}`,
          p.name,
          `default ${p.default} outside ${p.min}..${p.max}`,
        );
    c.effects.forEach((e, i) => {
      const path = `effects[${i}]`;
      if (!e.metric && !e.plantFlag && !e.startScenario)
        err(
          'clause-effect',
          `clauses/${c.id}`,
          path,
          'an effect needs a metric, a flag, or a scenario',
        );
      if ((e.metric === undefined) !== (e.delta === undefined))
        err('clause-effect', `clauses/${c.id}`, path, 'metric and delta come together');
      if (e.metric !== undefined && !METRIC.test(e.metric))
        err('clause-metric', `clauses/${c.id}`, path, `unsupported metric "${e.metric}"`);
      if (e.delta !== undefined) {
        if (!/^[\d\s.+\-*/()A-Za-z_]+$/.test(e.delta))
          err('clause-delta', `clauses/${c.id}`, path, `bad characters in "${e.delta}"`);
        for (const id of e.delta.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [])
          if (!names.has(id))
            err('clause-delta', `clauses/${c.id}`, path, `"${id}" is not a parameter of ${c.id}`);
      }
    });
  }

  // D-121: a deprecated id is kept for the saves that hold it; nothing new may point at it.
  {
    const gone = <T extends { id: string; deprecated?: boolean | undefined }>(xs: T[]) =>
      new Set(xs.filter((x) => x.deprecated).map((x) => x.id));
    const nations = gone(data.nations);
    const clauses = gone(data.clauses);
    const scenarios = gone(data.scenarios);
    const events = gone(data.events);
    const use = (dead: Set<string>, id: string | undefined, file: string, path: string): void => {
      if (id !== undefined && dead.has(id))
        err('deprecated-ref', file, path, `"${id}" is deprecated and may not be used by new runs`);
    };
    for (const n of data.nations) if (n.default) use(nations, n.id, `nations/${n.id}`, 'default');
    for (const p of data.packs) {
      use(nations, p.nation, `packs/${p.id}`, 'nation');
      for (const id of p.start.scenarios) use(scenarios, id, `packs/${p.id}`, 'start.scenarios');
      for (const id of Object.keys(p.eventWeights))
        use(events, id, `packs/${p.id}`, 'eventWeights');
    }
    for (const b of data.billTemplates)
      for (const c of b.clauses) use(clauses, c.def, `bills/${b.id}`, 'clauses');
    // Every "start this scenario" in clauses, verbs, sprouts and scenarios, whatever its shape:
    // `startScenario: id`, `startScenario: { id }`, or `{ effect: startScenario, id }`.
    const walk = (x: unknown, file: string, path: string): void => {
      if (typeof x !== 'object' || x === null) return;
      const o = x as Record<string, unknown>;
      const go = o['startScenario'];
      const id =
        o['effect'] === 'startScenario'
          ? o['id']
          : typeof go === 'object' && go !== null
            ? (go as Record<string, unknown>)['id']
            : go;
      if (typeof id === 'string') use(scenarios, id, file, path);
      for (const [k, v] of Object.entries(o)) walk(v, file, path ? `${path}.${k}` : k);
    };
    for (const kind of ['clauses', 'verbs', 'sprouts', 'scenarios'] as const)
      for (const d of data[kind])
        if (!('deprecated' in d && d.deprecated)) walk(d, `${kind}/${d.id}`, '');
    for (const [tier, T] of Object.entries(data.difficulty.tiers))
      for (const id of T.start.crises) use(scenarios, id, 'difficulty', `tiers.${tier}.crises`);
    for (const [kind, k] of Object.entries(data.difficulty.tension.byKind))
      use(scenarios, k.scenario, 'difficulty', `tension.byKind.${kind}.scenario`);
    use(scenarios, data.difficulty.quotas.ladder.spillScenario, 'difficulty', 'quotas.ladder');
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

  // D-147: a sentence that counts has a form for one and for the rest, never "(s)".
  for (const [key, text] of Object.entries(en ?? {})) {
    if (/\w\(e?s\)/.test(text))
      err('plural', 'strings/en', key, 'one form for every count', 'Use tn() with .one and .other');
    const form = /^(.*)\.(one|other)$/.exec(key);
    // `.other` alone can be a thing's name (gameover.other); with a count it is a plural form.
    if (form && (form[2] === 'one' || text.includes('{n}')))
      needString('strings/en', key, `${form[1]}.${form[2] === 'one' ? 'other' : 'one'}`);
  }

  // D-147: names come from the id, so every id needs its string.
  for (const v of data.verbs) needString(`verbs/${v.id}`, 'id', `verb.${v.id}.label`);
  for (const c of data.clauses) needString(`clauses/${c.id}`, 'id', `clause.${c.id}.title`);
  for (const x of data.diplomacy.treaties)
    needString('diplomacy', `treaties.${x.id}`, `treaty.${x.id}.ratify`);
  for (const c of data.telemetry.curves)
    needString('telemetry', `curves.${c.id}`, `mod.curve.${c.id}`);
  data.checks.flagModifiers.forEach((f, i) =>
    needString('checks', `flagModifiers.${i}.labelKey`, f.labelKey),
  );
  for (const r of data.synergies)
    if (r.effect.checkModifier) needString(`synergies/${r.id}`, 'id', `mod.synergy.${r.id}`);
  for (const sc of data.scenarios)
    for (const state of Object.keys(sc.states))
      needString(`scenarios/${sc.id}`, `states.${state}`, `scenario.state.${state}`);

  // M11 slice 5 (D-132): a scenario pack names only things that exist, and moves only metrics a
  // clause could move.
  const packEvents = new Set(data.events.map((e) => e.id));
  for (const p of data.packs) {
    const file = `packs/${p.id}`;
    needString(file, 'labelKey', p.labelKey);
    needString(file, 'descKey', p.descKey);
    if (!data.nations.some((n) => n.id === p.nation))
      err('pack-ref', file, 'nation', `unknown nation template "${p.nation}"`);
    if (p.constitution !== null && !data.constitutions.some((c) => c.id === p.constitution))
      err('pack-ref', file, 'constitution', `unknown constitution "${p.constitution}"`);
    p.start.scenarios.forEach((id, i) => {
      if (!data.scenarios.some((x) => x.id === id))
        err('pack-ref', file, `start.scenarios.${i}`, `unknown scenario "${id}"`);
    });
    p.start.metrics.forEach((m, i) => {
      if (!METRIC.test(m.path))
        err(
          'pack-metric',
          file,
          `start.metrics.${i}`,
          `"${m.path}" is not a metric a pack can move`,
        );
    });
    for (const id of Object.keys(p.eventWeights))
      if (!packEvents.has(id))
        err('pack-ref', file, `eventWeights.${id}`, `unknown event template "${id}"`);
  }

  // M11 slice 4b (D-128): bill templates draft cleanly. Every clause exists, each parameter is
  // the clause's own and inside its range on a multiple of its step (the engine rounds to one),
  // no clause twice, and no more clauses than
  // a bill may carry, so a template never meets a draft error.
  for (const [i, bt] of data.billTemplates.entries()) {
    const file = `bills/${bt.id}`;
    needString(file, 'labelKey', bt.labelKey);
    if (bt.clauses.length > data.law.maxClauses)
      err('bill-template', file, 'clauses', `more than ${data.law.maxClauses} clauses`);
    for (const d of dupes(bt.clauses.map((c) => c.def)))
      err('bill-template', file, 'clauses', `clause "${d}" twice`);
    bt.clauses.forEach((c, j) => {
      const path = `${i}.clauses.${j}`;
      const def = data.clauses.find((x) => x.id === c.def);
      if (!def) return err('dangling-ref', file, path, `unknown clause "${c.def}"`);
      for (const [k, v] of Object.entries(c.params)) {
        const p = def.params.find((x) => x.name === k);
        if (!p) err('bill-template', file, `${path}.params.${k}`, `${c.def} has no parameter ${k}`);
        else if (v < p.min || v > p.max || Math.abs(Math.round(v / p.step) * p.step - v) > 1e-9)
          err(
            'bill-template',
            file,
            `${path}.params.${k}`,
            `${v} is not a multiple of ${p.step} in ${p.min}..${p.max}`,
          );
      }
    });
  }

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

  // M10 slice 4: the world AI's actions, shocks, templates, and each template's blocs and leaders.
  {
    const W = data.foreign;
    for (const d of dupes(W.actions.map((x) => x.id)))
      err('duplicate-id', 'foreign', d, `duplicate world action "${d}"`);
    W.actions.forEach((x, i) => {
      needString('foreign', `actions.${i}.labelKey`, x.labelKey);
      if (x.effect.event !== undefined && !data.events.some((e) => e.id === x.effect.event))
        err(
          'dangling-ref',
          'foreign',
          `actions.${i}.effect.event`,
          `unknown event template "${x.effect.event}"`,
        );
    });
    for (const k of ['recession', 'commodity'] as const)
      if (!data.shocks.some((x) => x.id === W.shocks[k].shock))
        err('dangling-ref', 'foreign', `shocks.${k}.shock`, `unknown shock "${W.shocks[k].shock}"`);
    for (const t of data.nations) {
      const ids = new Set(t.neighbors.map((n) => n.id));
      t.neighbors.forEach((n, i) => {
        for (const a of Object.keys(n.leader))
          if (!data.archetypes.some((x) => x.id === a))
            err(
              'dangling-ref',
              `nations/${t.id}`,
              `neighbors.${i}.leader`,
              `unknown archetype "${a}"`,
            );
        if (W.goals[n.archetype] === undefined)
          err(
            'dangling-ref',
            'foreign',
            `goals.${n.archetype}`,
            'no default goals for this archetype',
          );
      });
      t.blocs.forEach((b, i) => {
        for (const id of [b.leader, ...b.members])
          if (!ids.has(id))
            err('dangling-ref', `nations/${t.id}`, `blocs.${i}`, `unknown neighbour "${id}"`);
      });
    }
  }
  // M10 slice 5: diplomacy acts, treaty templates, annexes, the act keys clauses name, and the
  // treaties each nation template starts with.
  {
    const D = data.diplomacy;
    for (const [what, ids] of [
      ['act', D.acts.map((x) => x.id)],
      ['treaty', D.treaties.map((x) => x.id)],
      ['annex', D.annexes.map((x) => x.id)],
    ] as const)
      for (const d of dupes([...ids]))
        err('duplicate-id', 'diplomacy', d, `duplicate ${what} "${d}"`);
    D.acts.forEach((x, i) => needString('diplomacy', `acts.${i}.labelKey`, x.labelKey));
    D.annexes.forEach((x, i) => needString('diplomacy', `annexes.${i}.labelKey`, x.labelKey));
    const verbIds = new Set(data.verbs.map((v) => v.id));
    const actKey = (k: string): boolean =>
      k.startsWith('diplomacy:') ? D.acts.some((x) => `diplomacy:${x.id}` === k) : verbIds.has(k);
    D.treaties.forEach((t, i) => {
      needString('diplomacy', `treaties.${i}.labelKey`, t.labelKey);
      t.clauses.forEach((c, j) => {
        needString('diplomacy', `treaties.${i}.clauses.${j}.labelKey`, c.labelKey);
        for (const k of c.breaksOn)
          if (!actKey(k))
            err(
              'dangling-ref',
              'diplomacy',
              `treaties.${i}.clauses.${j}.breaksOn`,
              `unknown act "${k}"`,
            );
      });
    });
    for (const k of D.pacts.honouredBy)
      if (!actKey(k)) err('dangling-ref', 'diplomacy', 'pacts.honouredBy', `unknown act "${k}"`);
    const def = D.acts.find((x) => x.id === D.defaultAct);
    if (!def || Object.keys(def.needs).length > 0)
      err('dangling-ref', 'diplomacy', 'defaultAct', 'the default act must exist and need nothing');
    // M10 slice 6a: summit issues, the crisis issues, and treaties an agreement signs.
    const SU = D.summits;
    for (const d of dupes(SU.issues.map((x) => x.id)))
      err('duplicate-id', 'diplomacy', d, 'duplicate summit issue "' + d + '"');
    SU.issues.forEach((x, i) => {
      needString('diplomacy', 'summits.issues.' + i + '.labelKey', x.labelKey);
      if (x.onAgree.treaty !== undefined && !D.treaties.some((t) => t.id === x.onAgree.treaty))
        err(
          'dangling-ref',
          'diplomacy',
          'summits.issues.' + i + '.onAgree.treaty',
          'unknown treaty "' + x.onAgree.treaty + '"',
        );
    });
    for (const id of SU.crisis.issues)
      if (!SU.issues.some((x) => x.id === id))
        err(
          'dangling-ref',
          'diplomacy',
          'summits.crisis.issues',
          'unknown summit issue "' + id + '"',
        );
    if (SU.crisis.threatsFrom > SU.crisis.rounds)
      err(
        'range',
        'diplomacy',
        'summits.crisis.threatsFrom',
        'threats would never come on the table',
      );
    if (!D.acts.some((x) => x.needs.treaty))
      err('dangling-ref', 'diplomacy', 'acts', 'no act proposes a treaty');
    for (const t of data.nations) {
      const ids = new Set(t.neighbors.map((n) => n.id));
      t.treaties.forEach((x, i) => {
        if (!D.treaties.some((y) => y.id === x.template))
          err('dangling-ref', `nations/${t.id}`, `treaties.${i}`, `unknown treaty "${x.template}"`);
        for (const p of x.parties)
          if (!ids.has(p))
            err('dangling-ref', `nations/${t.id}`, `treaties.${i}`, `unknown neighbour "${p}"`);
      });
    }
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
    // M10 slice 6b (D-118): the engine reads the lower chamber first and seats at most one upper.
    if (c.chambers[0]?.role !== 'lower')
      err('structure', file, 'chambers.0', 'the lower chamber must come first');
    if (c.chambers.filter((ch) => ch.role === 'upper').length > 1)
      err('structure', file, 'chambers', 'at most one upper chamber');
    if (c.procedure.filibuster && c.procedure.cloture === null)
      err('structure', file, 'procedure.cloture', 'a filibuster needs a cloture rule');
    if (c.procedure.filibuster && !c.chambers.some((ch) => ch.role === 'upper'))
      err('structure', file, 'procedure.filibuster', 'a filibuster needs an upper chamber');
    if (
      c.impeachment.enabled &&
      c.impeachment.trial !== 'court' &&
      !chamberIds.includes(c.impeachment.trial)
    )
      err(
        'dangling-ref',
        file,
        'impeachment.trial',
        `unknown trial chamber "${c.impeachment.trial}"`,
      );
    if (c.impeachment.enabled && !chamberIds.includes(c.impeachment.initiator))
      err('dangling-ref', file, 'impeachment.initiator', 'unknown initiating chamber');
    if (c.regime === 'presidential' && c.confidence.required)
      err('structure', file, 'confidence.required', 'a presidential regime has no confidence vote');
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

  // M4: verbs, synergies, the fallback resolver, and the actor engine.
  const verbIds = new Set(data.verbs.map((v) => v.id));
  const verbTags = new Set(data.verbs.flatMap((v) => v.tags));
  const rumorTemplates = new Set<string>([data.verbEngine.exposure.defaultRumor]);
  const allTierLists = (o: Partial<Record<string, readonly EffectDef[]>>): EffectDef[] =>
    Object.keys(o)
      .sort()
      .flatMap((k) => o[k] ?? []);
  const effectSources: [string, EffectDef[]][] = [
    ...data.verbs.map((v): [string, EffectDef[]] => [`verbs/${v.id}`, allTierLists(v.outcomes)]),
    ['verbengine', allTierLists(data.verbEngine.fallback.default)],
    ...Object.keys(data.verbEngine.fallback.byTag)
      .sort()
      .map((t): [string, EffectDef[]] => [
        `verbengine#fallback.byTag.${t}`,
        allTierLists(data.verbEngine.fallback.byTag[t] ?? {}),
      ]),
  ];
  for (const [, effects] of effectSources)
    for (const e of effects) if (e.effect === 'spawnRumor') rumorTemplates.add(e.template);
  for (const t of [...rumorTemplates].sort()) needString('verbs', `rumor.${t}`, `rumor.${t}`);
  needString('verbengine', 'fallback.flavorKey', data.verbEngine.fallback.flavorKey);
  for (const v of data.verbs) {
    if (v.flavorKey !== null) needString(`verbs/${v.id}`, 'flavorKey', v.flavorKey);
    for (const m of v.check.modifiers)
      if ('curve' in m && !data.telemetry.curves.some((c) => c.id === m.curve))
        err('dangling-ref', `verbs/${v.id}`, 'check.modifiers', `unknown curve "${m.curve}"`);
  }
  for (const d of dupes(data.synergies.map((s) => s.id)))
    err('duplicate-id', 'synergies', d, `duplicate synergy "${d}"`);
  for (const syn of data.synergies) {
    syn.when.forEach((w, i) => {
      if (w.verb !== undefined && !verbIds.has(w.verb))
        err('dangling-ref', `synergies/${syn.id}`, `when.${i}.verb`, `unknown verb "${w.verb}"`);
      if (w.tag !== undefined && !verbTags.has(w.tag))
        err('dangling-ref', `synergies/${syn.id}`, `when.${i}.tag`, `no verb has tag "${w.tag}"`);
    });
  }
  const minSynergies = 20;
  if (data.synergies.length < minSynergies)
    err('content', 'synergies', '', `section 6 needs at least ${minSynergies} synergy rules`);
  if (data.synergies.every((s) => (s.effect.checkModifier?.value ?? 0) >= 0))
    err('content', 'synergies', '', 'synergies must include negative rules (fatigue, backlash)');
  const A = data.actorEngine;
  for (const [goal, verbs] of Object.entries(A.goals.actions).sort())
    for (const v of verbs)
      if (!verbIds.has(v))
        err('dangling-ref', 'actors', `goals.actions.${goal}`, `unknown verb "${v}"`);
  for (const [role, verbs] of Object.entries(A.roles).sort())
    for (const v of verbs)
      if (!verbIds.has(v)) err('dangling-ref', 'actors', `roles.${role}`, `unknown verb "${v}"`);
  for (const n of data.nations)
    for (const c of [...n.cast, n.filler])
      if (c.party !== 'player' && A.roles[c.role] === undefined)
        warnings.push({
          rule: 'role-verbs',
          file: `nations/${n.id}`,
          path: 'cast',
          message: `role "${c.role}" has no verb list in actors.yaml; its actors never act`,
          suggestion: 'Add the role under roles: in actors/actors.yaml.',
        });
  // Verb-by-target coverage (section 1A rule 2): every pair has a non-empty outcome per tier.
  for (const tier of TIER_NAMES)
    if ((data.verbEngine.fallback.default[tier] ?? []).length === 0)
      err('fafo-coverage', 'verbengine', `fallback.default.${tier}`, 'fallback tier is empty');

  // M6 (section 15): sprouts and events must point at things that exist.
  const templateIds = new Set(data.events.map((e) => e.id));
  for (const d of dupes(data.events.map((e) => e.id)))
    err('duplicate-id', 'events', d, `duplicate event "${d}"`);
  for (const d of dupes(data.sprouts.map((x) => x.id)))
    err('duplicate-id', 'sprouts', d, `duplicate sprout "${d}"`);
  for (const e of data.events) needString(`events/${e.id}`, 'labelKey', e.labelKey);
  for (const e of data.events) {
    const intr = e.generator?.interrupt;
    if (!intr) continue;
    needString(`events/${e.id}`, 'generator.interrupt.promptKey', intr.promptKey);
    intr.options.forEach((o, i) =>
      needString(`events/${e.id}`, `generator.interrupt.options.${i}`, o.labelKey),
    );
  }
  for (const sp of data.sprouts)
    sp.emit.forEach((em, i) => {
      if ('event' in em && !templateIds.has(em.event))
        err(
          'dangling-ref',
          `sprouts/${sp.id}`,
          `emit.${i}`,
          `unknown event template "${em.event}"`,
        );
    });

  // Scenarios (section 15): every reference resolves; catastrophic ones have tripwires
  // (rule 2, the telegraph rule) built from warning templates.
  const scenarioIds = new Set(data.scenarios.map((x) => x.id));
  for (const d of dupes(data.scenarios.map((x) => x.id)))
    err('duplicate-id', 'scenarios', d, `duplicate scenario "${d}"`);
  const warningIds = new Set(data.events.filter((e) => e.warning).map((e) => e.id));
  for (const sc of data.scenarios) {
    const file = `scenarios/${sc.id}`;
    needString(file, 'labelKey', sc.labelKey);
    const states = new Set(Object.keys(sc.states));
    if (!states.has(sc.start)) err('dangling-ref', file, 'start', `unknown state "${sc.start}"`);
    let tripwires = 0;
    for (const [name, st] of Object.entries(sc.states)) {
      for (const t of st.transitions)
        if (!states.has(t.to))
          err('dangling-ref', file, `states.${name}`, `unknown state "${t.to}"`);
      for (const o of st.outs)
        if (!states.has(o.to))
          err('dangling-ref', file, `states.${name}.outs`, `unknown state "${o.to}"`);
      for (const t of st.tripwires) {
        if (!templateIds.has(t.event))
          err('dangling-ref', file, `states.${name}.tripwires`, `unknown event "${t.event}"`);
        else if (!warningIds.has(t.event))
          err(
            'telegraph',
            file,
            `states.${name}.tripwires`,
            `tripwire "${t.event}" is not a warning template`,
          );
        if (!st.irreversible) tripwires += 1;
      }
      // M10: a herald is sent on entry; a warning herald counts toward the telegraph rule.
      if (st.herald !== undefined) {
        if (!templateIds.has(st.herald))
          err('dangling-ref', file, `states.${name}.herald`, `unknown event "${st.herald}"`);
        else if (warningIds.has(st.herald) && !st.irreversible) tripwires += 1;
      }
      // M10 slice 6c: an entity effect names a role (or courts, player) and a field that kind has.
      for (const ef of st.onEnter) {
        if (!('entity' in ef)) continue;
        const ref = ef.entity.ref;
        const role = /^\{([a-zA-Z_]+)\}$/.exec(ref)?.[1];
        const kind = role !== undefined ? sc.roles[role]?.kind : ref;
        const fields =
          kind !== undefined
            ? (ENTITY_FIELDS as Record<string, readonly string[]>)[kind]
            : undefined;
        if (!fields) err('dangling-ref', file, `states.${name}.onEnter`, `unknown entity "${ref}"`);
        else if (!fields.includes(ef.entity.field))
          err(
            'structure',
            file,
            `states.${name}.onEnter`,
            `a ${kind} has no field "${ef.entity.field}"`,
          );
      }
      if (st.outcome?.event && !templateIds.has(st.outcome.event))
        err('dangling-ref', file, `states.${name}.outcome`, `unknown event "${st.outcome.event}"`);
    }
    const irreversible = Object.values(sc.states).some((st) => st.irreversible);
    if (sc.catastrophic && (tripwires === 0 || !irreversible))
      err(
        'telegraph',
        file,
        'states',
        'a catastrophic scenario needs tripwires before an irreversible state',
      );
  }
  for (const c of data.clauses)
    for (const e of c.effects)
      if (e.startScenario && !scenarioIds.has(e.startScenario))
        err('dangling-ref', `clauses/${c.id}`, 'effects', `unknown scenario "${e.startScenario}"`);
  for (const sp of data.sprouts)
    sp.emit.forEach((em, i) => {
      if ('startScenario' in em && !scenarioIds.has(em.startScenario.id))
        err(
          'dangling-ref',
          `sprouts/${sp.id}`,
          `emit.${i}`,
          `unknown scenario "${em.startScenario.id}"`,
        );
    });

  // Orphan flags: planted but never read. Readers are check modifiers, sprout conditions and
  // chance modifiers, and condition strings (`flag:key`). One warning per (file, flag family).
  const readFamilies = new Set<string>(data.checks.flagModifiers.map((m) => flagFamily(m.flag)));
  const conditionFlags = (text: string): void => {
    for (const m of text.matchAll(/flag:([A-Za-z0-9_:{}]+)/g))
      if (m[1]) readFamilies.add(flagFamily(m[1]));
  };
  for (const sp of data.sprouts) {
    for (const c of sp.when.all) {
      if ('flag' in c) readFamilies.add(flagFamily(c.flag.key));
      if ('condition' in c) conditionFlags(c.condition);
    }
    for (const m of sp.chance.modifiers) if ('flag' in m) readFamilies.add(flagFamily(m.flag));
  }
  for (const c of data.clauses)
    for (const e of c.effects) {
      if (e.requires) conditionFlags(e.requires);
      if (e.if) conditionFlags(e.if);
    }
  for (const e of data.events) {
    if (e.generator?.requires) conditionFlags(e.generator.requires);
    for (const m of e.generator?.multipliers ?? []) conditionFlags(m.when);
  }
  for (const sc of data.scenarios) {
    if (sc.trigger) {
      conditionFlags(sc.trigger.when);
      for (const m of sc.trigger.chance.modifiers) conditionFlags(m.when);
    }
    for (const st of Object.values(sc.states))
      for (const t of st.transitions) {
        conditionFlags(t.when);
        for (const m of t.chance.modifiers) conditionFlags(m.when);
      }
  }
  const planted: [string, string][] = [];
  for (const sc of data.scenarios)
    for (const st of Object.values(sc.states))
      for (const ef of st.onEnter)
        if ('plantFlag' in ef) planted.push([`scenarios/${sc.id}`, ef.plantFlag.key]);
  for (const c of data.clauses)
    for (const e of c.effects) if (e.plantFlag) planted.push([`clauses/${c.id}`, e.plantFlag.key]);
  for (const sp of data.sprouts)
    for (const em of sp.emit)
      if ('plantFlag' in em) planted.push([`sprouts/${sp.id}`, em.plantFlag.key]);
  for (const ev of data.events)
    for (const ef of ev.effects)
      if ('plantFlag' in ef) planted.push([`events/${ev.id}`, ef.plantFlag.key]);
  for (const [file, effects] of effectSources)
    for (const e of effects) if (e.effect === 'plantFlag') planted.push([file, e.key]);
  for (const syn of data.synergies)
    if (syn.effect.plantFlag !== undefined)
      planted.push([`synergies/${syn.id}`, syn.effect.plantFlag]);
  const warned = new Set<string>();
  for (const [file, key] of planted) {
    const fam = flagFamily(key);
    if (readFamilies.has(fam) || warned.has(`${file}|${fam}`)) continue;
    warned.add(`${file}|${fam}`);
    // Section 15 rule 3 (M6): an orphan flag is an error.
    err(
      'orphan-flag',
      file,
      'effects',
      `flag "${key}" is planted but nothing reads it`,
      'Add a sprout, check modifier, or scenario condition that reads it.',
    );
  }

  // Section 15 rule 1: no purely good option. A verb costs something or exposes the actor;
  // a clause has losers or costs money to enforce.
  for (const v of data.verbs) {
    const c = v.cost;
    const paid =
      c.attention +
      c.capital +
      c.budget +
      Object.values(c.capitals).reduce((n: number, x) => n + (x ?? 0), 0);
    if (paid <= 0 && v.exposure.base <= 0)
      err(
        'no-free-lunch',
        `verbs/${v.id}`,
        'cost',
        'a verb with no cost and no exposure is purely good',
      );
  }
  for (const c of data.clauses)
    if (c.losers.length === 0 && c.enforcement.cost <= 0)
      err(
        'no-free-lunch',
        `clauses/${c.id}`,
        'losers',
        'a clause with no losers and no enforcement cost is purely good',
      );

  // M8 information warfare (section 14): sources, topics, and the overreaction verbs.
  for (const d of dupes(data.info.sources.map((x) => x.id)))
    err('duplicate-id', 'info', `sources.${d}`, `duplicate source "${d}"`);
  for (const d of dupes(data.info.topics.map((x) => x.id)))
    err('duplicate-id', 'info', `topics.${d}`, `duplicate topic "${d}"`);
  data.info.sources.forEach((x, i) => {
    needString('info', `sources.${i}.labelKey`, x.labelKey);
    const [lo, hi] = x.reliability;
    if (!(lo > 0 && hi < 1 && lo <= hi))
      err('range', 'info', `sources.${i}.reliability`, 'reliability must lie inside (0, 1)');
  });
  if (new Set(data.info.sources.map((x) => x.group)).size < 2)
    err('structure', 'info', 'sources', 'cross-checks need at least two independence groups');
  data.info.topics.forEach((x, i) => {
    needString('info', `topics.${i}.labelKey`, `${x.labelKey}.yes`);
    needString('info', `topics.${i}.labelKey`, `${x.labelKey}.no`);
    if (x.scenario !== undefined && !data.scenarios.some((sc) => sc.id === x.scenario))
      err('dangling-ref', 'info', `topics.${i}.scenario`, `unknown scenario "${x.scenario}"`);
  });
  for (const v of data.info.overreaction.verbs)
    if (!data.verbs.some((x) => x.id === v))
      err('dangling-ref', 'info', 'overreaction.verbs', `unknown verb "${v}"`);
  // M8 press (section 14, Y5).
  const PR = data.press;
  for (const d of dupes(PR.outlets.map((x) => x.id)))
    err('duplicate-id', 'press', `outlets.${d}`, `duplicate outlet "${d}"`);
  const factionKinds = new Set(data.nations.flatMap((n) => n.factions.map((f) => f.kind)));
  PR.outlets.forEach((o, i) => {
    needString('press', `outlets.${i}.labelKey`, o.labelKey);
    if (
      o.owner.startsWith('faction:') &&
      !factionKinds.has(o.owner.slice('faction:'.length) as never)
    )
      err('dangling-ref', 'press', `outlets.${i}.owner`, `no nation has a faction "${o.owner}"`);
  });
  const circulation = PR.outlets.reduce((n, o) => n + o.circulation, 0);
  if (Math.abs(circulation - 1) > 0.01)
    err('range', 'press', 'outlets', `circulation must sum to 1 (is ${circulation})`);
  if (!data.events.some((e) => e.id === PR.actions.pressConference.template))
    err('dangling-ref', 'press', 'actions.pressConference.template', 'unknown event template');
  for (const t of ['hostile', 'neutral', 'friendly'])
    needString('press', 'headline', `headline.kicker.${t}`);

  // M9 dossier (section 16): verb signals name real axes; situations parse as conditions.
  for (const v of data.verbs)
    for (const axis of Object.keys(v.dossierSignals))
      if (!(AXIS_IDS as readonly string[]).includes(axis))
        err('dangling-ref', `verbs/${v.id}`, 'dossierSignals', `unknown dossier axis "${axis}"`);
  const groups = data.dossier.sequence.targetGroups;
  for (const kind of [
    'actor',
    'party',
    'faction',
    'nation',
    'institution',
    'region',
    'bill',
    'public',
    'secret',
  ])
    if (groups[kind] === undefined)
      err('structure', 'dossier', 'sequence.targetGroups', `no target group for "${kind}"`);
  data.dossier.institutionalWitness.forEach((w, i) => {
    if (!data.verbs.some((v) => w.tags.some((t) => v.tags.includes(t))))
      err(
        'dangling-ref',
        'dossier',
        `institutionalWitness.${i}.tags`,
        'no verb carries these tags',
      );
  });

  // M9 difficulty (section 17): every template, scenario, and string it names exists.
  {
    const T = data.difficulty.tension;
    const L = data.difficulty.quotas.ladder;
    const eventRefs: [string, string][] = [
      ['tension.defaultKind.warning', T.defaultKind.warning],
      ['tension.defaultKind.breakpoint', T.defaultKind.breakpoint],
      ...Object.entries(T.byKind).flatMap(([k, v]): [string, string][] => [
        [`tension.byKind.${k}.warning`, v.warning],
        [`tension.byKind.${k}.breakpoint`, v.breakpoint],
      ]),
      ...L.warning.map((w, i): [string, string] => [`quotas.ladder.warning.${i}`, w]),
      ['quotas.ladder.noConfidence', L.noConfidence],
      ['quotas.ladder.spillThreat', L.spillThreat],
      ['quotas.ladder.imf', L.imf],
      ['quotas.ladder.militaryUltimatum', L.militaryUltimatum],
      ['quotas.ladder.forcedElection', L.forcedElection],
    ];
    for (const [path, id] of eventRefs)
      if (!data.events.some((e) => e.id === id))
        err('dangling-ref', 'difficulty', path, `unknown event template "${id}"`);
    for (const n of data.nations)
      for (const id of Object.keys(n.demandLines ?? {}))
        if (!T.demands.some((d) => d.id === id))
          err('dangling-ref', `nations/${n.id}`, `demandLines.${id}`, `unknown demand "${id}"`);
    const scenarioRefs: [string, string][] = [
      ...Object.entries(T.byKind).flatMap(([k, v]): [string, string][] =>
        v.scenario ? [[`tension.byKind.${k}.scenario`, v.scenario]] : [],
      ),
      ...Object.entries(data.difficulty.tiers).flatMap(([tier, v]) =>
        v.start.crises.map((c, i): [string, string] => [`tiers.${tier}.start.crises.${i}`, c]),
      ),
      ...(data.difficulty.quotas.ladder.spillScenario !== undefined
        ? [
            ['quotas.ladder.spillScenario', data.difficulty.quotas.ladder.spillScenario] as [
              string,
              string,
            ],
          ]
        : []),
    ];
    for (const [path, id] of scenarioRefs)
      if (!data.scenarios.some((sc) => sc.id === id))
        err('dangling-ref', 'difficulty', path, `unknown scenario "${id}"`);
    for (const k of Object.keys(T.byKind))
      needString('difficulty', `tension.byKind.${k}`, `decision.ultimatum.${k}`);
    needString('difficulty', 'tension.ultimatum', 'option.meet_demands');
    needString('difficulty', 'tension.ultimatum', 'option.refuse_demands');
    for (const m of data.difficulty.quotas.metrics)
      if (m.id !== 'coalitionCohesion' && m.path === undefined)
        err('structure', 'difficulty', `quotas.metrics.${m.id}`, 'a quota metric needs a path');
  }

  // M9 rivals (section 16): answers name real verb categories and verbs.
  const categories = new Set(data.verbs.map((v) => v.category));
  data.dossier.rivals.answers.forEach((a, i) => {
    if (!categories.has(a.category))
      err(
        'dangling-ref',
        'dossier',
        `rivals.answers.${i}.category`,
        `no verb has category "${a.category}"`,
      );
    for (const v of a.verbs)
      if (!data.verbs.some((x) => x.id === v))
        err('dangling-ref', 'dossier', `rivals.answers.${i}.verbs`, `unknown verb "${v}"`);
  });

  // M9 baits (section 16): a real interrupt never drawn by chance, a tell, a non-habitual
  // alternative listed first (the default), and a trap that becomes a story.
  for (const d of dupes(data.baits.map((b) => b.id)))
    err('duplicate-id', `baits/${d}`, 'id', `duplicate bait id "${d}"`);
  for (const b of data.baits) {
    const file = `baits/${b.id}`;
    needString(file, 'labelKey', b.labelKey);
    needString(file, 'tellKey', b.tellKey);
    if (b.when.gte === undefined && b.when.lte === undefined)
      err('structure', file, 'when', 'a bait needs gte or lte on its axis');
    const t = data.events.find((e) => e.id === b.template);
    const opts = t?.generator?.interrupt?.options ?? [];
    if (!t) err('dangling-ref', file, 'template', `unknown event "${b.template}"`);
    else if (opts.length < 2)
      err('structure', file, 'template', `"${b.template}" needs an interrupt with two options`);
    else {
      if ((t.generator?.weight ?? 0) !== 0)
        err('structure', file, 'template', `"${b.template}" must have generator weight 0`);
      if (!opts.some((o) => o.id === b.habitOption))
        err('dangling-ref', file, 'habitOption', `"${b.habitOption}" is not an option`);
      if (opts[0]?.id === b.habitOption)
        err('structure', file, 'habitOption', 'the habit option must not be first (the default)');
    }
    if (!data.events.some((e) => e.id === b.trap.template))
      err('dangling-ref', file, 'trap.template', `unknown event "${b.trap.template}"`);
  }

  // M9 counters (section 16): real templates, verbs, and tags; three channels only (schema).
  const eventIds = new Set(data.events.map((e) => e.id));
  for (const d of dupes(data.counters.map((c) => c.id)))
    err('duplicate-id', `counters/${d}`, 'id', `duplicate counter id "${d}"`);
  for (const c of data.counters) {
    const file = `counters/${c.id}`;
    needString(file, 'labelKey', c.labelKey);
    if (c.when.gte === undefined && c.when.lte === undefined)
      err('structure', file, 'when', 'a counter needs gte or lte on its axis');
    if (c.telegraph && !eventIds.has(c.telegraph.template))
      err('dangling-ref', file, 'telegraph.template', `unknown event "${c.telegraph.template}"`);
    c.channels.forEach((ch, i) => {
      const path = `channels.${i}`;
      if (ch.type === 'eventWeight' && !eventIds.has(ch.template))
        err('dangling-ref', file, `${path}.template`, `unknown event "${ch.template}"`);
      if (ch.type === 'eventWeight' && !data.events.find((e) => e.id === ch.template)?.generator)
        err(
          'structure',
          file,
          `${path}.template`,
          `"${ch.template}" is never drawn by the generator`,
        );
      if (ch.type === 'npcAction' && !verbIds.has(ch.verb))
        err('dangling-ref', file, `${path}.verb`, `unknown verb "${ch.verb}"`);
      if (ch.type === 'checkModifier') {
        for (const v of ch.verbs)
          if (!verbIds.has(v)) err('dangling-ref', file, `${path}.verbs`, `unknown verb "${v}"`);
        // A tag no verb carries matches nothing (a verb file was removed): a warning, so removing
        // a verb never needs a code or counter change (section 6 acceptance 4).
        for (const t of ch.tags)
          if (!verbTags.has(t))
            warnings.push({
              rule: 'unused-tag',
              file,
              path: `${path}.tags`,
              message: `no verb has tag "${t}"; this modifier matches nothing`,
              suggestion: null,
            });
      }
    });
  }

  // M8 secrets and leaks.
  for (const [path, id] of [
    ['leaks.scandalTemplate', data.info.leaks.scandalTemplate],
    ['handling.preempt.template', data.info.handling.preempt.template],
  ] as const)
    if (!data.events.some((e) => e.id === id))
      err('dangling-ref', 'info', path, `unknown event template "${id}"`);
  needString('info', 'leaks.rumorTopic', `rumor.${data.info.leaks.rumorTopic}`);

  const R = data.info.rumors;
  R.seeds.forEach((x, i) => needString('info', `rumors.seeds.${i}.topic`, `rumor.${x.topic}`));
  R.selfFulfilling.forEach((x, i) => {
    needString('info', `rumors.selfFulfilling.${i}.topic`, `rumor.${x.topic}`);
    if (!data.scenarios.some((sc) => sc.id === x.scenario))
      err(
        'dangling-ref',
        'info',
        `rumors.selfFulfilling.${i}.scenario`,
        `unknown scenario "${x.scenario}"`,
      );
  });
  needString(
    'info',
    'rumors.responses.counter.decoyTopic',
    `rumor.${R.responses.counter.decoyTopic}`,
  );
  if (data.info.reports.perBriefing.min > data.info.reports.perBriefing.max)
    err('range', 'info', 'reports.perBriefing', 'min exceeds max');

  // M7 FAFO UI lint (section 1A): no value-judging labels.
  errors.push(...lintUiLabels(data));

  return { errors, warnings };
}
