/**
 * Section 9 acceptance, test 5 (negotiation terminates, deterministically) plus the session
 * mechanics: hard refusals reveal hidden red lines, partner red lines walk out, logrolling,
 * bluffs, sweeteners, attention costs, and the engine commands (M5 slice 3).
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  detachedStream,
  evaluateParty,
  openSession,
  playerNegotiate,
  playerParty,
  stateHash,
  type IssueId,
  type NegotiationSession,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const C = content.coalition;

function world(seed: number): WorldState {
  const { state } = buildWorld({ seed });
  state.player.attention = 1000;
  return state;
}

function others(s: WorldState): PartyId[] {
  const own = playerParty(s);
  return (Object.keys(s.parties) as PartyId[]).sort().filter((p) => p !== own);
}

function open(
  s: WorldState,
  parties: PartyId[],
  purpose: 'formation' | 'deal' = 'deal',
  maxRounds?: number,
): NegotiationSession {
  if (purpose === 'formation' && !s.coalitionSys.formation)
    s.coalitionSys.formation = {
      formateur: playerParty(s)!,
      startedTick: s.tick,
      deadline: s.tick + 2,
      attempt: 1,
      target: null,
    };
  const r = openSession(s, content, null, { parties, purpose, maxRounds });
  if (!r.ok) throw new Error(r.error.message);
  return r.session;
}

const policy = (axis: string): IssueId => brand<IssueId>(`issue:policy:${axis}`);

describe('negotiation terminates (section 9, test 5)', () => {
  it('with unlimited rounds every session ends within patienceRounds, whatever the player does', () => {
    const strategies = ['repeat', 'random', 'extreme'] as const;
    for (let seed = 1; seed <= 30; seed++)
      for (const strategy of strategies) {
        const s = world(seed);
        const ses = open(s, others(s), 'formation', 1_000_000);
        const r = detachedStream(seed, `neg-${strategy}`);
        let moves = 0;
        while (ses.status === 'open') {
          const axis = (['economic', 'social', 'national', 'authority'] as const)[moves % 4]!;
          const position =
            strategy === 'repeat'
              ? 0
              : strategy === 'extreme'
                ? 100
                : Math.round(r.next() * 200 - 100);
          const e = playerNegotiate(s, content, null, ses.id, { issue: policy(axis), position });
          expect(e).toBeNull();
          moves += 1;
          expect(moves).toBeLessThanOrEqual(C.negotiation.patienceRounds);
        }
        expect(['agreed', 'failed']).toContain(ses.status);
        expect(ses.round).toBeLessThanOrEqual(C.negotiation.patienceRounds);
      }
  });

  it('at maxRounds every party ends on Accept or WalkAway, and replays identically', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const run = (): { s: WorldState; ses: NegotiationSession } => {
        const s = world(seed);
        const ses = open(s, others(s), 'deal');
        for (let i = 0; i < C.negotiation.maxRounds && ses.status === 'open'; i++)
          playerNegotiate(s, content, null, ses.id, {
            issue: policy('economic'),
            position: -20 + i * 7,
          });
        return { s, ses };
      };
      const a = run();
      const b = run();
      expect(a.ses.status).not.toBe('open');
      expect(stateHash(a.s)).toBe(stateHash(b.s));
      expect(JSON.stringify(a.ses.log)).toBe(JSON.stringify(b.ses.log));
      // Every party that was at the table ends with a decisive answer.
      const startParties = others(a.s);
      for (const p of startParties) {
        const last = [...a.ses.log].reverse().find((m) => m.by === p);
        if (!last) continue;
        if (a.ses.round >= C.negotiation.maxRounds)
          expect(['Accept', 'WalkAway']).toContain(last.t);
      }
    }
  });
});

describe('party AI', () => {
  it('a generous package is accepted in the first round', () => {
    let agreed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = world(seed);
      const target = others(s)[0]!;
      const ses = open(s, [target], 'deal');
      const party = s.parties[target]!;
      const items = (['economic', 'social', 'national', 'authority'] as const).map((a) => ({
        issue: policy(a),
        position: party.ideology[a],
      }));
      playerNegotiate(s, content, null, ses.id, { t: 'Package', items, to: target });
      if (ses.status === 'agreed') agreed += 1;
      const ev = evaluateParty(s, content, ses, target);
      if (ev.u >= ev.r) expect(ses.accepted).toContain(target);
    }
    expect(agreed).toBeGreaterThan(10);
  });

  it('crossing a hidden policy red line draws a hard refusal that reveals it', () => {
    let revealed = 0;
    for (let seed = 1; seed <= 40 && revealed < 3; seed++) {
      const s = world(seed);
      for (const p of others(s)) {
        const line = s.parties[p]!.redLines.find((l) => l.kind === 'policy' && l.hidden);
        if (!line) continue;
        const m = /^(\w+)([<>])(-?\d+)$/.exec(line.target)!;
        const axis = m[1]!;
        const limit = Number(m[3]);
        const across = m[2] === '<' ? limit - 20 : limit + 20;
        const ses = open(s, [p], 'deal');
        playerNegotiate(s, content, null, ses.id, {
          issue: policy(axis),
          position: Math.max(-100, Math.min(100, across)),
          to: p,
        });
        const reply = ses.log.find((x) => x.by === p);
        expect(reply?.t).toBe('Counter');
        if (reply?.t === 'Counter') {
          expect(reply.issue).toBe(policy(axis));
          expect(reply.position).toBe(limit);
        }
        expect(ses.revealed).toContain(`${p}/${line.id}`);
        expect(line.hidden).toBe(false);
        revealed += 1;
        break;
      }
    }
    expect(revealed).toBeGreaterThan(0);
  });

  it('in formation, a party that refuses someone at the table walks out at once', () => {
    let walked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = world(seed);
      const table = others(s);
      const own = playerParty(s);
      const refuser = table.find((p) =>
        s.parties[p]!.redLines.some(
          (l) => l.kind === 'partner' && (table.includes(l.target as PartyId) || l.target === own),
        ),
      );
      if (!refuser) continue;
      const ses = open(s, table, 'formation');
      playerNegotiate(s, content, null, ses.id, { issue: policy('economic'), position: 0 });
      const reply = ses.log.find((x) => x.by === refuser);
      expect(reply?.t).toBe('WalkAway');
      expect(ses.parties).not.toContain(refuser);
      walked += 1;
    }
    expect(walked).toBeGreaterThan(0);
  });

  it('logrolls: a party that cares about one axis trades away one it does not', () => {
    const s = world(4);
    const p = others(s)[0]!;
    const party = s.parties[p]!;
    party.redLines = [];
    party.salience = { economic: 1, social: 0.2, national: 0.5, authority: 0.5 };
    const ses = open(s, [p], 'deal');
    ses.leverage[p] = 0; // a weak party bargains rather than stalling
    const far = party.ideology.economic > 0 ? -100 : 100;
    playerNegotiate(s, content, null, ses.id, { issue: policy('economic'), position: far, to: p });
    const reply = ses.log.find((x) => x.by === p);
    expect(reply?.t).toBe('Package');
    if (reply?.t === 'Package') {
      expect(reply.items[0]?.issue).toBe(policy('economic'));
      expect(reply.items[1]?.issue).toBe(policy('social'));
    }
  });

  it('accepting a counter adopts it without spending attention', () => {
    const s = world(6);
    const p = others(s)[0]!;
    s.parties[p]!.redLines = [];
    const ses = open(s, [p], 'deal');
    const far = s.parties[p]!.ideology.economic > 0 ? -100 : 100;
    playerNegotiate(s, content, null, ses.id, { issue: policy('economic'), position: far, to: p });
    const reply = ses.log.find((x) => x.by === p);
    if (reply?.t !== 'Counter' && reply?.t !== 'Package') return; // accepted or stalled outright
    const attention = s.player.attention;
    expect(playerNegotiate(s, content, null, ses.id, { t: 'Accept', from: p })).toBeNull();
    expect(s.player.attention).toBe(attention);
    const item =
      reply.t === 'Counter' ? { issue: reply.issue, position: reply.position } : reply.items[0]!;
    expect(ses.positions[p]?.[item.issue]).toBe(item.position);
  });
});

describe('party AI: stalling and fog', () => {
  it('a strong party far from a deal stalls while rounds remain', () => {
    const s = world(4);
    const p = others(s)[0]!;
    const party = s.parties[p]!;
    party.redLines = [];
    party.salience = { economic: 1, social: 1, national: 1, authority: 1 };
    const ses = open(s, [p], 'deal');
    ses.leverage[p] = 1; // all the power in the chamber
    const far = (a: 'economic' | 'social' | 'national' | 'authority'): number =>
      party.ideology[a] > 0 ? -100 : 100;
    playerNegotiate(s, content, null, ses.id, {
      t: 'Package',
      items: (['economic', 'social', 'national', 'authority'] as const).map((a) => ({
        issue: policy(a),
        position: far(a),
      })),
      to: p,
    });
    expect(ses.log.find((m) => m.by === p)?.t).toBe('Stall');
  });

  it('the view shows a hidden red line as "?" until the table reveals it', () => {
    const engine = testEngine({ shocks: false });
    for (let seed = 1; seed <= 40; seed++) {
      const s = world(seed);
      const p = others(s).find((x) =>
        s.parties[x]!.redLines.some((l) => l.kind === 'policy' && l.hidden),
      );
      if (!p) continue;
      const line = s.parties[p]!.redLines.find((l) => l.kind === 'policy' && l.hidden)!;
      const before = engine.view(s, 'player').parties.find((x) => x.id === p)!;
      expect(before.redLines.some((r) => r.labelKey === 'redline.unknown')).toBe(true);
      expect(before.redLines.some((r) => r.labelKey === line.labelKey)).toBe(false);
      const m = /^(\w+)([<>])(-?\d+)$/.exec(line.target)!;
      const across = m[2] === '<' ? Number(m[3]) - 20 : Number(m[3]) + 20;
      const ses = open(s, [p], 'deal');
      playerNegotiate(s, content, null, ses.id, {
        issue: policy(m[1]!),
        position: Math.max(-100, Math.min(100, across)),
        to: p,
      });
      const after = engine.view(s, 'player').parties.find((x) => x.id === p)!;
      expect(after.redLines.some((r) => r.labelKey === line.labelKey)).toBe(true);
      const nv = engine.view(s, 'player').negotiations.find((n) => n.id === ses.id)!;
      expect(nv.lastWord[p]?.move).toBe('Counter');
      expect(JSON.stringify(nv)).not.toMatch(/reservation|utility/);
      return;
    }
    throw new Error('no seed with a hidden policy red line');
  });
});

describe('player moves', () => {
  it('each round costs attention; without it the move is refused', () => {
    const s = world(2);
    const ses = open(s, [others(s)[0]!], 'deal');
    s.player.attention = 1;
    expect(
      playerNegotiate(s, content, null, ses.id, { issue: policy('social'), position: 0 }),
    ).toBeNull();
    expect(s.player.attention).toBe(1 - C.negotiation.attentionPerRound);
    if (ses.status === 'open')
      expect(
        playerNegotiate(s, content, null, ses.id, { issue: policy('social'), position: 5 })?.code,
      ).toBe('InsufficientAttention');
  });

  it('a called bluff costs credibility with the target and everyone who hears', () => {
    let called = 0;
    let believed = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = world(seed);
      const table = others(s);
      const target = table[0]!;
      const ses = open(s, table, 'deal');
      const before = { ...s.coalitionSys.credibility };
      playerNegotiate(s, content, null, ses.id, {
        t: 'Bluff',
        claim: 'We have the votes elsewhere',
        to: target,
      });
      const move = ses.log.find((m) => m.t === 'Bluff');
      if (move?.outcome === 'failure') {
        called += 1;
        expect(s.coalitionSys.credibility[target]).toBe(
          Math.max(0, before[target]! - C.bluff.calledCredibility),
        );
        for (const p of table.slice(1))
          expect(s.coalitionSys.credibility[p]).toBe(
            Math.max(0, before[p]! - C.bluff.calledSpread),
          );
        expect(s.flags.byKey[`bluff_called:${s.player.actorId}`]).toBeDefined();
      } else {
        believed += 1;
        expect(s.coalitionSys.credibility[target]).toBe(before[target]);
      }
    }
    expect(called).toBeGreaterThan(0);
    expect(believed).toBeGreaterThan(0);
  });

  it('a favor sweetener goes on the ledger; money is paid in capital', () => {
    const s = world(3);
    const p = others(s)[0]!;
    const ses = open(s, [p], 'deal');
    const favors = s.player.favors.length;
    playerNegotiate(s, content, null, ses.id, { t: 'Sweetener', kind: 'favor', value: 3, to: p });
    expect(s.player.favors.length).toBe(favors + 1);
    expect(s.player.favors.at(-1)?.owedBy).toBe(s.player.actorId);
    if (ses.status === 'open') {
      const capital = s.player.capital;
      playerNegotiate(s, content, null, ses.id, { t: 'Sweetener', kind: 'money', value: 2, to: p });
      expect(s.player.capital).toBeCloseTo(capital - 2, 6);
    }
  });

  it('rejects bad positions and strangers at the table', () => {
    const s = world(2);
    const [a, b] = others(s) as [PartyId, PartyId];
    const ses = open(s, [a], 'deal');
    expect(
      playerNegotiate(s, content, null, ses.id, { issue: policy('economic'), position: 500 })?.code,
    ).toBe('InvalidPayload');
    expect(
      playerNegotiate(s, content, null, ses.id, { issue: policy('economic'), position: 0, to: b })
        ?.code,
    ).toBe('InvalidPayload');
    expect(openSession(s, content, null, { parties: [a], purpose: 'deal' }).ok).toBe(false);
    expect(openSession(s, content, null, { parties: [playerParty(s)!], purpose: 'deal' }).ok).toBe(
      false,
    );
  });
});

describe('engine commands', () => {
  it('OpenNegotiation and Negotiate run through dispatch with events and stay valid', () => {
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(9));
    const early = engine.dispatch(s, {
      t: 'Negotiate',
      session: brand('neg:0'),
      offer: { t: 'WalkAway' },
    });
    expect(early.errors[0]?.code).toBe('WrongPhase');
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Agenda
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Negotiation
    const party = others(s)[0]!;
    const opened = engine.dispatch(s, { t: 'OpenNegotiation', parties: [party], purpose: 'deal' });
    expect(opened.errors).toEqual([]);
    expect(opened.events.map((e) => e.kind)).toContain('NegotiationOpened');
    s = opened.state;
    const id = s.coalitionSys.sessions.at(-1)!.id;
    const moved = engine.dispatch(s, {
      t: 'Negotiate',
      session: id,
      offer: { issue: 'issue:policy:economic', position: 0 },
    });
    expect(moved.errors).toEqual([]);
    expect(moved.events.filter((e) => e.kind === 'NegotiationMove').length).toBeGreaterThanOrEqual(
      2,
    );
    // and the world keeps running
    s = moved.state;
    for (let i = 0; i < 6; i++) s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    expect(s.tick).toBeGreaterThan(1);
  });
});
