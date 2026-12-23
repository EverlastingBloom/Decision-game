/**
 * Tension meters (section 17): every faction's hidden meltdown counter.
 *
 *   dT = k.neglect * neglect + k.grievance * sum(grievances) + k.provocation * provocations
 *        + k.unmetDemand * demands - k.relief * reliefs - k.damping * (T - dampingFrom)+ * rate
 *
 * - Neglect ramps up (to 1 over `neglectCap` cycles) once the faction has gone `neglectAfter`
 *   cycles without your attention (an agenda focus or any act aimed at it or its people) while it
 *   has an unmet demand.
 * - Provocations (hostile or coercive acts aimed at it or its people) also leave grievances,
 *   which fade. Reliefs are rewards, concessions, and meetings that did not go badly.
 * - Standing demands open while their content condition holds and are met when it stops. A nation
 *   may move the line at which one opens (`demandLines`, D-137).
 * - Lines fire once per crossing (with hysteresis): 40 a hint (check penalties against them, and
 *   the mood icon the view already shows from observation 2), 60 a warning story, 80 an
 *   ultimatum (a decision with a deadline in player actions; refusing is the default, also when
 *   Resolution begins with it unanswered, so play never stalls), 100 a breakpoint by faction kind (a strike, capital flight, the army's coup plot),
 *   after which tension vents and a cooldown runs.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { emitTemplate } from '../flags/templates';
import { clamp, roundTo } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { startScenario } from '../scenarios';
import { brand, type DecisionId, type FactionId } from '../state/ids';
import type {
  Decision,
  Faction,
  OutcomeTier,
  QueuedVerb,
  TargetRef,
  TensionMeter,
  WorldState,
} from '../state/types';
import type { CheckModifier } from '../checks';
import { factionOf } from '../verbs/targets';
import { label } from '../text';

const ULTIMATUM = 'ultimatum:';

function kindOf(content: ContentBundle, f: Faction) {
  const T = content.difficulty.tension;
  return T.byKind[f.kind] ?? T.defaultKind;
}

/** A player act aimed at a faction or its people: attention, provocation, relief. */
export function tensionAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  tier: OutcomeTier,
): void {
  if (item.side !== 'player') return;
  const fid = factionOf(s, item.target);
  const m = fid ? s.tension[fid] : undefined;
  const f = fid ? s.factions[fid] : undefined;
  const def = content.verbs.find((v) => v.id === item.verb);
  if (!fid || !m || !f || !def) return;
  const T = content.difficulty.tension;
  m.neglectCycles = 0;
  m.lastAttendedTick = s.tick;
  if (def.tags.some((t) => T.provokeTags.includes(t))) {
    m.provocation += 1;
    const g = f.grievances.find((x) => x.id === 'provoked');
    if (g) g.weight = roundTo(g.weight + T.grievancePerProvocation, 3);
    else
      f.grievances.push({
        id: 'provoked',
        area: item.verb,
        weight: T.grievancePerProvocation,
        sinceTick: s.tick,
      });
  }
  const wentBadly = tier === 'failure' || tier === 'critical_failure';
  if (!wentBadly && def.tags.some((t) => T.reliefTags.includes(t))) m.relief += 1;
}

/** Above the hint line their mood costs you on checks against them (hidden, labelled). */
export function tensionHint(
  s: WorldState,
  content: ContentBundle,
  target: TargetRef,
): CheckModifier | null {
  const fid = factionOf(s, target);
  const v = fid ? (s.tension[fid]?.value ?? 0) : 0;
  const T = content.difficulty.tension;
  if (!fid || v < T.thresholds.hint) return null;
  return {
    term: 'R',
    source: `tension:${fid}`,
    label: label('mod.restless'),
    value: -roundTo(Math.min(T.hint.cap, T.hint.perPoint * (v - T.thresholds.hint)), 3),
    visibleToPlayer: false,
  };
}

function holds(s: WorldState, when: string): boolean {
  return evaluate(parseConditionCached(when), { state: s, events: [], plan: null });
}

/** Open the ultimatum decision for a faction (one at a time). */
function openUltimatum(
  s: WorldState,
  content: ContentBundle,
  f: Faction,
  cause: GameEvent | null,
): void {
  if (s.pendingDecisions.some((d) => d.kind === `${ULTIMATUM}${f.id}`)) return;
  const U = content.difficulty.tension.ultimatum;
  const d: Decision = {
    id: brand<DecisionId>(`dec:ultimatum:${s.butterfly.nextSeq++}`),
    kind: `${ULTIMATUM}${f.id}`,
    promptKey: `decision.ultimatum.${content.difficulty.tension.byKind[f.kind] ? f.kind : 'unions'}`,
    options: [
      { id: 'refuse', labelKey: 'option.refuse_demands', irreversible: false },
      { id: 'meet', labelKey: 'option.meet_demands', irreversible: false },
    ],
    actionsRemaining: U.actions,
    createdTick: s.tick,
    causedBy: cause?.id ?? null,
  };
  s.pendingDecisions.push(d);
}

/** Answer an ultimatum. Returns false when the decision is not one. */
export function resolveUltimatum(
  s: WorldState,
  content: ContentBundle,
  d: Decision,
  optionId: string,
): boolean {
  if (!d.kind.startsWith(ULTIMATUM)) return false;
  const fid = d.kind.slice(ULTIMATUM.length) as FactionId;
  const m = s.tension[fid];
  const f = s.factions[fid];
  if (!m || !f) return true;
  const U = content.difficulty.tension.ultimatum;
  m.demands = m.demands.filter((x) => !x.ultimatum);
  if (optionId === 'meet') {
    m.value = roundTo(clamp(m.value - U.meetRelief, 0, 100), 2);
    f.grievances = [];
    const k = U.meetCost.capital;
    s.player.capitals[k] = roundTo(Math.max(0, s.player.capitals[k] - U.meetCost.amount), 2);
    s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  } else m.value = roundTo(clamp(m.value + U.refuseAnger, 0, 100), 2);
  return true;
}

