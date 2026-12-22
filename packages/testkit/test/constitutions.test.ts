/**
 * M10 slice 6b: the three remaining section 8 presets (Levant-style, Presidential-republic,
 * Semi-presidential) and the procedure they need: a second chamber voting by party blocs, the
 * filibuster and cloture, overrides in both chambers (section 8 test 3 at the engine level; the
 * 30-case table is in electoral.test.ts), impeachment, the presidential run-off, cohabitation, and
 * executive orders.
 */
import { describe, expect, it } from 'vitest';
import { lintContent } from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import {
  cloneJson,
  cohabitation,
  cohabitationUpkeep,
  decree,
  deserializeSave,
  draftBill,
  governmentParties,
  holdElection,
  ideologyDistance,
  impeachmentTrial,
  maybeImpeach,
  maybeTableOpposition,
  mergeParties,
  playerParty,
  presidentialVeto,
  processResolution,
  runoff,
  serializeSave,
  STATE_VERSION,
  upperStage,
  validateState,
  type GameEvent,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, randomBot, testEngine } from '../src';

const content = loadContent();

function preset(constitutionId: string, seed = 1): WorldState {
  return cloneJson(buildWorld({ seed, constitutionId }).state);
}

const ids = (s: WorldState): PartyId[] => (Object.keys(s.parties) as PartyId[]).sort();
const opposition = (s: WorldState): PartyId[] => ids(s).filter((p) => !s.parties[p]?.inGovernment);
const FAR = { economic: 100, social: 100, national: 100, authority: 100 };

/** Put the whole upper chamber in two parties' hands. */
function rigUpper(s: WorldState, a: PartyId, na: number, b: PartyId): void {
  const up = s.institutions.legislature.upper!;
  const seats: Record<PartyId, number> = {};
  for (const p of ids(s)) seats[p] = 0;
  seats[a] = na;
  seats[b] = up.size - na;
  up.seats = seats;
}

/** The opposition party farthest from a position. */
function farthest(s: WorldState, pos: typeof FAR): PartyId {
  return [...opposition(s)].sort(
    (x, y) =>
      ideologyDistance(s.parties[y]!.ideology, pos) - ideologyDistance(s.parties[x]!.ideology, pos),
  )[0]!;
}

describe('the presets generate valid worlds', () => {
  it('Levant-style: one fragmented chamber, a low threshold, no president', () => {
    const s = preset('levant_style');
    const tpl = content.nations.find((n) => n.id === 'valdoria')!;
    expect(validateState(s)).toEqual([]);
    expect(ids(s).length).toBe(
      Math.min(
        tpl.parties.pool.length,
        tpl.parties.count + s.constitution.fragmentation.extraParties,
      ),
    );
    expect(ids(s).length).toBeGreaterThan(tpl.parties.count);
    expect(s.constitution.electoral['majlis']?.threshold).toBe(1.5);
    expect(s.institutions.legislature.upper).toBeNull();
    expect(s.politics.presidency).toBeNull();
  });

  it('Presidential: you are president, your party governs alone, two chambers', () => {
    const s = preset('presidential_republic');
    expect(validateState(s)).toEqual([]);
    const own = playerParty(s)!;
    expect(governmentParties(s)).toEqual([own]);
    expect(s.politics.presidency?.party).toBe(own);
    const up = s.institutions.legislature.upper!;
    expect(Object.values(up.seats).reduce((a, b) => a + b, 0)).toBe(100);
    // The run-off falls with the legislative election.
    expect(s.politics.presidency?.nextElectionTick).toBe(s.politics.nextElectionTick);
  });

  it('Semi-presidential: an elected president of some party, a senate of 150', () => {
    const s = preset('semi_presidential');
    expect(validateState(s)).toEqual([]);
    expect(s.politics.presidency?.party).not.toBeNull();
    expect(s.institutions.legislature.upper?.size).toBe(150);
  });

  it('the default constitution is untouched: no upper chamber, no presidency', () => {
    const s = cloneJson(buildWorld({ seed: 1 }).state);
    expect(s.institutions.legislature.upper).toBeNull();
    expect(s.politics.presidency).toBeNull();
  });
});

