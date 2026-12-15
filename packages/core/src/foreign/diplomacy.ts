/**
 * The player's diplomacy toolbox (section 13), M10 slice 5 (D-116): the `diplomacy` verb on a
 * nation target, with an `act` param from content (`diplomacy.acts`). Its check is the
 * `diplomacy` kind: the base comes from the act and, for acts that need the other side's
 * goodwill, the nation's trust in you; a treaty proposal adds the template's base, the
 * nation's goals that the treaty serves, and a secret annex's sweetener, less the ideological
 * gap between them and you. Below the template's minimum trust they will not sign at all.
 */
import type {
  ContentBundle,
  DiplomacyActDef,
  DiplomacyEffectDef,
  TreatyTemplateDef,
} from '@mandate/content/schema';
import { clamp } from '../math';
import type { NationId } from '../state/ids';
import type {
  ForeignNation,
  ObservationLevel,
  TargetRef,
  VerbParamValue,
  WorldState,
} from '../state/types';
import { liftSanction, sanctionOn } from './ai';
import { nationIdeologyGap } from './setup';
import { openSummit, openSummitWith } from './summit';
import { hasTreaty, signTreaty, treatyTemplate } from './treaties';
import { nationIds, playerSanctions } from './world';

const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

export interface DiplomacyPlan {
  nation: ForeignNation;
  act: DiplomacyActDef;
  treaty: TreatyTemplateDef | null;
  annex: string | null;
}

/** Resolve a diplomacy verb's params against a nation target, or say why it cannot be done. */
export function planDiplomacy(
  s: WorldState,
  content: ContentBundle,
  target: TargetRef,
  params: Readonly<Record<string, VerbParamValue>>,
): DiplomacyPlan | string {
  if (target.kind !== 'nation') return 'diplomacy needs a nation';
  const nation = s.world.nations[target.id as NationId];
  if (!nation) return `no nation ${String(target.id)}`;
  // No act named (the action wheel sends none): the content default, so the pair resolves.
  const actId = params['act'] ?? content.diplomacy.defaultAct;
  if (typeof actId !== 'string') return 'diplomacy needs an act';
  const act = content.diplomacy.acts.find((a) => a.id === actId);
  if (!act) return `unknown diplomacy act "${actId}"`;
  const N = act.needs;
  if (N.summit !== undefined && !!openSummitWith(s, nation.id) !== N.summit)
    return N.summit
      ? `no summit with ${nation.name} is open`
      : `a summit with ${nation.name} is already open`;
  if (N.embassy !== undefined && nation.embassy !== N.embassy)
    return N.embassy
      ? `no embassy in ${nation.name}`
      : `an embassy is already open in ${nation.name}`;
  if (N.sanctioning !== undefined && playerSanctions(s, nation.id) !== N.sanctioning)
    return N.sanctioning
      ? `you do not sanction ${nation.name}`
      : `you already sanction ${nation.name}`;
  let treaty: TreatyTemplateDef | null = null;
  let annex: string | null = null;
  if (N.treaty) {
    const tid = params['treaty'];
    if (typeof tid !== 'string') return 'a treaty proposal needs a treaty';
    treaty = treatyTemplate(content, tid) ?? null;
    if (!treaty) return `unknown treaty "${tid}"`;
    if (hasTreaty(s, treaty.id, nation.id))
      return `a ${treaty.id} with ${nation.name} is already signed`;
    const ax = params['annex'];
    if (ax !== undefined && ax !== '') {
      if (typeof ax !== 'string' || !content.diplomacy.annexes.some((a) => a.id === ax))
        return `unknown annex "${String(ax)}"`;
      annex = ax;
    }
  }
  return { nation, act, treaty, annex };
}

/** The check base for a planned act (labelled terms for the forecast). */
export function diplomacyOdds(
  s: WorldState,
  content: ContentBundle,
  p: DiplomacyPlan,
): { base: number; terms: { label: string; value: number }[] } {
  const n = p.nation;
  const terms: { label: string; value: number }[] = [{ label: 'act', value: p.act.base }];
  if (p.act.perTrust > 0)
    terms.push({
      label: 'goodwill',
      value: round2((n.relationToPlayer.trust - 50) * p.act.perTrust),
    });
  if (p.treaty) {
    const T = p.treaty;
    terms.push({ label: 'treaty', value: T.base });
    const goals = n.goals.reduce((x, g) => x + g.weight * (T.goals[g.kind] ?? 0), 0);
    if (goals !== 0) terms.push({ label: 'interests', value: round2(goals) });
    const me = s.actors[s.player.actorId]?.ideology;
    if (me)
      terms.push({
        label: 'distance',
        value: -round2(nationIdeologyGap(n.ideology, me) * T.perGap),
      });
    const annex = p.annex ? content.diplomacy.annexes.find((a) => a.id === p.annex) : undefined;
    if (annex) terms.push({ label: 'annex', value: annex.sweetener });
  }
  let base = terms.reduce((x, t) => x + t.value, 0);
  // They will not sign below their minimum trust, whatever else is on the table.
  if (p.treaty && n.relationToPlayer.trust < p.treaty.minTrust) {
    terms.push({ label: 'distrust', value: -base });
    base = 0;
  }
  return { base: round2(clamp(base, 1, 99)), terms };
}

