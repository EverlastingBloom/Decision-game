/**
 * The single check resolver (section 5). Every uncertain outcome goes through here.
 *
 * Pipeline: build CheckSpec -> collect modifiers -> pressure score P -> probability p via the
 * logistic table -> roll on a fork of the 'checks' stream keyed by stable inputs -> tier ->
 * CheckResolved with the full modifier breakdown. Dice are the last step; state does the work.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { hashParts, hashToUnit } from '../hash';
import { clamp, detLn, logistic } from '../math';
import { rngStream } from '../rng';
import type { ActorId, Tick } from '../state/ids';
import type {
  DifficultyTier,
  ObservationLevel,
  SkillName,
  TargetRef,
  WorldState,
} from '../state/types';
import { curveValue, findCurve, readMetric } from '../telemetry';
import { label } from '../text';

/** Difficulty classes (Lobotomy Corporation naming, section 5); penalties live in content. */
export const DIFFICULTY_CLASS_IDS = ['ZAYIN', 'TETH', 'HE', 'WAW', 'ALEPH'] as const;
export type DifficultyClass = (typeof DIFFICULTY_CLASS_IDS)[number];
export type Tier = 'critical_success' | 'success' | 'partial' | 'failure' | 'critical_failure';
export const TIERS: readonly Tier[] = [
  'critical_success',
  'success',
  'partial',
  'failure',
  'critical_failure',
];

/** Which term of the pressure formula a modifier belongs to. */
export type ModifierTerm = 'T' | 'S' | 'C' | 'I' | 'F' | 'R' | 'D' | 'A' | 'V' | 'Y7';

export interface CheckModifier {
  term: ModifierTerm;
  source: string;
  label: string;
  value: number;
  visibleToPlayer: boolean;
}

/** SPEC: CheckSpec (section 5, step 1). */
export interface CheckSpec {
  id: string;
  kind: string;
  /** Acting actor (the player leader is also an actor). */
  actor: ActorId;
  target: TargetRef | null;
  base: number;
  difficultyClass: DifficultyClass;
  tags: string[];
  stakes: number;
}

/** What the caller knows about the attempt; the resolver turns it into labelled modifiers. */
export interface CheckInputs {
  /** Telemetry curve ids (and optional weights) to evaluate against current state. */
  curves: { curve: string; weight?: number }[];
  skill: SkillName | null;
  capitalSpent: number;
  /** Observation level of the relevant target (drives I_intel and the odds display). */
  observation: ObservationLevel;
  /** Extra hidden resistance beyond what the target's traits imply (grudges, price mismatch). */
  extraResistance: Omit<CheckModifier, 'term'>[];
  /** Adaptive dossier penalty A_adapt (section 16), already capped by the caller. */
  adapt: number;
  /**
   * Labelled A_adapt terms from active counters (M9, section 16), already capped by the
   * caller (`dossier/counters.ts` adaptTerms). Values are negative.
   */
  adaptTerms?: { source: string; label: string; value: number }[];
  /**
   * Further labelled modifiers the caller computed (target traits, grudges, synergies, plan
   * rigidity, contest counter-pressure). Added as given; zero values are omitted.
   */
  extra?: CheckModifier[];
}

export interface CheckOdds {
  P: number;
  p: number;
  modifiers: CheckModifier[];
}

export interface CheckResult extends CheckOdds {
  spec: CheckSpec;
  r: number;
  tier: Tier;
  forkKey: string;
  tick: Tick;
}

const SMALL = 1e-9;

function push(out: CheckModifier[], m: CheckModifier): void {
  if (Math.abs(m.value) > SMALL) out.push(m);
}

/** C_spent = scale * ln(1 + spent / divisor), deterministic ln (section 5). */
export function capitalModifier(spent: number, content: ContentBundle): number {
  const c = content.checks.capital;
  return spent > 0 ? c.scale * detLn(1 + spent / c.divisor) : 0;
}

/** Skill 0..100 scaled to -10..+10. */
export function skillModifier(skill: number, content: ContentBundle): number {
  const s = content.checks.skill;
  return (skill - s.center) / s.divisor;
}

const patternCache = new Map<string, RegExp>();