describe('the second chamber', () => {
  it('a filibuster holds a bill short of cloture, then kills it', () => {
    const s = preset('presidential_republic');
    const own = playerParty(s)!;
    rigUpper(s, own, 30, farthest(s, FAR));
    const rule = { kind: 'simple', fraction: null, of: 'present' } as const;
    const first = upperStage(s, content, 'bill:x' as never, FAR, rule);
    expect(first.cloture?.held).toBe(false);
    expect(first.waiting).toBe(true);
    expect(s.politics.presidency?.filibustered['bill:x' as never]).toBe(1);
    const second = upperStage(s, content, 'bill:x' as never, FAR, rule);
    expect(second.passed).toBe(false);
    expect(second.waiting).toBe(content.politics.upper.filibusterCycles > 2);
  });

  it('with cloture in hand the bill is voted on by party blocs', () => {
    const s = preset('presidential_republic');
    const own = playerParty(s)!;
    rigUpper(s, own, 90, farthest(s, FAR));
    const rule = { kind: 'simple', fraction: null, of: 'present' } as const;
    const r = upperStage(s, content, 'bill:y' as never, FAR, rule);
    expect(r.cloture?.held).toBe(true);
    expect(r.passed).toBe(true);
    expect(r.tally!.yes + r.tally!.no).toBe(100);
    expect(s.politics.presidency?.filibustered['bill:y' as never]).toBeUndefined();
  });

  it('section 8 test 3: a veto override needs both chambers', () => {
    const s = preset('semi_presidential');
    const own = playerParty(s)!;
    const enemy = farthest(s, FAR);
    rigUpper(s, own, 0, enemy);
    const b = draftBill(s, { title: 'Test bill', position: FAR, tags: [], publicSupport: 0 });
    b.status = 'Override';
    b.stageEnteredTick = s.tick - 1;
    const r = processResolution(s, content);
    const upper = r.events.find(
      (e) => e.kind === 'UpperVoteHeld' && e.data.purpose === 'override',
    ) as Extract<(typeof r.events)[number], { kind: 'UpperVoteHeld' }> | undefined;
    expect(upper?.data.passed).toBe(false);
    expect(b.status).toBe('Killed');
  });
});

describe('impeachment', () => {
  /** A presidential world where your party lacks a house majority. */
  function minority(): WorldState {
    for (let seed = 1; seed < 60; seed++) {
      const s = preset('presidential_republic', seed);
      const own = playerParty(s)!;
      if ((s.parties[own]?.seats ?? 0) < s.institutions.legislature.majority) return s;
    }
    throw new Error('no minority seed');
  }

  it('is tabled a cycle ahead when the opposition holds the house and you look weak', () => {
    const s = minority();
    s.nation.society.approval = 60;
    s.politics.lastMotionTick = null;
    expect(maybeImpeach(s, content)).toEqual([]);
    s.nation.society.approval = 20;
    const ev = maybeImpeach(s, content);
    expect(ev).toHaveLength(1);
    const m = s.politics.motions.find((x) => x.kind === 'impeachment')!;
    expect(m.voteTick).toBe(s.tick + 1);
    // Not twice.
    expect(maybeImpeach(s, content)).toEqual([]);
  });

  it('never comes in a parliamentary regime, and a presidential one has no confidence votes', () => {
    const p = cloneJson(buildWorld({ seed: 1 }).state);
    p.nation.society.approval = 5;
    expect(maybeImpeach(p, content)).toEqual([]);
    const s = minority();
    s.nation.society.approval = 5;
    s.politics.lastMotionTick = null;
    maybeTableOpposition(s, content);
    expect(s.politics.motions.some((m) => m.kind.includes('onfidence'))).toBe(false);
  });

  it('the senate convicts by two thirds of all senators; a court by its odds', () => {
    const s = minority();
    s.nation.society.approval = 0;
    s.politics.lastMotionTick = null;
    maybeImpeach(s, content);
    const m = s.politics.motions.find((x) => x.kind === 'impeachment')!;
    const own = playerParty(s)!;
    const enemy = opposition(s)[0]!;
    rigUpper(s, own, 10, enemy);
    expect(impeachmentTrial(s, content, m).convicted).toBe(true);
    rigUpper(s, own, 40, enemy);
    expect(impeachmentTrial(s, content, m).convicted).toBe(false);
    s.constitution.impeachment.trial = 'court';
    expect(impeachmentTrial(s, content, m).p).toBeCloseTo(content.politics.impeachment.court.base);
  });

  it('a passed initiation tables the trial; a conviction ends the run', () => {
    const s = minority();
    s.nation.society.approval = 0;
    s.politics.lastMotionTick = null;
    maybeImpeach(s, content);
    const m = s.politics.motions.find((x) => x.kind === 'impeachment')!;
    m.voteTick = s.tick;
    for (const p of ids(s)) if (!s.parties[p]?.inGovernment) s.parties[p]!.cohesion = 100;
    const r1 = processResolution(s, content);
    expect(r1.events.some((e) => e.kind === 'ImpeachmentVoted')).toBe(true);
    const trial = s.politics.motions.find((x) => x.kind === 'impeachmentTrial');
    if (!trial) throw new Error('the house acquitted');
    expect(trial.voteTick).toBe(s.tick + 1);
    rigUpper(s, playerParty(s)!, 0, opposition(s)[0]!);
    s.tick += 1;
    expect(processResolution(s, content).removed).toBe('impeached');
  });
});

