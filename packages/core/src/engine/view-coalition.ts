/**
 * Fogged coalition views (M5): what the player knows about negotiations and red lines.
 * Only things said at the table or offered by the player appear; party utilities and
 * reservations never do (the confidence meter arrives with the client panel).
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { PartyId } from '../state/ids';
import type { Party, WorldState } from '../state/types';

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
