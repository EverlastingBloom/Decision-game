/**
 * Section 14 secrets and leaks (M8 slice 4): who leaks and why, scandal versus rumor, burial and
 * the Y5 cover-up multiplier, pre-empting, discrediting, attribution of the player's own leaks,
 * and the ledger in the view.
 */
import { describe, expect, it } from 'vitest';
import {
  attentionShares,
  cloneJson,
  createEngine,
  getFlag,
  storyImpact,
  type ActorId,
  type Engine,
  type Secret,
  type SecretId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent } from '../src';
import { gateIt } from './tier';

const content = loadContent();

function advance(engine: Engine, s: WorldState, n: number): WorldState {
  let st = s;
  for (let i = 0; i < n; i++) {
    let r = engine.dispatch(st, { t: 'AdvancePhase' });
    if (r.errors[0]?.code === 'DecisionPending') {
      let cur = r.state;
      for (const d of cur.pendingDecisions)
        cur = engine.dispatch(cur, {
          t: 'ResolveDecision',
          decisionId: d.id,
          optionId: d.options[0]?.id ?? '',
        }).state;
      r = engine.dispatch(cur, { t: 'AdvancePhase' });
    }
    st = r.state;
  }
  return st;
}

function minister(s: WorldState): ActorId {
  const id = Object.keys(s.actors)
    .sort()
    .find((k) => {
      const a = s.actors[k as ActorId];
      return a && a.alive && a.office !== null && k !== s.player.actorId;
    });
  if (!id) throw new Error('no minister');
  return id as ActorId;
}

/** A secret about the player, held by a minister with the given temperament. */
function withSecret(
  s0: WorldState,
  evidence: number,
  temper: 'bitter' | 'loyal',
): { s: WorldState; id: SecretId; holder: ActorId } {
  const s = cloneJson(s0);
  const holder = minister(s);
  const a = s.actors[holder];
  if (!a) throw new Error('no holder');
  a.traits.corruption = temper === 'bitter' ? 100 : 0;
  a.traits.loyalty = temper === 'bitter' ? 0 : 100;
  const rel = a.relations[s.player.actorId];
  if (rel) rel.resentment = temper === 'bitter' ? 100 : 0;
  const id = 'secret:test' as SecretId;
  const sec: Secret = {
    id,
    fact: { topic: 'graft', subject: s.player.actorId, value: true },
    about: [s.player.actorId],
    holders: [holder, s.player.actorId].sort() as ActorId[],
    evidence,
    damage: { approval: 4, trust: 10, legal: 10, foreign: 0 },
    leakPressure: 0,
    expiresTick: null,
    revealedTick: null,
    heldSince: s.tick,
    buriedUntil: null,
    buried: false,
    storyId: null,
  };
  s.info.secrets.push(sec);
  return { s, id, holder };
}

const leakRate = (temper: 'bitter' | 'loyal', bury = false): number => {
  const engine = createEngine(content, { validate: false });
  let leaks = 0;
  const RUNS = 150;
  for (let seed = 1; seed <= RUNS; seed++) {
    const { s, id } = withSecret(engine.init(defaultSetup(seed)), 70, temper);
    let st = s;
    if (bury) st = engine.dispatch(st, { t: 'HandleSecret', secretId: id, action: 'bury' }).state;
    const after = advance(engine, st, 4);
    if (after.info.secrets.find((x) => x.id === id)?.revealedTick !== null) leaks++;
  }
  return leaks / RUNS;
};

describe('who leaks (section 14 leak chance)', () => {
  gateIt('a bitter, corrupt holder leaks; a loyal, clean one does not', () => {
    const bitter = leakRate('bitter');
    expect(bitter).toBeGreaterThan(0.1);
    expect(leakRate('loyal')).toBeLessThan(bitter / 4);
  });

  gateIt('a burial holds leaks down while it lasts', () => {
    expect(leakRate('bitter', true)).toBeLessThan(leakRate('bitter'));
  });
});

/** Run seeds until the holder leaks; returns the state after that Aftermath. */
function firstLeak(evidence: number, bury: boolean): WorldState {
  const engine = createEngine(content, { validate: false });
  for (let seed = 1; seed < 400; seed++) {
    const { s, id } = withSecret(engine.init(defaultSetup(seed)), evidence, 'bitter');
    let st = s;
    if (bury) st = engine.dispatch(st, { t: 'HandleSecret', secretId: id, action: 'bury' }).state;
    const after = advance(engine, st, 4);
    const sec = after.info.secrets.find((x) => x.id === id);
    const talk = after.info.rumors.some((r) => r.claim.topic === content.info.leaks.rumorTopic);
    if (sec?.revealedTick !== null || (evidence < content.info.leaks.scandalEvidence && talk))
      return after;
  }
  throw new Error('nobody leaked');
}