describe('the presidency', () => {
  it('the run-off: the top two, everyone else split by closeness, an incumbency edge and a record', () => {
    const s = preset('semi_presidential');
    s.politics.presidency!.party = null;
    const [a, b, ...rest] = ids(s);
    const votes: Record<PartyId, number> = {};
    votes[a!] = 30;
    votes[b!] = 29;
    rest.forEach((p) => (votes[p] = 41 / rest.length));
    const r = runoff(s, content, votes)!;
    expect(r.finalists.sort()).toEqual([a, b].sort());
    let va = 30;
    let vb = 29;
    for (const p of rest) {
      const da = ideologyDistance(s.parties[p]!.ideology, s.parties[a!]!.ideology);
      const db = ideologyDistance(s.parties[p]!.ideology, s.parties[b!]!.ideology);
      // D-137: the nearer finalist gets the larger part, not all of it.
      va += (0.7 * (votes[p] ?? 0) * db) / (da + db);
      vb += (0.7 * (votes[p] ?? 0) * da) / (da + db);
    }
    expect(r.winner).toBe(va >= vb ? a : b);
    expect(r.shares[a!]!).toBeCloseTo((va / (va + vb)) * 100, 1);
    // The incumbency edge goes to the sitting president's party.
    const loser = r.winner === a ? b! : a!;
    s.politics.presidency!.party = loser;
    const withEdge = runoff(s, content, votes)!;
    expect(withEdge.shares[loser]!).toBeGreaterThan(r.shares[loser]!);
    // A sitting president in government runs on the public's view of it; one outside does not.
    const share = (approval: number, inGovernment: boolean): number => {
      s.nation.society.approval = approval;
      s.parties[loser]!.inGovernment = inGovernment;
      return runoff(s, content, votes)!.shares[loser]!;
    };
    expect(share(65, true)).toBeGreaterThan(share(50, true));
    expect(share(35, true)).toBeLessThan(share(50, true));
    expect(share(65, false)).toBe(share(35, false));
  });

  it('a presidential regime: losing the run-off ends the run', () => {
    const s = preset('presidential_republic');
    const own = playerParty(s)!;
    s.parties[own]!.appeal = 0.001;
    s.tick = s.politics.nextElectionTick;
    const r = holdElection(s, content);
    const held = r.events.find((e) => e.kind === 'PresidentialElectionHeld') as
      | Extract<(typeof r.events)[number], { kind: 'PresidentialElectionHeld' }>
      | undefined;
    expect(held).toBeDefined();
    expect(held!.data.winner).not.toBe(own);
    expect(r.removed).toBe('removed');
  });

  it('a dual executive: the run-off only changes the president', () => {
    const s = preset('semi_presidential');
    s.tick = s.politics.presidency!.nextElectionTick;
    s.politics.nextElectionTick = s.tick + 5;
    const r = holdElection(s, content);
    expect(r.removed).toBeNull();
    expect(r.events.map((e) => e.kind)).toEqual(['PresidentialElectionHeld']);
    expect(s.politics.presidency!.nextElectionTick).toBe(s.tick + 20);
  });
});

describe('cohabitation', () => {
  function cohabiting(): WorldState {
    const s = preset('semi_presidential');
    s.politics.presidency!.party = opposition(s)[0]!;
    s.politics.snapCallableFromTick = 0;
    return s;
  }

  it('the president vetoes more readily and keeps the decree', () => {
    const s = cohabiting();
    expect(cohabitation(s)).toBe(true);
    expect(presidentialVeto(s, content)?.distance).toBe(content.politics.cohabitation.vetoDistance);
    expect(decree(s, content, { clauses: [{ def: 'defense_spending' }] })).toMatch(/cohabitation/);
    s.politics.presidency!.party = playerParty(s);
    expect(cohabitation(s)).toBe(false);
    expect(presidentialVeto(s, content)?.distance).toBe(content.politics.veto.distance);
  });

  it('warns, then dissolves the assembly while your approval stays low', () => {
    const s = cohabiting();
    s.nation.society.approval = 20;
    const w = cohabitationUpkeep(s, content);
    expect(w.map((e) => e.kind)).toEqual(['DissolutionWarned']);
    expect(cohabitationUpkeep(s, content)).toEqual([]);
    s.tick += content.politics.cohabitation.warning;
    expect(cohabitationUpkeep(s, content).map((e) => e.kind)).toEqual(['AssemblyDissolved']);
    expect(s.politics.snapPending).toBe(true);
  });

  it('a recovery before the deadline stays the president’s hand', () => {
    const s = cohabiting();
    s.nation.society.approval = 20;
    cohabitationUpkeep(s, content);
    s.nation.society.approval = 60;
    s.tick += content.politics.cohabitation.warning;
    expect(cohabitationUpkeep(s, content)).toEqual([]);
    expect(s.politics.snapPending).toBe(false);
    expect(s.politics.presidency!.dissolveAt).toBeNull();
  });
});

