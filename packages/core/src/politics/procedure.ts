/**
 * Legislative procedure (section 8): motions and votes, confidence and constructive
 * no-confidence, bill stages (committee, debate, vote, executive action, override), opposition
 * motions, snap elections, and the election phase.
 *
 * Functions mutate a state draft and return events for the engine to emit. A government that
 * falls in a way that removes the player is reported as `removed` so the engine can end the run.
 */
import {
  billThreshold,
  noteRatificationTally,
  noteRatificationVote,
  settleRatifications,
  type RatificationOutcome,
} from '../foreign/treaties';
import { enactBudget, enactRepeal } from '../law/special';
import { closeAmendments, generateAmendments, giveSpeech } from '../law/amendments';
import { retargetSubject } from '../flags';
import { enactLaw, reviewBill, reviewable, type LawEvent } from '../law';
import {
  bestGovernment,
  activeFormation,
  formationOptions,
  largestParty,
  startFormation,
} from '../coalition/government';
import { leaderEgo, partnerVeto } from '../coalition/formation';
import { boycottingPartners, shiftPolicy } from '../coalition/state';
import type { ContentBundle } from '@mandate/content/schema';
import {
  brand,
  type ActorId,
  type BillId,
  type MotionId,
  type OfficeId,
  type PartyId,
  type Tick,
} from '../state/ids';
import type {
  Bill,
  BillStatus,
  Ideology,
  Motion,
  PartyLine,
  ThresholdRule,
  VoteRecord,
  WorldState,
} from '../state/types';
import {
  applyGovernment,
  ideologyDistance,
  lowerChamber,
  majorityOf,
  runElection,
  seatLegislators,
} from './elections';
import { overrideSucceeds, thresholdMet } from './electoral';
import {
  cohabitationUpkeep,
  impeachable,
  impeachmentLines,
  impeachmentTrial,
  presidencyDue,
  presidentialElection,
  presidentialVeto,
  scandalOnPlayer,
  seatUpper,
  upperLines,
  upperStage,
  upperVote,
  type CohabitationEvent,
} from './presidency';
import { governmentParties, resolveVote, type RollCallEntry } from './whip';
import { rngStream } from '../rng';

export type PolEvent =
  | {
      kind: 'MotionTabled';
      data: {
        motionId: string;
        motionKind: string;
        tabledBy: string;
        voteTick: number;
        successor: string[];
      };
    }
  | { kind: 'VoteHeld'; data: { record: VoteRecord; rollCall: RollCallEntry[] } }
  | {
      kind: 'GovernmentFell';
      data: { motionId: string; outcome: 'election' | 'formation' | 'successor' };
    }
  | { kind: 'GovernmentFormed'; data: { formateur: string; members: string[]; seats: number } }
  | {
      kind: 'ElectionHeld';
      data: {
        term: number;
        snap: boolean;
        votes: Record<string, number>;
        seats: Record<string, number>;
        turnout: number;
      };
    }
  | { kind: 'SnapElectionCalled'; data: { electionTick: number } }
  | { kind: 'FormationStarted'; data: { formateur: string; deadline: number; options: string[][] } }
  | { kind: 'BillStageChanged'; data: { billId: string; from: string; to: string } }
  | LawEvent
  | {
      kind: 'AmendmentProposed';
      data: { billId: string; amendment: string; by: string; kind: string };
    }
  | {
      kind: 'SpeechGiven';
      data: { billId: string; speaker: string; tone: string; tier: string; support: number };
    }
  | RatificationOutcome
  /** M10 slice 6b: the second chamber, filibusters, impeachment, cohabitation, the presidency. */
  | {
      kind: 'UpperVoteHeld';
      data: {
        billId: string;
        chamber: string;
        tally: { yes: number; no: number; abstain: number };
        passed: boolean;
        purpose: string;
      };
    }
  | { kind: 'Filibustered'; data: { billId: string; waited: number; killed: boolean } }
  | { kind: 'ImpeachmentVoted'; data: { motionId: string; stage: string; convicted: boolean } }
  | {
      kind: 'PresidentialElectionHeld';
      data: { finalists: string[]; shares: Record<string, number>; winner: string | null };
    }
  | CohabitationEvent;

/** Leader of the largest party outside government (the opposition's voice in debate). */
function oppositionLeader(s: WorldState): ActorId | null {
  const p = (Object.keys(s.parties) as PartyId[])
    .sort()
    .filter((x) => !s.parties[x]?.inGovernment)
    .sort((a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0) || (a < b ? -1 : 1))[0];
  const leader = p ? s.parties[p]?.leader : undefined;
  return leader && s.actors[leader]?.alive ? leader : null;
}