function applyEffect(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  e: DiplomacyEffectDef,
  mult: number,
  source: string,
): void {
  const rel = n.relationToPlayer;
  if (e.trust) rel.trust = round2(clamp(rel.trust + e.trust * mult, 0, 100));
  if (e.tension) rel.tension = round2(clamp(rel.tension + e.tension * mult, 0, 100));
  if (e.border) {
    const bt = s.nation.security.borderTension;
    bt[n.id] = round2(clamp((bt[n.id] ?? 0) + e.border * mult, 0, 100));
  }
  if (e.growth) n.econ.growth = round2(n.econ.growth + e.growth * mult);
  if (e.stability)
    n.domesticStability = Math.round(clamp(n.domesticStability + e.stability * mult, 0, 100)) + 0;
  if (e.observation) {
    const rec = s.info.observation[`nation:${n.id}`];
    if (rec) {
      rec.level = Math.min(3, Math.max(rec.level, rec.level + e.observation)) as ObservationLevel;
      rec.staleness = 0;
      rec.lastRefreshTick = s.tick;
    }
  }
  if (e.embassy !== undefined) {
    n.embassy = e.embassy;
    const rec = s.info.observation[`nation:${n.id}`];
    if (rec && e.embassy) rec.floor = Math.max(rec.floor, 1) as ObservationLevel;
  }
  if (e.resolve)
    for (const id of nationIds(s)) {
      const o = s.world.nations[id];
      if (o) o.beliefs.resolve = round2(clamp(o.beliefs.resolve + e.resolve * mult, 0, 100));
    }
  if (e.approval) {
    const soc = s.nation.society;
    soc.approval = round2(clamp(soc.approval + e.approval * mult, 0, 100));
  }
  if (e.summit) openSummit(s, content, n.id, false, null, null);
  if (e.sanction) sanctionOn(s, 'player', n.id);
  if (e.lift) liftSanction(s, 'player', n.id);
  if (e.drag)
    s.world.drags = [
      ...s.world.drags,
      { amount: round2(e.drag.amount * mult), untilTick: s.tick + e.drag.cycles, source },
    ];
}

export interface DiplomacyResult {
  detail: string;
  /** A treaty signed (its id, and whether it now waits on ratification). */
  signed: { treaty: string; template: string; ratification: boolean } | null;
  caught: boolean;
}

/** Apply a resolved diplomacy act by its outcome tier. */
export function applyDiplomacy(
  s: WorldState,
  content: ContentBundle,
  p: DiplomacyPlan,
  tier: string,
  seq: number,
): DiplomacyResult {
  const a = p.act;
  const source = `player:${a.id}`;
  const good = tier === 'critical_success' || tier === 'success' || tier === 'partial';
  const mult = tier === 'critical_success' ? 1.5 : tier === 'partial' ? 0.5 : 1;
  if (good) {
    applyEffect(s, content, p.nation, a.effect, mult, source);
    if (p.treaty) {
      // A partial success: they sign, but not the annex.
      const annex = tier === 'partial' ? null : p.annex;
      const t = signTreaty(s, content, {
        template: p.treaty.id,
        parties: [p.nation.id],
        player: true,
        annex,
        key: `${p.nation.id.replace('nation:', '')}:${seq}`,
      });
      if (typeof t !== 'string')
        return {
          detail: `${a.id} ${p.nation.id} ${tier}: ${t.id} ${t.status}`,
          signed: { treaty: t.id, template: t.template, ratification: t.status === 'signed' },
          caught: false,
        };
    }
    return { detail: `${a.id} ${p.nation.id} ${tier}`, signed: null, caught: false };
  }
  // Covert acts that fail quietly do nothing; a critical failure is caught.
  const caught = tier === 'critical_failure';
  if (a.kind !== 'covert' || caught)
    applyEffect(s, content, p.nation, a.onFailure, caught ? 1.5 : 1, source);
  return {
    detail: `${a.id} ${p.nation.id} ${tier}${caught && a.kind === 'covert' ? ' (caught)' : ''}`,
    signed: null,
    caught: caught && a.kind === 'covert',
  };
}
