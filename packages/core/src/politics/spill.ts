/**
 * The soft coup: the leadership spill model (section 15, M10 slice 3b).
 *
 * The `leadership_spill` scenario runs this hook in every state. A challenger from the player's
 * own party collects pledges among the caucus (the party's seated members, the leader and the
 * challenger left out). Pledges are secret (`pledgesFor`, `pledgesAgainst`); the view shows a
 * fogged count whose width depends on how well the player has observed the challenger.
 *
 * Each cycle every undecided member may pledge, for the challenger or for the leader, by trust in
 * the player, loyalty, approval, and the challenger's power base, scaled by the state (murmurs
 * are slower than open plotting). The counter-moves the player made this cycle act first:
 *
 * - **pre-empt with a confidence vote**: summon your own party, and the party room votes now,
 *   leaning toward the leader;
 * - **buy off the swing group**: reward, concede, or bribe your party; the most venal uncommitted
 *   or pledged members switch to you;
 * - **reshuffle the cabinet**: appoint or dismiss anyone; some pledges are lost;
 * - **expose the challenger**: leak on them; more pledges are lost;
 * - **a snap election**: the party closes ranks; half the pledges go, and the plot steps back;
 * - **expel the challenger** (the Expel command): they leave, and if their pledges are many enough
 *   the pledged members walk out with them (a party split); otherwise you survive.
 *
 * In Challenge, a cycle after the warning, the spill vote is held: pledges hold, the undecided
 * break by trust and approval. The challenger wins with more than the threshold of the votes:
 * the run ends (replaced). A beaten challenger with enough pledges splits the party.
 *
 * Pure and deterministic: draws come from forks of the `scenarios` stream.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { splitParty } from '../coalition/fragmentation';
import { hashToUnit } from '../hash';
import { clamp } from '../math';
import { playerDid, type HookCtx, type HookStep } from '../military/coup';
import { rngStream, type RngStream } from '../rng';
import type { ActorId, LegislatorId, PartyId } from '../state/ids';
import type { ObservationLevel, ScenarioInstance, SpillRecord, WorldState } from '../state/types';

const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;

/** The record for this instance (a fresh one replaces a finished spill's). */
export function spillRecord(s: WorldState, inst: ScenarioInstance): SpillRecord {
  const p = s.politics.spill;
  if (p && p.scenario === inst.id) return p;
  s.politics.spill = {
    scenario: inst.id,
    challenger: (inst.roles['challenger'] ?? '') as ActorId,
    party: (inst.roles['party'] ?? s.actors[s.player.actorId]?.partyId ?? '') as PartyId,
    pledges: {},
    caucus: 0,
    vote: null,
    moves: [],
    result: null,
  };
  return s.politics.spill;
}

/** The caucus: the party's seats, without the leader's (the player's) and the challenger's. */
export function caucusSeats(s: WorldState, rec: SpillRecord): LegislatorId[] {
  return (Object.keys(s.legislators) as LegislatorId[]).sort().filter((l) => {
    const x = s.legislators[l];
    return (
      x !== undefined &&
      x.partyId === rec.party &&
      x.actorId !== s.player.actorId &&
      x.actorId !== rec.challenger
    );
  });
}

function count(rec: SpillRecord, side: 'for' | 'against'): number {
  return Object.values(rec.pledges).filter((v) => v === side).length;
}

/** Lose each pledge for the challenger at chance p. Returns how many went. */
function losePledges(rec: SpillRecord, p: number, r: RngStream): number {
  let n = 0;
  for (const l of Object.keys(rec.pledges).sort() as LegislatorId[]) {
    if (rec.pledges[l] !== 'for') continue;
    if (r.next() < p) {
      rec.pledges = without(rec.pledges, l);
      n += 1;
    }
  }
  return n;
}

function without<V>(r: Record<string, V>, key: string): Record<string, V> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== key));
}

function note(x: HookCtx, rec: SpillRecord, move: string, changed: number): void {
  rec.moves.push({ tick: x.s.tick, move, changed });
  if (x.emitter && x.cause) x.emitter.emitFollowUp(x.cause, 'SpillPledgesMoved', { move, changed });
}