export type Removal = 'noConfidence' | 'removed' | 'impeached' | null;

export interface ProcedureResult {
  events: PolEvent[];
  removed: Removal;
}

/** Party lines for opposition parties on a government bill: close parties support it. */
/** Supermajority used when the constitution asks for one to topple a government. */
const SUPERMAJORITY: ThresholdRule = { kind: 'fraction', fraction: 0.6667, of: 'members' };
const ABSOLUTE: ThresholdRule = { kind: 'absolute', fraction: null, of: 'members' };
/** Election records kept on state. */
const HISTORY_LIMIT = 10;

function partyIds(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort();
}

export function playerParty(s: WorldState): PartyId | null {
  return s.actors[s.player.actorId]?.partyId ?? null;
}

function seatsOf(s: WorldState, parties: readonly PartyId[]): number {
  return parties.reduce((n, p) => n + (s.parties[p]?.seats ?? 0), 0);
}

function nextMotionId(s: WorldState): MotionId {
  const id = brand<MotionId>(`motion:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  return id;
}

function toppleThreshold(s: WorldState): ThresholdRule {
  return s.constitution.confidence.votesAgainstToFall === 'supermajority'
    ? SUPERMAJORITY
    : ABSOLUTE;
}

// ---------------------------------------------------------------------------------------------
// Motions
// ---------------------------------------------------------------------------------------------

/** The opposition's successor coalition: largest opposition party plus nearest partners. */
export function oppositionSuccessor(s: WorldState, content: ContentBundle): PartyId[] {
  const gov = governmentParties(s);
  const size = lowerChamber(s).size;
  const formateur = largestParty(s.parties, gov);
  if (formateur === null) return [];
  return bestGovernment(s.parties, content, majorityOf(size), formateur, { exclude: gov }).members;
}

export function tableNoConfidence(s: WorldState, content: ContentBundle, voteTick: Tick): Motion {
  const gov = governmentParties(s);
  const constructive = s.constitution.confidence.mode === 'constructive';
  const successor = constructive ? oppositionSuccessor(s, content) : [];
  const lines: Record<PartyId, PartyLine> = {};
  for (const p of partyIds(s))
    lines[p] = gov.includes(p)
      ? 'no'
      : constructive
        ? successor.includes(p)
          ? 'yes'
          : 'no'
        : 'yes';
  const opp = partyIds(s).filter((p) => !gov.includes(p));
  const tabledBy =
    [...opp].sort(
      (a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0) || (a < b ? -1 : 1),
    )[0] ?? 'government';
  const m: Motion = {
    id: nextMotionId(s),
    kind: constructive ? 'constructiveNoConfidence' : 'noConfidence',
    chamber: lowerChamber(s).id,
    position: null,
    billId: null,
    partyLines: lines,
    threshold: toppleThreshold(s),
    tiedToConfidence: false,
    publicSupport: -(s.nation.society.approval - 45) / 30,
    successor,
    tabledBy,
    tabledTick: s.tick,
    voteTick,
  };
  void content;
  s.politics.motions.push(m);
  s.politics.lastMotionTick = s.tick;
  return m;
}

/** The government asks the chamber for confidence (resolved at this cycle's Resolution). */
export function tableConfidenceVote(s: WorldState): Motion {
  const gov = governmentParties(s);
  const lines: Record<PartyId, PartyLine> = {};
  const boycott = boycottingPartners(s.coalition);
  for (const p of partyIds(s))
    lines[p] = gov.includes(p) ? (boycott.includes(p) ? 'free' : 'yes') : 'no';
  const m: Motion = {
    id: nextMotionId(s),
    kind: 'confidence',
    chamber: lowerChamber(s).id,
    position: null,
    billId: null,
    partyLines: lines,
    threshold: { kind: 'simple', fraction: null, of: 'present' },
    tiedToConfidence: true,
    publicSupport: (s.nation.society.approval - 45) / 30,
    successor: [],
    tabledBy: 'government',
    tabledTick: s.tick,
    voteTick: s.tick,
  };
  s.politics.motions.push(m);
  return m;
}

/**
 * Opposition behaviour (Aftermath): table no-confidence when the government looks weak. M10
 * slice 6b: also a cohabiting president's dissolution, and impeachment where it applies.
 */
export function maybeTableOpposition(s: WorldState, content: ContentBundle): PolEvent[] {
  return [
    ...cohabitationUpkeep(s, content),
    ...maybeImpeach(s, content),
    ...maybeNoConfidence(s, content),
  ];
}

const SIMPLE: ThresholdRule = { kind: 'simple', fraction: null, of: 'present' };

/**
 * M10 slice 6b: the opposition moves to impeach, a cycle ahead (the warning), when it holds the
 * initiating chamber and you look weak or a scandal weighs on you.
 */
export function maybeImpeach(s: WorldState, content: ContentBundle): PolEvent[] {
  const I = content.politics.impeachment;
  if (!impeachable(s)) return [];
  if (s.politics.motions.some((m) => m.kind === 'impeachment' || m.kind === 'impeachmentTrial'))
    return [];
  if (s.politics.lastMotionTick !== null && s.tick - s.politics.lastMotionTick < I.cooldown)
    return [];
  const gov = governmentParties(s);
  const up = s.institutions.legislature.upper;
  const initiator = `chamber:${s.constitution.impeachment.initiator}`;
  const inUpper = up !== null && up.chamber === initiator;
  const govSeats = inUpper ? gov.reduce((n, p) => n + (up.seats[p] ?? 0), 0) : seatsOf(s, gov);
  const majority = inUpper ? up.majority : s.institutions.legislature.majority;
  if (govSeats >= majority) return [];
  const approval = s.nation.society.approval;
  if (approval >= I.approvalBelow && scandalOnPlayer(s) < I.scandalAbove) return [];
  const opp = partyIds(s).filter((p) => !gov.includes(p));
  const tabledBy =
    [...opp].sort(
      (a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0) || (a < b ? -1 : 1),
    )[0] ?? 'government';
  const m: Motion = {
    id: nextMotionId(s),
    kind: 'impeachment',
    chamber: lowerChamber(s).id,
    position: null,
    billId: null,
    partyLines: impeachmentLines(s),
    threshold: SIMPLE,
    tiedToConfidence: false,
    publicSupport: -(approval - 45) / 30,
    successor: [],
    tabledBy,
    tabledTick: s.tick,
    voteTick: s.tick + 1,
  };
  s.politics.motions.push(m);
  s.politics.lastMotionTick = s.tick;
  return [
    {
      kind: 'MotionTabled',
      data: {
        motionId: m.id,
        motionKind: m.kind,
        tabledBy: m.tabledBy,
        voteTick: m.voteTick,
        successor: [],
      },
    },
  ];
}

function maybeNoConfidence(s: WorldState, content: ContentBundle): PolEvent[] {
  const O = content.politics.opposition;
  if (!s.constitution.confidence.required) return [];
  // M5: no motions while a government is still being formed.
  if (s.coalitionSys.formation) return [];
  if (
    s.politics.motions.some(
      (m) => m.kind === 'noConfidence' || m.kind === 'constructiveNoConfidence',
    )
  )
    return [];
  if (s.politics.lastMotionTick !== null && s.tick - s.politics.lastMotionTick < O.cooldown)
    return [];
  const size = lowerChamber(s).size;
  const govSeats = seatsOf(s, governmentParties(s));
  const approval = s.nation.society.approval;
  const weak =
    approval < O.approvalBelow ||
    (govSeats < majorityOf(size) && approval < O.minorityApprovalBelow);
  if (!weak || (size - govSeats) / size < O.minOppositionShare) return [];
  const m = tableNoConfidence(s, content, s.tick + 1); // vote next cycle: one cycle of warning
  return [
    {
      kind: 'MotionTabled',
      data: {
        motionId: m.id,
        motionKind: m.kind,
        tabledBy: m.tabledBy,
        voteTick: m.voteTick,
        successor: [...m.successor],
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Falling governments
// ---------------------------------------------------------------------------------------------

function fall(s: WorldState, content: ContentBundle, m: Motion, events: PolEvent[]): Removal {
  void content;
  const own = playerParty(s);
  if (m.kind === 'constructiveNoConfidence') {
    const formateur = [...m.successor].sort(
      (a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0) || (a < b ? -1 : 1),
    )[0];
    if (formateur !== undefined) {
      const gov = { formateur, members: [...m.successor].sort(), seats: seatsOf(s, m.successor) };
      applyGovernment(s, gov, s.tick, content);
      events.push({ kind: 'GovernmentFell', data: { motionId: m.id, outcome: 'successor' } });
      events.push({
        kind: 'GovernmentFormed',
        data: { formateur, members: gov.members, seats: gov.seats },
      });
    }
    return 'noConfidence';
  }
  const c = s.constitution;
  const election =
    c.confidence.onFall === 'election' ||
    (c.confidence.mode === 'constructive' &&
      c.snapElection.whoCalls === 'automaticOnFailedConfidence');
  if (election) {
    s.politics.snapPending = true;
    s.politics.motions = [];
    events.push({ kind: 'GovernmentFell', data: { motionId: m.id, outcome: 'election' } });
    events.push({ kind: 'SnapElectionCalled', data: { electionTick: s.tick } });
    return null;
  }
  const exclude = own ? [own] : [];
  const formateur = largestParty(s.parties, exclude);
  const gov =
    formateur === null
      ? { formateur: own as PartyId, members: own ? [own] : [], seats: own ? seatsOf(s, [own]) : 0 }
      : bestGovernment(s.parties, content, majorityOf(lowerChamber(s).size), formateur, {
          exclude,
        });
  applyGovernment(s, gov, s.tick, content);
  events.push({ kind: 'GovernmentFell', data: { motionId: m.id, outcome: 'formation' } });
  events.push({
    kind: 'GovernmentFormed',
    data: { formateur: gov.formateur, members: gov.members, seats: gov.seats },
  });
  return 'noConfidence';
}

/** Did this vote bring the government down? (No confidence votes without a confidence rule.) */
function toppled(s: WorldState, m: Motion, passed: boolean): boolean {
  if (!s.constitution.confidence.required) return false;
  if (m.kind === 'noConfidence' || m.kind === 'constructiveNoConfidence') return passed;
  if (m.kind === 'confidence') return !passed;
  return m.tiedToConfidence && !passed;
}

// ---------------------------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------------------------

export interface DraftArgs {
  title: string;
  position: Ideology;
  tags: string[];
  publicSupport: number;
}

export function draftBill(s: WorldState, args: DraftArgs): Bill {
  const id = brand<BillId>(`bill:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  const bill: Bill = {
    id,
    title: args.title,
    sponsor: s.player.actorId,
    ministry: s.institutions.executive.headOfGovernment,
    clauses: [],
    amendments: [],
    status: 'Draft',
    stageHistory: [{ status: 'Draft', tick: s.tick, event: null }],
    constitutionalRisk: 0,
    publicSalience: 0,
    tags: [...args.tags],
    riders: [],
    sunsetTick: null,
    position: { ...args.position },
    publicSupport: args.publicSupport,
    tiedToConfidence: false,
    stageEnteredTick: s.tick,
    delayUntil: null,
    enactedTick: null,
    fidelity: [],
    reportedFidelity: [],
    appliedEffects: [],
    levers: {},
    ruling: null,
    budget: null,
    repeals: null,
    treaty: null,
  };
  s.laws.pipeline.push(bill);
  return bill;
}

/** Section 10: a bill about to become law first faces the court (if reviewable). */
function toEnacted(s: WorldState, content: ContentBundle, b: Bill, events: PolEvent[]): void {
  if (!reviewable(s, content, b)) {
    setStage(s, b, 'Enacted', events);
    return;
  }
  setStage(s, b, 'JudicialReview', events);
  const { ruling, p } = reviewBill(s, content, b);
  b.ruling = ruling;
  events.push({ kind: 'JudicialRuling', data: { billId: b.id, ruling, p } });
  setStage(s, b, ruling === 'struck' ? 'Killed' : 'Enacted', events);
}

function setStage(s: WorldState, b: Bill, to: BillStatus, events: PolEvent[]): void {
  events.push({ kind: 'BillStageChanged', data: { billId: b.id, from: b.status, to } });
  b.status = to;
  b.stageEnteredTick = s.tick;
  b.stageHistory.push({ status: to, tick: s.tick, event: null });
}

function billMotion(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  kind: 'bill' | 'override',
  threshold: ThresholdRule,
): Motion {
  const gov = governmentParties(s);
  const boycott = boycottingPartners(s.coalition);
  const lines: Record<PartyId, PartyLine> = {};
  for (const p of partyIds(s)) {
    const party = s.parties[p];
    if (gov.includes(p)) lines[p] = boycott.includes(p) ? 'no' : 'yes';
    else if (!party || !b.position) lines[p] = 'free';
    else {
      const d = ideologyDistance(party.ideology, b.position);
      lines[p] =
        d < content.law.bill.supportDistance
          ? 'yes'
          : d > content.law.bill.opposeDistance
            ? 'no'
            : 'free';
    }
  }
  return {
    id: nextMotionId(s),
    kind,
    chamber: lowerChamber(s).id,
    position: b.position ? { ...b.position } : null,
    billId: b.id,
    partyLines: lines,
    threshold,
    tiedToConfidence: b.tiedToConfidence,
    publicSupport: b.publicSupport,
    successor: [],
    tabledBy: 'government',
    tabledTick: s.tick,
    voteTick: s.tick,
  };
}

function officeHolderPosition(s: WorldState, office: OfficeId | null): Ideology | null {
  const holder = office ? s.institutions.offices[office]?.holder : null;
  const a = holder ? s.actors[holder] : undefined;
  return a ? a.ideology : null;
}

/** Advance one bill by one stage. Returns a removal if a confidence-tied bill failed. */
function advanceBill(s: WorldState, content: ContentBundle, b: Bill, events: PolEvent[]): Removal {
  const c = s.constitution;
  if (b.delayUntil !== null && s.tick < b.delayUntil) return null;
  switch (b.status) {
    case 'Introduced': {
      // M5: amendments arrive as the bill goes to committee (or straight to debate).
      for (const am of generateAmendments(s, content, b))
        events.push({
          kind: 'AmendmentProposed',
          data: { billId: b.id, amendment: am.id, by: am.by, kind: am.kind },
        });
      setStage(s, b, c.procedure.committeeStage ? 'Committee' : 'Debate', events);
      return null;
    }
    case 'Committee': {
      const chair = officeHolderPosition(s, brand<OfficeId>('office:speaker'));
      if (
        b.delayUntil === null &&
        chair &&
        b.position &&
        ideologyDistance(chair, b.position) > content.politics.committee.hostileDistance &&
        content.politics.committee.delayCycles > 0
      ) {
        b.delayUntil = s.tick + content.politics.committee.delayCycles;
        return null;
      }
      setStage(s, b, 'Debate', events);
      return null;
    }
    case 'Debate': {
      // M5: unanswered amendments lapse as rejected; the opposition's leader answers in debate.
      closeAmendments(s, content, b);
      const oppLeader = oppositionLeader(s);
      if (oppLeader) {
        const sp = giveSpeech(s, content, b, 'partisan', oppLeader, 'opposition');
        events.push({
          kind: 'SpeechGiven',
          data: {
            billId: b.id,
            speaker: oppLeader,
            tone: 'opposition',
            tier: sp.tier,
            support: sp.support,
          },
        });
      }
      // M10 slice 5: a treaty's ratification votes under the treaty's own threshold.
      const m = billMotion(s, content, b, 'bill', billThreshold(s, b));
      const { record, rollCall } = resolveVote(s, content, m);
      s.politics.lastVote = record;
      noteRatificationVote(s, b, record);
      events.push({ kind: 'VoteHeld', data: { record, rollCall } });
      if (!record.passed) {
        setStage(s, b, 'Killed', events);
        return toppled(s, m, false) ? fall(s, content, m, events) : null;
      }
      setStage(s, b, c.chambers.length > 1 ? 'VoteChamber2' : 'ExecutiveAction', events);
      return null;
    }
    case 'VoteChamber2': {
      // M10 slice 6b: the second chamber votes by party blocs; a filibuster may hold it back.
      const up = s.institutions.legislature.upper;
      if (!up) {
        setStage(s, b, 'ExecutiveAction', events);
        return null;
      }
      const r = upperStage(s, content, b.id, b.position, billThreshold(s, b));
      if (r.cloture && !r.cloture.held) {
        const waited = s.politics.presidency?.filibustered[b.id] ?? 1;
        events.push({ kind: 'Filibustered', data: { billId: b.id, waited, killed: !r.waiting } });
        if (r.waiting) b.delayUntil = s.tick + 1;
        else {
          noteRatificationTally(s, b, r.cloture.tally, false);
          setStage(s, b, 'Killed', events);
        }
        return null;
      }
      if (r.tally) {
        events.push({
          kind: 'UpperVoteHeld',
          data: {
            billId: b.id,
            chamber: up.chamber,
            tally: r.tally,
            passed: r.passed,
            purpose: 'bill',
          },
        });
        noteRatificationTally(s, b, r.tally, r.passed);
      }
      setStage(s, b, r.passed ? 'ExecutiveAction' : 'Killed', events);
      return null;
    }
    case 'ExecutiveAction': {
      const holderOffice =
        c.veto.holder === 'headOfState'
          ? s.institutions.executive.headOfState
          : c.veto.holder === 'headOfGovernment'
            ? s.institutions.executive.headOfGovernment
            : null;
      // M10 slice 6b: a dual executive's president vetoes from its party's position (more
      // readily in cohabitation); a presidential regime's veto is yours, never turned on your bills.
      const pv = presidentialVeto(s, content);
      const pos = pv ? pv.position : officeHolderPosition(s, holderOffice);
      const vetoed =
        c.regime !== 'presidential' &&
        c.veto.holder !== 'none' &&
        c.veto.holder !== 'headOfGovernment' &&
        pos !== null &&
        b.position !== null &&
        ideologyDistance(pos, b.position) > (pv ? pv.distance : content.politics.veto.distance);
      if (vetoed) setStage(s, b, 'Override', events);
      else toEnacted(s, content, b, events);
      return null;
    }
    case 'Override': {
      const rule = c.veto.override;
      if (!rule) {
        setStage(s, b, 'Killed', events);
        return null;
      }
      const m = billMotion(s, content, b, 'override', rule);
      const { record, rollCall } = resolveVote(s, content, m);
      s.politics.lastVote = record;
      events.push({ kind: 'VoteHeld', data: { record, rollCall } });
      // M10 slice 6b: an override needs every chamber.
      const chambersVoted = [{ tally: record.tally, members: lowerChamber(s).size }];
      const up = s.institutions.legislature.upper;
      if (up) {
        const tally = upperVote(
          s,
          content,
          `override|${b.id}|${s.tick}`,
          upperLines(s),
          b.position,
        );
        events.push({
          kind: 'UpperVoteHeld',
          data: {
            billId: b.id,
            chamber: up.chamber,
            tally,
            passed: thresholdMet(rule, tally, up.size),
            purpose: 'override',
          },
        });
        chambersVoted.push({ tally, members: up.size });
      }
      const ok = overrideSucceeds(rule, chambersVoted);
      if (ok) toEnacted(s, content, b, events);
      else setStage(s, b, 'Killed', events);
      return null;
    }
    default:
      return null;
  }
}

/** Player actions on bills (the SPEC `Propose` command). Returns an error message or null. */
export function proposeBill(s: WorldState, billId: BillId, action: string): string | null {
  const b = s.laws.pipeline.find((x) => x.id === billId);
  if (!b) return `no bill ${billId} in the pipeline`;
  switch (action) {
    case 'introduce':
      // Section 10 test 1: a killed bill stays killed for the rest of the cycle.
      if (b.status === 'Killed' && b.stageEnteredTick >= s.tick)
        return 'a killed bill cannot be re-introduced in the same cycle';
      if (b.status !== 'Draft' && b.status !== 'Killed') return `bill ${billId} is not a draft`;
      b.delayUntil = null;
      b.status = 'Introduced';
      b.stageEnteredTick = s.tick;
      b.stageHistory.push({ status: 'Introduced', tick: s.tick, event: null });
      return null;
    case 'withdraw':
      retargetSubject(s.flags, billId, null);
      s.laws.pipeline = s.laws.pipeline.filter((x) => x.id !== billId);
      return null;
    case 'tieToConfidence':
      if (b.status === 'Killed' || b.status === 'Enacted')
        return 'too late to tie this bill to confidence';
      b.tiedToConfidence = true;
      return null;
    default:
      return `the constitution gives the head of government no "${action}" power here`;
  }
}

// ---------------------------------------------------------------------------------------------
// Resolution phase
// ---------------------------------------------------------------------------------------------

/** Resolve due motions (sorted by id), then advance bills one stage each. */
export function processResolution(s: WorldState, content: ContentBundle): ProcedureResult {
  const events: PolEvent[] = [];
  const due = s.politics.motions
    .filter((m) => m.voteTick <= s.tick)
    .sort((a, b) => Number(a.id.slice(7)) - Number(b.id.slice(7)));
  for (const m of due) {
    s.politics.motions = s.politics.motions.filter((x) => x.id !== m.id);
    // M10 slice 6b: impeachment: the initiating vote, then (a cycle later) the trial.
    if (m.kind === 'impeachmentTrial') {
      const t = impeachmentTrial(s, content, m);
      events.push({
        kind: 'ImpeachmentVoted',
        data: { motionId: m.id, stage: 'trial', convicted: t.convicted },
      });
      if (t.convicted) return { events, removed: 'impeached' };
      continue;
    }
    if (m.kind === 'impeachment') {
      const { record, rollCall } = resolveVote(s, content, m);
      s.politics.lastVote = record;
      events.push({ kind: 'VoteHeld', data: { record, rollCall } });
      events.push({
        kind: 'ImpeachmentVoted',
        data: { motionId: m.id, stage: 'initiation', convicted: false },
      });
      if (record.passed) {
        const trial: Motion = {
          ...m,
          id: nextMotionId(s),
          kind: 'impeachmentTrial',
          threshold: { ...s.constitution.impeachment.threshold },
          tabledTick: s.tick,
          voteTick: s.tick + 1,
        };
        s.politics.motions.push(trial);
        events.push({
          kind: 'MotionTabled',
          data: {
            motionId: trial.id,
            motionKind: trial.kind,
            tabledBy: trial.tabledBy,
            voteTick: trial.voteTick,
            successor: [],
          },
        });
      }
      continue;
    }
    const { record, rollCall } = resolveVote(s, content, m);
    s.politics.lastVote = record;
    events.push({ kind: 'VoteHeld', data: { record, rollCall } });
    if (toppled(s, m, record.passed)) {
      const removed = fall(s, content, m, events);
      return { events, removed };
    }
  }
  for (const b of [...s.laws.pipeline].sort(
    (x, y) => Number(x.id.slice(5)) - Number(y.id.slice(5)),
  )) {
    const removed = advanceBill(s, content, b, events);
    if (removed) return { events, removed };
    if (s.politics.snapPending) break;
  }
  // Enacted bills leave the pipeline and take effect; killed ones stay on the books for a while
  // (pruned at Briefing) so they can be re-introduced in a later cycle. The passed set is taken
  // first: enactLaw moves a bill on to Implementation, so a status filter afterwards would keep
  // it, leaving a stale copy in the pipeline forever (D-112).
  const passed = new Set(s.laws.pipeline.filter((b) => b.status === 'Enacted'));
  for (const b of s.laws.pipeline)
    if (passed.has(b)) {
      s.laws.enacted.push(b);
      // M5: enacted law moves government policy (what coalition policy clauses test).
      if (b.position) shiftPolicy(s.coalitionSys, b.position, content.coalition.policy.enactShift);
      events.push(...enactLaw(s, content, b));
      enactBudget(s, b);
      enactRepeal(s, content, b);
    }
  s.laws.pipeline = s.laws.pipeline.filter((b) => !passed.has(b));
  // M10 slice 5: ratified treaties come into force; rejected ones leave the pipeline.
  events.push(...settleRatifications(s, content, [...passed]));
  return { events, removed: null };
}

// ---------------------------------------------------------------------------------------------
// Elections
// ---------------------------------------------------------------------------------------------

/** Ask for an early election (head of government's power). Returns an error message or null. */
export function callSnapElection(s: WorldState): string | null {
  const c = s.constitution;
  if (c.snapElection.whoCalls !== 'headOfGovernment')
    return 'this constitution does not let the head of government call an election';
  if (s.tick < s.politics.snapCallableFromTick)
    return `too soon: an early election can be called from cycle ${s.politics.snapCallableFromTick}`;
  if (s.politics.snapPending) return 'an election is already called';
  s.politics.snapPending = true;
  return null;
}

/** Is an election due at the end of this cycle? (M10 slice 6b: or the presidency's.) */
export function electionDue(s: WorldState): boolean {
  return s.politics.snapPending || s.tick >= s.politics.nextElectionTick || presidencyDue(s);
}

/**
 * Can the player's party lead the next government (D-102)? Always when it is the largest; under
 * `incumbentCamp` also when the outgoing government (the parties in it before the election,
 * read from `inGovernment`, so call this after reseating and before a new government is
 * applied) still holds a majority together and none of them refuses another.
 */
export function campCanGovern(s: WorldState, content: ContentBundle, own: PartyId): boolean {
  if (largestParty(s.parties) === own) return true;
  if (content.coalition.formation.formateurRule !== 'incumbentCamp') return false;
  if (!s.parties[own]?.inGovernment) return false;
  const camp = partyIds(s).filter((p) => s.parties[p]?.inGovernment);
  const seats = camp.reduce((n, p) => n + (s.parties[p]?.seats ?? 0), 0);
  return seats >= s.institutions.legislature.majority && !partnerVeto(s.parties, camp);
}

/**
 * The Election phase: the legislative election when due (or called), and (M10 slice 6b) the
 * presidential run-off when the presidency's term is up. Under a presidential regime, losing
 * the run-off ends the run.
 */
export function holdElection(s: WorldState, content: ContentBundle): ProcedureResult {
  // The legislative election runs unless only the presidency is due (a dual executive whose
  // terms differ).
  const legislative =
    s.politics.snapPending || s.tick >= s.politics.nextElectionTick || !presidencyDue(s);
  const r: ProcedureResult = legislative
    ? holdLegislativeElection(s, content)
    : { events: [], removed: null };
  if (r.removed || !presidencyDue(s)) return r;
  const own = playerParty(s);
  // The run-off reads the vote just cast, or a fresh national vote between legislative terms.
  const votes = legislative
    ? (s.politics.history[s.politics.history.length - 1]?.votes ?? {})
    : runElection(
        s,
        content,
        rngStream(s.rng, 'elections').fork(`presidency|${s.tick}`),
        true,
        content.difficulty.tiers[s.difficulty.tier].volatilityScale,
      ).votesPct;
  const p = presidentialElection(s, content, votes, own);
  r.events.push({
    kind: 'PresidentialElectionHeld',
    data: { finalists: Object.keys(p.shares).sort(), shares: { ...p.shares }, winner: p.winner },
  });
  return p.lost ? { events: r.events, removed: 'removed' } : r;
}

/** Hold the lower-chamber election, reseat the chambers, and form a government. */
function holdLegislativeElection(s: WorldState, content: ContentBundle): ProcedureResult {
  const events: PolEvent[] = [];
  const snap = s.politics.snapPending;
  // Election noise scales with the tier (D-102): steadier on Observer, wilder on Day 50.
  const outcome = runElection(
    s,
    content,
    rngStream(s.rng, 'elections'),
    true,
    content.difficulty.tiers[s.difficulty.tier].volatilityScale,
  );
  const chamber = s.institutions.legislature.chambers[0];
  if (chamber && outcome.totalSeats !== chamber.size) {
    chamber.size = outcome.totalSeats;
    s.institutions.legislature.majority = majorityOf(outcome.totalSeats);
  }
  for (const p of partyIds(s)) {
    const party = s.parties[p];
    if (!party) continue;
    party.seats = outcome.seats[p] ?? 0;
    party.voteShare = Math.round((outcome.votesPct[p] ?? 0) * 10) / 10;
  }
  seatLegislators(s, content, outcome);
  seatUpper(s, outcome.votesPct);
  // M5: real formation. The formateur is the largest party, or (D-102, `incumbentCamp`) the
  // player's party while it can still build a clean majority. If it is the player's, the
  // player governs as caretaker and negotiates; otherwise the formateur forms on default terms.
  for (const ses of s.coalitionSys.sessions) if (ses.status === 'open') ses.status = 'failed';
  s.coalitionSys.formation = null;
  const own = playerParty(s);
  const largest = largestParty(s.parties) ?? (own as PartyId);
  // M10 slice 6b: a presidential executive keeps governing alone; the chambers only change.
  const presidential = s.constitution.regime === 'presidential' && own !== null;
  const formateur: PartyId =
    presidential || (own && campCanGovern(s, content, own)) ? (own ?? largest) : largest;
  const gov = presidential
    ? { formateur, members: [formateur], seats: seatsOf(s, [formateur]) }
    : formateur === own
      ? startFormation(s, content, formateur)
      : bestGovernment(s.parties, content, s.institutions.legislature.majority, formateur, {
          ego: leaderEgo(s),
        });
  if (formateur !== own || presidential) applyGovernment(s, gov, s.tick, content);
  const pol = s.politics;
  pol.term += 1;
  pol.lastElectionTick = s.tick;
  pol.nextElectionTick =
    s.tick +
    (s.constitution.chambers.find((c) => c.role === 'lower')?.termTicks ??
      content.tunables.engine.cyclesPerTerm);
  pol.snapCallableFromTick = s.tick + s.constitution.snapElection.cooldownTicks;
  pol.snapPending = false;
  pol.motions = [];
  pol.history = [
    ...pol.history,
    {
      tick: s.tick,
      term: pol.term,
      snap,
      votes: { ...outcome.votesPct },
      seats: { ...outcome.seats },
      turnout: outcome.turnout,
    },
  ].slice(-HISTORY_LIMIT);
  s.player.planBTokens = content.tunables.player.planBTokensPerTerm;
  events.push({
    kind: 'ElectionHeld',
    data: {
      term: pol.term,
      snap,
      votes: { ...outcome.votesPct },
      seats: { ...outcome.seats },
      turnout: outcome.turnout,
    },
  });
  const f = activeFormation(s);
  if (f)
    events.push({
      kind: 'FormationStarted',
      data: { formateur: f.formateur, deadline: f.deadline, options: formationOptions(s, content) },
    });
  else
    events.push({
      kind: 'GovernmentFormed',
      data: { formateur: gov.formateur, members: gov.members, seats: gov.seats },
    });
  return { events, removed: gov.formateur === playerParty(s) ? null : 'removed' };
}
