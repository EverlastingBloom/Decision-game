/**
 * Section 14 (M8 slice 1): observation decay, intel reports, beliefs in log-odds with the
 * circular-reporting discount, cross-checks, planted intel and overreaction, fog in the view,
 * and the v6 -> v7 migration.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  combineBelief,
  deserializeSave,
  getFlag,
  STATE_VERSION,
  validateState,
  type Engine,
  type IntelReport,
  type SourceId,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();
const PHASES_PER_CYCLE = 5;

function advance(engine: Engine, s: WorldState, n: number): WorldState {
  let st = s;
  for (let i = 0; i < n; i++) {
    const r = engine.dispatch(st, { t: 'AdvancePhase' });
    if (r.errors.length > 0 && r.errors[0]?.code === 'DecisionPending') {
      // Answer pending event decisions with their first option, then try again.
      let cur = r.state;
      for (const d of cur.pendingDecisions)
        cur = engine.dispatch(cur, {
          t: 'ResolveDecision',
          decisionId: d.id,
          optionId: d.options[0]?.id ?? '',
        }).state;
      st = engine.dispatch(cur, { t: 'AdvancePhase' }).state;
    } else st = r.state;
  }
  return st;
}

/** An office holder with no plot: a planted "is plotting" claim about them is false. */
function loyalOfficeHolder(s: WorldState): string {
  const id = Object.keys(s.actors)
    .sort()
    .find((k) => {
      const a = s.actors[k as keyof typeof s.actors];
      return (
        a !== undefined &&
        a.alive &&
        a.office !== null &&
        k !== s.player.actorId &&
        !s.actorSys.plots.some((p) => p.actor === k)
      );
    });
  if (!id) throw new Error('no loyal office holder');
  return id;
}

function plantReport(s: WorldState, subject: string): WorldState {
  const st = cloneJson(s);
  const sourceId = Object.keys(st.info.sources).sort()[0] as SourceId;
  const report: IntelReport = {
    id: 'report:planted_test',
    claim: { topic: 'plot', subject, value: true },
    sourceId,
    confidenceStated: 0.7,
    freshness: st.tick,
    isTrue: false,
    planted: true,
    verified: false,
    checkOf: null,
  };
  st.info.reports.push(report);
  return st;
}

describe('beliefs (section 14)', () => {
  it('test 1: two reports from one independence group move belief less than two independent ones', () => {
    const { prior, overlap } = content.info.reports;
    const shared = combineBelief(prior, overlap, [
      { asserts: true, reliability: 0.75, group: 'eastern_network' },
      { asserts: true, reliability: 0.75, group: 'eastern_network' },
    ]);
    const independent = combineBelief(prior, overlap, [
      { asserts: true, reliability: 0.75, group: 'eastern_network' },
      { asserts: true, reliability: 0.75, group: 'courier_newsroom' },
    ]);
    const one = combineBelief(prior, overlap, [
      { asserts: true, reliability: 0.75, group: 'eastern_network' },
    ]);
    expect(shared).toBeLessThan(independent);
    expect(shared).toBeGreaterThan(one);
    expect(one).toBeGreaterThan(prior);
  });

  it('a denial lowers belief below the prior', () => {
    const { prior, overlap } = content.info.reports;
    const b = combineBelief(prior, overlap, [{ asserts: false, reliability: 0.8, group: 'a' }]);
    expect(b).toBeLessThan(prior);
  });
});

describe('sources and reports', () => {
  it('seeds every content source, with hidden reliability inside its range', () => {
    const { state } = buildWorld({ seed: 11 });
    const ids = Object.keys(state.info.sources);
    expect(ids).toHaveLength(content.info.sources.length);
    for (const def of content.info.sources) {
      const src = state.info.sources[`source:${def.id}` as SourceId];
      expect(src).toBeDefined();
      expect(src?.reliability).toBeGreaterThanOrEqual(def.reliability[0]);
      expect(src?.reliability).toBeLessThanOrEqual(def.reliability[1]);
      expect(src?.estimate).toBe(content.info.verification.estimateStart);
    }
  });

  it('files between min and max reports a Briefing, deterministically', () => {
    const run = (): WorldState => {
      const { engine, state } = buildWorld({ seed: 23 });
      return advance(engine, state, PHASES_PER_CYCLE * 4);
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a.info.reports)).toBe(JSON.stringify(b.info.reports));
    const { min, max } = content.info.reports.perBriefing;
    const byTick = new Map<number, number>();
    for (const r of a.info.reports.filter((x) => x.checkOf === null))
      byTick.set(r.freshness, (byTick.get(r.freshness) ?? 0) + 1);
    for (const n of byTick.values()) {
      expect(n).toBeGreaterThanOrEqual(min);
      expect(n).toBeLessThanOrEqual(max);
    }
    expect(a.info.reports.length).toBeGreaterThan(0);
  });

  it('the view never shows truth, ownership, or true reliability', () => {
    const { engine, state } = buildWorld({ seed: 23 });
    const s = advance(engine, state, PHASES_PER_CYCLE * 3);
    const intel = JSON.stringify(engine.view(s, 'player').intel);
    expect(intel).not.toContain('isTrue');
    expect(intel).not.toContain('planted');
    expect(intel).not.toContain('compromisedBy');
    expect(intel).not.toMatch(/"reliability"/);
  });
});

