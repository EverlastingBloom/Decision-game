/**
 * Fogged coalition views (M5): what the player knows about negotiations and red lines.
 * Only things said at the table or offered by the player appear; party utilities and
 * reservations never do (the confidence meter arrives with the client panel).
 */
import type { ContentBundle } from '@mandate/content/schema';
import { canCourtPartners } from '../coalition/government';
import { banzhafIndex } from '../coalition/power';
import type { PartyId } from '../state/ids';
import type { Party, WorldState } from '../state/types';
import { label } from '../text';

export interface RedLineView {
  /** `redline.unknown` while hidden. */
  labelKey: string;
  kind: 'policy' | 'partner' | null;
  /** The refused party for a visible partner red line, else null. */
  party: string | null;
}

export interface NegotiationWord {
  move: string;
  issue: string | null;
  position: number | string | null;
  items: { issue: string; position: number | string }[];
  outcome: string | null;
}

export interface NegotiationView {
  id: string;
  purpose: string;
  status: string;
  round: number;
  /** Rounds before the session must end (maxRounds capped by party patience). */
  rounds: number;
  parties: string[];
  accepted: string[];
  issues: { id: string; kind: string; subject: string }[];
  /** What the player has offered each party. */
  offers: Record<string, Record<string, number | string>>;
  /** Each party's last word at the table. */
  lastWord: Record<string, NegotiationWord>;
  revealed: string[];
}

/** M5 law view: the Draft menu, and the statute book as the ministers report it. */
export interface LawView {
  catalog: {
    id: string;
    area: string;
    label: string;
    params: { name: string; min: number; max: number; step: number; default: number }[];
  }[];
  enacted: {
    id: string;
    title: string;
    status: string;
    enactedTick: number | null;
    /** What the ministers report (may overstate); the true fidelity is never shown. */
    reportedFidelity: number[];
    ruling: string | null;
  }[];
}

export function buildLawView(s: WorldState, content: ContentBundle): LawView {
  return {
    catalog: content.clauses
      .filter((c) => !c.deprecated)
      .map((c) => ({
        id: c.id,
        area: c.area,
        label: label(`clause.${c.id}.title`),
        params: c.params.map((p) => ({ ...p })),
      })),
    enacted: s.laws.enacted.map((b) => ({
      id: b.id,
      title: b.title,
      status: b.status,
      enactedTick: b.enactedTick,
      reportedFidelity: [...b.reportedFidelity],
      ruling: b.ruling,
    })),
  };
}

/** M5: the coalition as the player sees it. */
export interface CoalitionView {
  /** Banzhaf power per party (public arithmetic on public seats). */
  power: Record<string, number>;
  formateur: string | null;
  /** The government lost its majority: the player may court new partners. */
  canCourt: boolean;
  partners: {
    party: string;
    /** Rung on the reaction ladder (the player hears complaints and warnings). */
    ladder: string;
    /** Trust as a word band: strings key trust.band.<n>, never the number. */
    trustBand: number;
  }[];
  /** Clauses the player can see (secret ones only between the two sides). */
  clauses: {
    id: string;
    owner: string;
    text: string;
    status: string;
    deadline: number | null;
    visible: boolean;
  }[];
}

export function buildCoalitionView(s: WorldState, content: ContentBundle): CoalitionView {
  const seats: Record<PartyId, number> = {};
  for (const p of Object.keys(s.parties).sort() as PartyId[]) seats[p] = s.parties[p]?.seats ?? 0;
  const idx = banzhafIndex(seats, s.institutions.legislature.majority);
  const power: Record<string, number> = {};
  for (const p of Object.keys(idx.banzhaf).sort())
    power[p] = Math.round((idx.banzhaf[p as PartyId] ?? 0) * 1000) / 1000;
  const c = s.coalition;
  const bands = content.coalition.view.trustBands;
  return {
    power,
    formateur: c?.formateur ?? null,
    canCourt: canCourtPartners(s),
    partners: c
      ? (Object.keys(c.ladder) as PartyId[]).sort().map((p) => {
          const tr = c.trust[p] ?? 0;
          let band = 0;
          for (let i = 0; i < bands.length; i++) if (tr >= (bands[i] ?? 0)) band = i;
          return { party: p, ladder: c.ladder[p]?.step ?? 'none', trustBand: band };
        })
      : [],
    clauses: c
      ? c.clauses.map((cl) => ({
          id: cl.id,
          owner: cl.owner,
          text: cl.text,
          status: cl.status,
          deadline: cl.deadline,
          visible: cl.visible,
        }))
      : [],
  };
}

export function redLinesView(p: Party): RedLineView[] {
  return p.redLines.map((l) =>
    l.hidden
      ? { labelKey: 'redline.unknown', kind: null, party: null }
      : { labelKey: l.labelKey, kind: l.kind, party: l.kind === 'partner' ? l.target : null },
  );
}

export function buildNegotiationsView(s: WorldState, content: ContentBundle): NegotiationView[] {
  return s.coalitionSys.sessions.map((ses) => {
    const lastWord: Record<string, NegotiationWord> = {};
    for (const m of ses.log) {
      if (m.by === 'player') continue;
      lastWord[m.by] = {
        move: m.t,
        issue: m.t === 'Counter' ? m.issue : null,
        position: m.t === 'Counter' ? m.position : null,
        items: m.t === 'Package' ? m.items.map((i) => ({ ...i })) : [],
        outcome: m.outcome,
      };
    }
    const offers: Record<string, Record<string, number | string>> = {};
    for (const p of Object.keys(ses.positions).sort() as PartyId[])
      offers[p] = { ...ses.positions[p] };
    return {
      id: ses.id,
      purpose: ses.purpose,
      status: ses.status,
      round: ses.round,
      rounds: Math.min(ses.maxRounds, content.coalition.negotiation.patienceRounds),
      parties: [...ses.parties],
      accepted: [...ses.accepted],
      issues: ses.issues.map((i) => ({ id: i.id, kind: i.kind, subject: i.subject })),
      offers,
      lastWord,
      revealed: [...ses.revealed],
    };
  });
}