describe('executive orders', () => {
  it('a presidential executive rules by order: shorter and cheaper than a decree', () => {
    const s = preset('presidential_republic');
    s.constitution.emergencyPowers.checks = ['legislature'];
    const slide = s.player.slide;
    const r = decree(s, content, { clauses: [{ def: 'defense_spending' }] });
    if (typeof r === 'string') throw new Error(r);
    expect(r.bill.sunsetTick).toBe(s.tick + content.law.executiveOrders.duration);
    expect(s.player.slide).toBe(slide + content.law.executiveOrders.slide);
    expect(validateState(s)).toEqual([]);
  });
});

describe('state', () => {
  it('a merger carries the upper seats and the presidency', () => {
    const s = preset('semi_presidential');
    const [from, into] = opposition(s);
    const up = s.institutions.legislature.upper!;
    const total = (up.seats[from!] ?? 0) + (up.seats[into!] ?? 0);
    s.politics.presidency!.party = from!;
    expect(mergeParties(s, null, null, from!, into!)).toBe(true);
    expect(up.seats[from!]).toBeUndefined();
    expect(up.seats[into!]).toBe(total);
    expect(s.politics.presidency!.party).toBe(into);
    expect(validateState(s)).toEqual([]);
  });

  it(`migrates a v16 save to v${STATE_VERSION}`, () => {
    const s = cloneJson(buildWorld({ seed: 2 }).state);
    delete (s.institutions.legislature as { upper?: unknown }).upper;
    delete (s.politics as { presidency?: unknown }).presidency;
    delete (s.constitution as { fragmentation?: unknown }).fragmentation;
    s.version = 16;
    const { save } = deserializeSave(serializeSave(s, content), {
      content,
    });
    expect(save.state.institutions.legislature.upper).toBeNull();
    expect(save.state.politics.presidency).toBeNull();
    expect(save.state.constitution.fragmentation).toEqual({ extraParties: 0 });
    expect(validateState(save.state)).toEqual([]);
  });

  it.each(['levant_style', 'presidential_republic', 'semi_presidential'])(
    '%s: whole cycles run clean under a random bot',
    (constitutionId) => {
      const engine = testEngine();
      for (const seed of [3, 4]) {
        let s = engine.init(defaultSetup(seed, { constitutionId }));
        const bot = randomBot(seed);
        const seen = new Set<string>();
        let n = 0;
        while (s.phase !== 'GameOver' && s.tick < 18 && n++ < 3000) {
          let r = engine.dispatch(s, bot.choose(engine.view(s, 'player'), s, engine.content));
          if (r.errors.length > 0) r = engine.dispatch(s, { t: 'AdvancePhase' });
          s = r.state;
          r.events.forEach((e: GameEvent) => seen.add(e.kind));
        }
        if (s.phase !== 'GameOver') expect(seen.has('ElectionHeld')).toBe(true);
        if (s.phase !== 'GameOver' && constitutionId === 'presidential_republic')
          expect(seen.has('PresidentialElectionHeld')).toBe(true);
        expect(n).toBeLessThan(3000);
        expect(validateState(s)).toEqual([]);
      }
    },
  );
});

describe('the constitution linter', () => {
  function data(): ContentData {
    const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = loadContent();
    return JSON.parse(JSON.stringify(rest)) as ContentData;
  }

  it('needs cloture for a filibuster, the lower chamber first, and real impeachment chambers', () => {
    const d = data();
    const c = d.constitutions.find((x) => x.id === 'presidential_republic')!;
    c.procedure.cloture = null;
    c.chambers.reverse();
    c.impeachment.trial = 'nowhere';
    const rules = lintContent(d).errors.map((e) => `${e.rule}:${e.path}`);
    expect(rules).toContain('structure:procedure.cloture');
    expect(rules).toContain('structure:chambers.0');
    expect(rules).toContain('dangling-ref:impeachment.trial');
  });
});