function escapeRe(x: string): string {
  return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Does a flag key match a pattern? A `{x}` segment matches one or more key segments, so
 * `scandal:{a}` matches `scandal:act:ilsa_varenko` (ids carry their own colon).
 * The cache is a pure memo of the pattern's regular expression.
 */
export function flagMatches(pattern: string, key: string): boolean {
  let re = patternCache.get(pattern);
  if (!re) {
    const body = pattern
      .split(':')
      .map((seg) => (/^\{.*\}$/.test(seg) ? '.+' : escapeRe(seg)))
      .join(':');
    re = new RegExp(`^${body}$`);
    patternCache.set(pattern, re);
  }
  return re.test(key);
}

function targetId(t: TargetRef | null): string | null {
  return t === null ? null : String(t.id);
}

/**
 * Collect every modifier for a check from state (section 5, step 2). Zero-valued terms are
 * omitted so the breakdown lists only what actually moved the odds.
 */
export function collectModifiers(
  s: WorldState,
  content: ContentBundle,
  spec: CheckSpec,
  inputs: CheckInputs,
): CheckModifier[] {
  const out: CheckModifier[] = [];
  const C = content.checks;
  const tier = content.difficulty.tiers[s.difficulty.tier];

  // T_i: telemetry curves
  for (const c of inputs.curves) {
    const def = findCurve(content, c.curve);
    push(out, {
      term: 'T',
      source: `curve:${def.id}`,
      label: label(`mod.curve.${def.id}`),
      value: curveValue(def, readMetric(s, def.metric)) * (c.weight ?? 1),
      visibleToPlayer: true,
    });
  }
  // S: acting actor's skill
  const actor = s.actors[spec.actor];
  if (inputs.skill && actor)
    push(out, {
      term: 'S',
      source: `skill:${inputs.skill}`,
      label: label('mod.skill', { skill: label(`skill.${inputs.skill}`) }),
      value: skillModifier(actor.skills[inputs.skill], content),
      visibleToPlayer: true,
    });
  // C_spent
  push(out, {
    term: 'C',
    source: 'capital',
    label: label('mod.capital'),
    value: capitalModifier(inputs.capitalSpent, content),
    visibleToPlayer: true,
  });
  // I_intel
  push(out, {
    term: 'I',
    source: 'intel',
    label: label('mod.knowledge'),
    value: C.intelByLevel[inputs.observation] ?? 0,
    visibleToPlayer: true,
  });
  // F_flags
  const tid = targetId(spec.target);
  const flagIds = Object.keys(s.flags.byId).sort();
  for (const fm of C.flagModifiers) {
    if (!fm.tags.some((t) => spec.tags.includes(t))) continue;
    for (const fid of flagIds) {
      const f = s.flags.byId[fid as keyof typeof s.flags.byId];
      if (!f || !flagMatches(fm.flag, f.key)) continue;
      if (fm.requireTargetSubject && (tid === null || !f.subjects.some((x) => x === tid))) continue;
      if (fm.requireActorSubject && !f.subjects.some((x) => x === spec.actor)) continue;
      push(out, {
        term: 'F',
        source: `flag:${f.key}`,
        label: label(fm.labelKey),
        value: fm.scaleByStrength ? fm.value * f.strength : fm.value,
        visibleToPlayer: f.visible,
      });
    }
  }
  // R_hidden: target's ideological rigidity (scaled by tier) plus caller-supplied resistance
  if (spec.target?.kind === 'actor') {
    const t = s.actors[spec.target.id];
    if (t) {
      push(out, {
        term: 'R',
        source: 'trait:ideologyRigidity',
        label: label('mod.convictions'),
        value:
          -t.traits.ideologyRigidity *
          C.hiddenResistance.rigidityPerPoint *
          tier.hiddenResistanceScale,
        visibleToPlayer: false,
      });
    }
  }
  for (const r of inputs.extraResistance)
    push(out, { ...r, term: 'R', value: -Math.abs(r.value) * tier.hiddenResistanceScale });
  for (const m of inputs.extra ?? [])
    push(out, { ...m, value: m.term === 'R' ? m.value * tier.hiddenResistanceScale : m.value });
  // D_class
  push(out, {
    term: 'D',
    source: `class:${spec.difficultyClass}`,
    label: label('mod.difficulty', { class: spec.difficultyClass }),
    value: -C.difficultyClasses[spec.difficultyClass],
    visibleToPlayer: true,
  });
  // A_adapt
  push(out, {
    term: 'A',
    source: 'dossier',
    label: label('mod.seenBefore'),
    value: -Math.abs(inputs.adapt),
    visibleToPlayer: false,
  });
  for (const t of inputs.adaptTerms ?? [])
    push(out, {
      term: 'A',
      source: t.source,
      label: t.label,
      value: -Math.abs(t.value),
      visibleToPlayer: false,
    });
  // Y7: the leader's health and burnout
  if (spec.actor === s.player.actorId) {
    const P = C.personal;
    push(out, {
      term: 'Y7',
      source: 'player:burnout',
      label: label('mod.exhaustion'),
      value: -P.burnoutPerPoint * Math.max(0, s.player.burnout - P.burnoutThreshold),
      visibleToPlayer: true,
    });
    push(out, {
      term: 'Y7',
      source: 'player:health',
      label: label('mod.health'),
      value: -P.healthPerPoint * Math.max(0, P.healthThreshold - s.player.health),
      visibleToPlayer: true,
    });
  }
  return out;
}

/** P and p from base + modifiers (section 5, steps 3-4). Pure. */
export function computeOdds(
  base: number,
  modifiers: readonly CheckModifier[],
  content: ContentBundle,
): CheckOdds {
  const C = content.checks;
  const P = modifiers.reduce((acc, m) => acc + m.value, base);
  const p = C.pMin + (C.pMax - C.pMin) * logistic(P / C.k);
  return { P, p, modifiers: [...modifiers] };
}

/** Map a uniform roll to an outcome tier (section 5 table). */
export function tierFor(r: number, p: number, content: ContentBundle): Tier {
  const t = content.checks.tiers;
  if (r < t.criticalSuccess * p) return 'critical_success';
  if (r < p) return 'success';
  if (r < p + t.partialBand * (1 - p)) return 'partial';
  if (r < 1 - t.criticalFailure * (1 - p)) return 'failure';
  return 'critical_failure';
}

/** Stable fork key (section 17 anti-save-scum): same situation and command, same roll. */
export function checkForkKey(s: WorldState, spec: CheckSpec): string {
  return `t${s.tick}|a${spec.actor}|k${spec.kind}|x${targetId(spec.target) ?? '-'}|c${s.player.commandSeq}|i${spec.id}`;
}

/**
 * Resolve a check on a state draft you own. The roll comes from a fork of the 'checks' stream
 * keyed by stable inputs, so it never depends on how many checks happened before (no
 * rubber-banding, no reload re-rolls). Volatility adds a small +-V term drawn from the same fork.
 */
export function resolveCheck(
  s: WorldState,
  content: ContentBundle,
  spec: CheckSpec,
  inputs: CheckInputs,
): CheckResult {
  const modifiers = collectModifiers(s, content, spec, inputs);
  const forkKey = checkForkKey(s, spec);
  const fork = rngStream(s.rng, 'checks').fork(forkKey);
  const C = content.checks;
  const V =
    C.volatility.perPoint *
    s.world.volatility *
    content.difficulty.tiers[s.difficulty.tier].volatilityScale;
  const v = (fork.next() * 2 - 1) * V;
  if (Math.abs(v) >= C.volatility.minShown)
    modifiers.push({
      term: 'V',
      source: 'volatility',
      label: label('mod.volatile'),
      value: v,
      visibleToPlayer: false,
    });
  const odds = computeOdds(spec.base, modifiers, content);
  const r = fork.next();
  return { ...odds, spec, r, tier: tierFor(r, odds.p, content), forkKey, tick: s.tick };
}

// ---------------------------------------------------------------------------------------------
// Fog of odds (section 5): what the player may see
// ---------------------------------------------------------------------------------------------

export type OddsDisplay =
  | { level: 0; kind: 'word'; wordKey: string }
  | { level: 1 | 2; kind: 'band'; lo: number; hi: number }
  | { level: 3; kind: 'point'; value: number }
  | { level: 4; kind: 'exact'; value: number };

export interface ShownModifier {
  label: string;
  /** null renders as "?" (hidden until revealed). */
  value: number | null;
}

/** Observation level after difficulty-tier generosity and caps (section 17). */
export function effectiveOddsLevel(
  level: ObservationLevel,
  tier: DifficultyTier,
  content: ContentBundle,
): ObservationLevel {
  const t = content.difficulty.tiers[tier];
  return clamp(Math.min(level + t.oddsLevelShift, t.oddsLevelCap), 0, 4) as ObservationLevel;
}

/**
 * Display odds for observation `level` (already tier-adjusted). Noise derives from
 * hash(checkId, tick, level), so reopening a screen never re-rolls the uncertainty, and the
 * shown band always contains the true value (fog, not lies).
 */
export function displayOdds(
  p: number,
  checkId: string,
  tick: Tick,
  level: ObservationLevel,
  content: ContentBundle,
): OddsDisplay {
  const O = content.checks.odds;
  const h = hashToUnit('odds', checkId, tick, level);
  const pct = p * 100;
  if (level === 0) {
    const w = O.words.find((x) => p >= x.min) ?? O.words[O.words.length - 1];
    return { level: 0, kind: 'word', wordKey: w?.key ?? '' };
  }
  if (level === 1 || level === 2) {
    const width = O.bandWidthByLevel[level];
    const lo = Math.round(clamp(pct - width * h, 0, 100 - width));
    return { level, kind: 'band', lo, hi: lo + width };
  }
  if (level === 3)
    return {
      level: 3,
      kind: 'point',
      value: Math.round(clamp(pct + (h * 2 - 1) * O.pointError, 0, 100)),
    };
  return { level: 4, kind: 'exact', value: Math.round(pct * 10) / 10 };
}

/** Modifier lines for the "why" tooltip: hidden ones show "?" until level 4. */
export function displayModifiers(
  mods: readonly CheckModifier[],
  level: ObservationLevel,
): ShownModifier[] {
  return mods.map((m) => ({
    label: m.visibleToPlayer || level >= 4 ? m.label : '?',
    value: m.visibleToPlayer || level >= 4 ? Math.round(m.value * 10) / 10 : null,
  }));
}

/** Stable id for a check from its parts (used when callers do not name checks). */
export function checkIdFor(kind: string, actor: string, target: string | null, tick: Tick): string {
  return `chk:${hashParts(kind, actor, target, tick).toString(16)}`;
}