describe('cross-checks and overreaction (section 14 test 2)', () => {
  it('acting on an unchecked planted report plants the overreaction flag', () => {
    const { engine, state } = buildWorld({ seed: 31 });
    const subject = loyalOfficeHolder(state);
    let s = plantReport(state, subject);
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: 'investigate' as VerbId,
      actor: { kind: 'player' },
      target: { kind: 'actor', id: subject as never },
      params: {},
    });
    expect(r.errors).toEqual([]);
    s = advance(engine, r.state, 3);
    expect(s.phase).toBe('Resolution');
    expect(getFlag(s.flags, `overreaction:${subject}`)).not.toBeNull();
  });

  it('checking the report first means no overreaction', () => {
    const { engine, state } = buildWorld({ seed: 31 });
    const subject = loyalOfficeHolder(state);
    let s = plantReport(state, subject);
    const v = engine.dispatch(s, { t: 'VerifyReport', reportId: 'report:planted_test' });
    expect(v.errors).toEqual([]);
    expect(v.state.player.attention).toBe(s.player.attention - content.info.verification.attention);
    const checked = v.state.info.reports.find((x) => x.id === 'report:planted_test');
    expect(checked?.verified).toBe(true);
    expect(v.state.info.reports.some((x) => x.checkOf === 'report:planted_test')).toBe(true);
    const r = engine.dispatch(v.state, {
      t: 'ApplyVerb',
      verb: 'investigate' as VerbId,
      actor: { kind: 'player' },
      target: { kind: 'actor', id: subject as never },
      params: {},
    });
    s = advance(engine, r.state, 3);
    expect(getFlag(s.flags, `overreaction:${subject}`)).toBeNull();
  });

  it('a cross-check moves the estimate of the original source and refuses a second check', () => {
    const { engine, state } = buildWorld({ seed: 31 });
    const s = plantReport(state, loyalOfficeHolder(state));
    const v = engine.dispatch(s, { t: 'VerifyReport', reportId: 'report:planted_test' });
    const src = Object.values(v.state.info.sources).find((x) => x.audited);
    expect(src).toBeDefined();
    expect(src?.estimate).not.toBe(content.info.verification.estimateStart);
    const again = engine.dispatch(v.state, { t: 'VerifyReport', reportId: 'report:planted_test' });
    expect(again.errors.map((e) => e.code)).toContain('InvalidPayload');
  });
});

describe('observation decay', () => {
  it('a level unrefreshed for dropAfter cycles drops one step, never below its floor', () => {
    const { engine, state } = buildWorld({ seed: 5 });
    const s0 = cloneJson(state);
    const key = Object.keys(s0.info.observation)
      .sort()
      .find((k) => k.startsWith('party:'));
    if (!key) throw new Error('no party record');
    const rec = s0.info.observation[key];
    if (!rec) throw new Error('no record');
    rec.level = 3;
    rec.floor = 2;
    rec.staleness = 0;
    const drop = content.info.observation.dropAfter;
    const after = advance(engine, s0, PHASES_PER_CYCLE * drop);
    expect(after.info.observation[key]?.level).toBe(2);
    const later = advance(engine, after, PHASES_PER_CYCLE * drop * 2);
    expect(later.info.observation[key]?.level).toBe(2);
  });
});

describe('saves', () => {
  it('migrates a stored v6 fixture to v7 and keeps it valid', () => {
    const text = readFileSync(new URL('../fixtures/save-v6.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(Object.keys(save.state.info.sources)).toHaveLength(content.info.sources.length);
    for (const rec of Object.values(save.state.info.observation))
      expect(rec.floor).toBeGreaterThanOrEqual(0);
    expect(validateState(save.state)).toEqual([]);
  });
});