/** The chance an undecided member pledges for the challenger, and for the leader. */
export function pledgeChances(
  s: WorldState,
  content: ContentBundle,
  rec: SpillRecord,
  l: LegislatorId,
  state: string,
): { pFor: number; pAgainst: number } {
  const P = content.politics.spill.pledge;
  const x = s.legislators[l];
  if (!x) return { pFor: 0, pAgainst: 0 };
  const approval = s.nation.society.approval;
  const pb = s.actors[rec.challenger]?.powerBase ?? 50;
  const f = P.stateFactor[state] ?? 1;
  const pFor =
    P.forBase +
    (50 - x.trust) * P.perTrust +
    (pb - 50) * P.perPowerBase +
    (P.approvalPivot - approval) * P.perApproval -
    (x.loyalty - 50) * P.perLoyalty;
  const pAgainst =
    P.againstBase +
    (x.trust - 50) * P.perTrust +
    (approval - P.approvalPivot) * P.perApproval +
    (x.loyalty - 50) * P.perLoyalty;
  return {
    pFor: clamp(pFor, 0, P.cap) * f,
    pAgainst: clamp(pAgainst, 0, P.cap) * f,
  };
}

/** The spill vote. Returns the next state. */
function holdVote(
  x: HookCtx,
  rec: SpillRecord,
  seats: LegislatorId[],
  preempted: boolean,
): HookStep {
  const { s, content, inst } = x;
  const V = content.politics.spill.vote;
  const r = rngStream(s.rng, 'scenarios').fork(`spillvote:${s.tick}|${inst.id}`);
  const approval = s.nation.society.approval;
  let yes = 0;
  let no = 0;
  for (const l of seats) {
    const pledge = rec.pledges[l];
    if (pledge === 'for') yes += 1;
    else if (pledge === 'against') no += 1;
    else {
      const t = s.legislators[l]?.trust ?? 50;
      const p = clamp(
        V.base +
          (50 - t) * V.perTrust +
          (V.approvalPivot - approval) * V.perApproval -
          (preempted ? V.preemptLean : 0),
        0.05,
        0.95,
      );
      if (r.next() < p) yes += 1;
      else no += 1;
    }
  }
  rec.vote = { tick: s.tick, for: yes, against: no, preempted };
  const share = yes + no > 0 ? yes / (yes + no) : 0;
  const pledgedShare = rec.caucus > 0 ? count(rec, 'for') / rec.caucus : 0;
  let to: string;
  if (share > V.threshold) [to, rec.result] = ['Replaced', 'replaced'];
  else if (pledgedShare >= content.politics.spill.splitShare && split(x, rec)) {
    [to, rec.result] = ['PartySplits', 'split'];
  } else [to, rec.result] = ['Survive', 'survived'];
  if (x.emitter && x.cause)
    x.emitter.emitFollowUp(x.cause, 'SpillVoteHeld', {
      challenger: rec.challenger,
      for: yes,
      against: no,
      preempted,
      result: rec.result,
    });
  return {
    to,
    p: 1,
    breakdown: [
      { source: 'votes for the challenger', value: yes },
      { source: 'votes for you', value: no },
      { source: 'pledged to the challenger, share of the caucus', value: round3(pledgedShare) },
    ],
  };
}

/** The pledged members walk out with the challenger. */
function split(x: HookCtx, rec: SpillRecord): boolean {
  const { s, content } = x;
  const pledged = (Object.keys(rec.pledges) as LegislatorId[])
    .sort()
    .filter((l) => rec.pledges[l] === 'for' && s.legislators[l]?.partyId === rec.party);
  const seats = Object.values(s.legislators).filter((l) => l.partyId === rec.party).length;
  if (seats <= 0) return false;
  const share = (pledged.length + 1) / seats;
  const made = splitParty(s, content, x.emitter, x.cause, rec.party, share, {
    leader: rec.challenger,
    seats: pledged,
  });
  return made !== null;
}