/** Highest line at or below a value (0 when below the hint line). */
function lineAt(content: ContentBundle, v: number): number {
  const L = content.difficulty.tension.thresholds;
  return [L.breakpoint, L.ultimatum, L.warning, L.hint].find((x) => v >= x) ?? 0;
}

function crossLines(
  s: WorldState,
  content: ContentBundle,
  f: Faction,
  m: TensionMeter,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const T = content.difficulty.tension;
  const L = T.thresholds;
  const kind = kindOf(content, f);
  const src = `tension:${f.id}`;
  if (m.value < m.level - T.hysteresis) m.level = lineAt(content, m.value);
  for (const line of [L.hint, L.warning, L.ultimatum, L.breakpoint]) {
    if (m.value < line || m.level >= line) continue;
    m.level = line;
    if (line === L.warning) emitTemplate(s, content, emitter, cause, kind.warning, f.id, src);
    if (line === L.ultimatum) {
      emitTemplate(s, content, emitter, cause, 'faction_ultimatum', f.id, src);
      if (!m.demands.some((x) => x.ultimatum))
        m.demands.push({ id: 'ultimatum', sinceTick: s.tick, ultimatum: true });
      openUltimatum(s, content, f, cause);
    }
    if (line === L.breakpoint) {
      const cooling =
        m.breakpointTick !== null && s.tick - m.breakpointTick < T.breakpoint.cooldown;
      if (cooling) continue;
      emitTemplate(s, content, emitter, cause, kind.breakpoint, f.id, src);
      if (kind.scenario) startScenario(s, content, emitter, cause, kind.scenario);
      m.breakpointTick = s.tick;
      m.value = T.breakpoint.ventTo;
      m.level = lineAt(content, m.value);
    }
  }
}

/** Refuse ultimatums (all, or only those whose action countdown ran out). */
export function refuseUltimatums(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  onlyExpired: boolean,
): number {
  const keep: Decision[] = [];
  let refused = 0;
  for (const d of s.pendingDecisions) {
    if (!d.kind.startsWith(ULTIMATUM) || (onlyExpired && d.actionsRemaining > 0)) {
      keep.push(d);
      continue;
    }
    resolveUltimatum(s, content, d, 'refuse');
    refused += 1;
    if (emitter && cause)
      emitter.emitFollowUp(
        cause,
        'DecisionResolved',
        { decisionId: d.id, optionId: 'refuse' },
        { actors: [s.player.actorId] },
      );
  }
  s.pendingDecisions = keep;
  return refused;
}

/**
 * A player action outside Resolution counts every ultimatum down (Resolution's own countdown
 * covers all decisions); one at zero is refused on the spot.
 */
export function ultimatumAfterAction(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  if (s.phase !== 'Resolution')
    for (const d of s.pendingDecisions)
      if (d.kind.startsWith(ULTIMATUM)) d.actionsRemaining = Math.max(0, d.actionsRemaining - 1);
  refuseUltimatums(s, content, emitter, cause, true);
}

/** Aftermath: attention, demands, the tension formula, and the lines it crosses. */
export function tensionUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const T = content.difficulty.tension;
  const lines = content.nations.find((n) => n.id === s.templateId)?.demandLines ?? {};
  const focused = new Set(
    s.player.agenda.filter((a) => a.target.kind === 'faction').map((a) => String(a.target.id)),
  );
  for (const fid of Object.keys(s.tension).sort() as FactionId[]) {
    const m = s.tension[fid];
    const f = s.factions[fid];
    if (!m || !f) continue;
    // Attention: an agenda focus this cycle, or an act aimed at them (tensionAfterVerb).
    if (focused.has(fid)) {
      m.neglectCycles = 0;
      m.lastAttendedTick = s.tick;
    } else if (m.lastAttendedTick !== s.tick) m.neglectCycles += 1;
    // Standing demands open and close with their conditions.
    for (const d of T.demands) {
      if (d.factionKind !== f.kind) continue;
      const open = m.demands.some((x) => x.id === d.id);
      const now = holds(s, lines[d.id] ?? d.when);
      if (now && !open) m.demands.push({ id: d.id, sinceTick: s.tick, ultimatum: false });
      if (!now && open) {
        m.demands = m.demands.filter((x) => x.id !== d.id);
        m.relief += 1; // a demand met is a relief
      }
    }
    const over = m.neglectCycles - T.neglectAfter + 1;
    const neglect =
      m.demands.length > 0 && over > 0 ? Math.min(over, T.neglectCap) / T.neglectCap : 0;
    const grievance = f.grievances.reduce((n, g) => n + g.weight, 0);
    const dT =
      T.k.neglect * neglect +
      T.k.grievance * grievance +
      T.k.provocation * m.provocation +
      T.k.unmetDemand * m.demands.length -
      T.k.relief * m.relief -
      T.k.damping * Math.max(0, m.value - T.dampingFrom) * T.dampingRate;
    m.value = roundTo(clamp(m.value + dT, 0, 100), 2);
    m.provocation = 0;
    m.relief = 0;
    f.grievances = f.grievances
      .map((g) => ({ ...g, weight: roundTo(g.weight * T.grievanceDecay, 3) }))
      .filter((g) => g.weight >= GRIEVANCE_FLOOR);
    crossLines(s, content, f, m, emitter, cause);
  }
}

/** Grievances lighter than this are forgotten. */
const GRIEVANCE_FLOOR = 0.05;
