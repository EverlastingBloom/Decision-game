/**
 * M10 slice 7: the military as the head of government sees it (the war room's data). Your own
 * forces, budget, doctrine and coup-proofing are known to you; your borders' tension and the
 * escalation ladder are the security services' daily report. The officers' mood and the CRI stay
 * hidden (section 12: you learn of a plot through warnings, not a meter).
 */
import type { ContentBundle } from '@mandate/content/schema';
import { escalationOf, recentCasualties } from '../military/operations';
import type { NationId } from '../state/ids';
import type { WorldState } from '../state/types';

export interface MilitaryView {
  branches: {
    id: string;
    size: number;
    quality: number;
    readiness: number;
    equipment: number;
    morale: number;
    stationedRegion: string | null;
  }[];
  budgetShare: number;
  conscription: string;
  doctrine: string;
  coupProofing: {
    counterbalance: number;
    commissars: number;
    rotation: number;
    patronage: number;
    counterintel: number;
    purgeScars: number;
  };
  /** One row per neighbour: border tension (rounded) and the rung of the escalation ladder. */
  borders: { nation: string; tension: number; escalation: string; warCycles: number }[];
  /** Casualties inside the war-weariness window. */
  recentCasualties: number;
  /** Operations, newest first (the last few). */
  operations: {
    id: string;
    mission: string;
    branch: string;
    nation: string | null;
    region: string | null;
    commander: string | null;
    sinceTick: number;
    objective: string | null;
    casualties: number;
  }[];
  commanders: string[];
  /** Procurement on order: what, for which branch, and when it arrives. */
  onOrder: { item: string; branch: string; dueTick: number }[];
}

const OPERATIONS_SHOWN = 8;

export function buildMilitaryView(s: WorldState, content: ContentBundle): MilitaryView {
  const m = s.nation.military;
  const r1 = (x: number): number => Math.round(x * 10) / 10;
  const cp = m.coupProofing;
  return {
    branches: Object.values(m.branches)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((b) => ({
        id: b.id,
        size: b.size,
        quality: r1(b.quality),
        readiness: r1(b.readiness),
        equipment: r1(b.equipment),
        morale: r1(b.morale),
        stationedRegion: b.stationedRegion,
      })),
    budgetShare: r1(m.budgetShare),
    conscription: m.conscription,
    doctrine: m.doctrine,
    coupProofing: {
      counterbalance: r1(cp.counterbalance),
      commissars: r1(cp.politicalCommissars),
      rotation: r1(cp.rotation),
      patronage: r1(cp.patronage),
      counterintel: r1(cp.counterintel),
      purgeScars: r1(cp.purgeScars),
    },
    borders: (Object.keys(s.world.nations) as NationId[]).sort().map((n) => ({
      nation: n,
      tension: Math.round(s.nation.security.borderTension[n] ?? 0),
      escalation: escalationOf(s, n),
      warCycles: m.warCycles[n] ?? 0,
    })),
    recentCasualties: recentCasualties(s, content),
    operations: [...m.deployments]
      .sort((a, b) => b.sinceTick - a.sinceTick || (a.id < b.id ? 1 : -1))
      .slice(0, OPERATIONS_SHOWN)
      .map((d) => ({
        id: d.id,
        mission: d.mission,
        branch: d.branch,
        nation: d.nation,
        region: d.region,
        commander: d.commander,
        sinceTick: d.sinceTick,
        objective: d.objective,
        casualties: d.casualties,
      })),
    commanders: [...m.commanders].filter((a) => s.actors[a]?.alive).sort(),
    onOrder: Object.values(m.branches)
      .flatMap((b) =>
        b.procurementQueue.map((q) => ({ item: q.item, branch: b.id, dueTick: q.deliveryTick })),
      )
      .sort((a, b) => a.dueTick - b.dueTick || (a.item < b.item ? -1 : 1)),
  };
}