/** `spill`: the leadership spill model, every state of the leadership_spill scenario. */
export function spillHook(x: HookCtx): HookStep | null {
  const { s, content, inst } = x;
  const S = content.politics.spill;
  const rec = spillRecord(s, inst);
  const r = rngStream(s.rng, 'scenarios').fork(`spill:${s.tick}|${inst.id}`);
  const ch = s.actors[rec.challenger];

  // Pledges from members who left the party no longer count.
  for (const l of Object.keys(rec.pledges) as LegislatorId[])
    if (s.legislators[l]?.partyId !== rec.party) rec.pledges = without(rec.pledges, l);
  const seats = caucusSeats(s, rec);
  rec.caucus = seats.length;

  // The challenger is gone from the party (expelled, crossed, jailed): they walk out with
  // their pledges if they are many enough, else the leader survives.
  if (!ch || !ch.alive || ch.status !== 'active' || ch.partyId !== rec.party) {
    const pledgedShare = rec.caucus > 0 ? count(rec, 'for') / rec.caucus : 0;
    const walked = ch?.alive === true && pledgedShare >= S.splitShare && split(x, rec);
    rec.result = walked ? 'split' : 'survived';
    note(x, rec, 'challengerGone', count(rec, 'for'));
    return {
      to: walked ? 'PartySplits' : 'Survive',
      p: 1,
      breakdown: [
        { source: 'the challenger left the party', value: 1 },
        { source: 'pledged to the challenger, share of the caucus', value: round3(pledgedShare) },
      ],
    };
  }

  // Counter-moves this cycle.
  const own = `party:${rec.party}`;
  if (playerDid(s, ['summon'], (k) => k === own)) {
    note(x, rec, 'preempt', 0);
    return holdVote(x, rec, seats, true);
  }
  if (playerDid(s, ['reward', 'concede', 'bribe'], (k) => k === own)) {
    const k = Math.round(S.moves.swing * rec.caucus);
    const swing = seats
      .filter((l) => rec.pledges[l] !== 'against')
      .sort(
        (a, b) =>
          (s.legislators[b]?.venality ?? 0) - (s.legislators[a]?.venality ?? 0) || (a < b ? -1 : 1),
      )
      .slice(0, k);
    for (const l of swing) rec.pledges = { ...rec.pledges, [l]: 'against' };
    note(x, rec, 'swing', swing.length);
  }
  if (playerDid(s, ['appoint', 'dismiss'], () => true))
    note(x, rec, 'reshuffle', losePledges(rec, S.moves.reshuffle, r));
  if (playerDid(s, ['leak'], (k) => k === `actor:${rec.challenger}`))
    note(x, rec, 'expose', losePledges(rec, S.moves.expose, r));
  let back: string | null = null;
  if (s.politics.snapPending && !rec.moves.some((m) => m.move === 'election')) {
    note(x, rec, 'election', losePledges(rec, S.moves.election, r));
    if (inst.state !== 'Murmurs') back = 'Murmurs';
  }

  // Pledges among the undecided.
  for (const l of seats) {
    if (rec.pledges[l] !== undefined) continue;
    const { pFor, pAgainst } = pledgeChances(s, content, rec, l, inst.state);
    const u = r.next();
    if (u < pFor) rec.pledges = { ...rec.pledges, [l]: 'for' };
    else if (u < pFor + pAgainst) rec.pledges = { ...rec.pledges, [l]: 'against' };
  }

  if (back !== null)
    return { to: back, p: 1, breakdown: [{ source: 'a snap election closes ranks', value: 1 }] };
  // Challenge, a cycle after its warning: the spill vote.
  if (inst.state === 'Challenge' && s.tick > inst.stateSince) return holdVote(x, rec, seats, false);
  return null;
}

/** What the player sees of a running spill: fogged pledge counts. */
export interface SpillView {
  challenger: string;
  state: string;
  caucus: number;
  /** Ranges that contain the true counts; narrower the better the challenger is observed. */
  pledgesFor: [number, number];
  pledgesAgainst: [number, number];
}

export function spillView(s: WorldState, content: ContentBundle): SpillView | null {
  const rec = s.politics.spill;
  if (!rec || rec.result !== null) return null;
  const inst = s.butterfly.scenarios.find((i) => i.id === rec.scenario && i.outcome === null);
  if (!inst) return null;
  const obs = (s.actors[rec.challenger]?.observation ?? 0) as ObservationLevel;
  const half = (content.politics.spill.fog[obs] ?? 0.2) * rec.caucus;
  const band = (side: 'for' | 'against'): [number, number] => {
    const c = count(rec, side);
    const centre = c + (hashToUnit(rec.scenario, s.tick, side) - 0.5) * half;
    return [Math.max(0, Math.floor(centre - half)), Math.min(rec.caucus, Math.ceil(centre + half))];
  };
  return {
    challenger: rec.challenger,
    state: inst.state,
    caucus: rec.caucus,
    pledgesFor: band('for'),
    pledgesAgainst: band('against'),
  };
}