describe('what a leak becomes', () => {
  it('strong evidence makes a scandal: revealed, flagged, on the front pages', () => {
    const s = firstLeak(80, false);
    const sec = s.info.secrets.find((x) => x.id === 'secret:test');
    expect(sec?.revealedTick).not.toBeNull();
    expect(getFlag(s.flags, `scandal:${s.player.actorId}`)).not.toBeNull();
    expect(
      s.info.frontPages.at(-1)?.pages[0]?.stories.some((x) => x.template === 'scandal_breaks'),
    ).toBe(true);
  });

  it('weak evidence only starts talk', () => {
    const s = firstLeak(20, false);
    expect(s.info.secrets.find((x) => x.id === 'secret:test')?.revealedTick).toBeNull();
    expect(s.info.rumors.some((r) => r.claim.topic === content.info.leaks.rumorTopic)).toBe(true);
  });

  it('a buried secret that surfaces is a cover-up: harder impact, the press feels played (Y5)', () => {
    const s = firstLeak(80, true);
    const sec = s.info.secrets.find((x) => x.id === 'secret:test');
    expect(sec?.revealedTick).not.toBeNull();
    expect(getFlag(s.flags, `cover_up:${s.player.actorId}`)).not.toBeNull();
    // Impact with and without the cover-up multiplier, all else equal.
    const story = {
      id: 'story:x',
      template: 'scandal_breaks',
      domain: 'politics',
      severity: 'high' as const,
      subject: null,
      heat: 3,
      novelty: 1,
      valence: -0.8,
      bornTick: 1,
      eventId: null,
      buried: false,
      coverUp: false,
    };
    const share = attentionShares([story], content.press.attention.gamma).get('story:x') ?? 0;
    const plain = storyImpact(content, { ...story, novelty: 0.1 }, share);
    const covered = storyImpact(content, { ...story, novelty: 0.1, coverUp: true }, share);
    expect(covered).toBeCloseTo(plain * content.info.handling.bury.coverUp, 9);
  });
});

describe('handling secrets', () => {
  it('releasing it yourself costs less than a leak, and is no cover-up', () => {
    const engine = createEngine(content, { validate: false });
    const base = engine.init(defaultSetup(7));
    const { s, id } = withSecret(base, 80, 'loyal');
    const pre = engine.dispatch(s, { t: 'HandleSecret', secretId: id, action: 'preempt' });
    expect(pre.errors).toEqual([]);
    const dropControlled = s.nation.society.approval - pre.state.nation.society.approval;
    expect(pre.state.info.secrets.find((x) => x.id === id)?.revealedTick).not.toBeNull();
    expect(getFlag(pre.state.flags, `cover_up:${s.player.actorId}`)).toBeNull();
    // Fresh secret (full force), so a leak would cost the whole approval damage (4).
    expect(dropControlled).toBeCloseTo(4 * content.info.handling.preempt.damageFactor, 5);
  });

  it('discrediting a weak leak cools the story; a strong one backfires', () => {
    const engine = createEngine(content, { validate: false });
    const go = (evidence: number): { before: number; after: number } => {
      const { s, id } = withSecret(engine.init(defaultSetup(9)), evidence, 'loyal');
      const pre = engine.dispatch(s, { t: 'HandleSecret', secretId: id, action: 'preempt' }).state;
      const storyId = pre.info.secrets.find((x) => x.id === id)?.storyId;
      const before = pre.info.attention.find((x) => x.id === storyId)?.heat ?? 0;
      const d = engine.dispatch(pre, { t: 'HandleSecret', secretId: id, action: 'discredit' });
      expect(d.errors).toEqual([]);
      return { before, after: d.state.info.attention.find((x) => x.id === storyId)?.heat ?? 0 };
    };
    const weak = go(40);
    expect(weak.after).toBeLessThan(weak.before);
    const strong = go(90);
    expect(strong.after).toBeGreaterThan(strong.before);
  });

  it('the ledger lists only secrets you know, without the truth of who else knows', () => {
    const { engine, state } = buildWorld({ seed: 4 });
    const { s } = withSecret(state, 50, 'loyal');
    const ledger = engine.view(s, 'player').intel.secrets;
    const mine = ledger.find((x) => x.id === 'secret:test');
    expect(mine?.aboutYou).toBe(true);
    expect(mine?.evidence).toBe(1);
    for (const x of ledger)
      expect(
        s.info.secrets.find((y) => y.id === x.id)?.holders.includes(s.player.actorId) ||
          s.info.secrets.find((y) => y.id === x.id)?.about.includes(s.player.actorId),
      ).toBe(true);
  });
});

describe('attribution (poker face)', () => {
  it('a poor poker face gets your own leaks traced; a perfect one never does', () => {
    const engine = createEngine(content, { validate: false });
    const traced = (pokerFace: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const s = cloneJson(engine.init(defaultSetup(seed)));
        s.info.playerPokerFace = pokerFace;
        const target = minister(s);
        const q = engine.dispatch(s, {
          t: 'ApplyVerb',
          verb: 'leak' as never,
          actor: { kind: 'player' },
          target: { kind: 'actor', id: target },
          params: {},
        });
        const after = advance(engine, q.state, 3);
        if (getFlag(after.flags, `leaker_identified:${s.player.actorId}`)) n++;
      }
      return n;
    };
    expect(traced(100)).toBe(0);
    expect(traced(0)).toBeGreaterThan(0);
  });
});
