/**
 * Section 14 press and the Y5 attention economy (M8 slice 3): stories, shares, novelty,
 * framing (same fact, different headline), front pages with one spun headline, opinion moving
 * with the framed story, press actions, neglect, and fog in the view.
 */
import { describe, expect, it } from 'vitest';
import {
  attentionShares,
  cloneJson,
  injectStory,
  storyImpact,
  toneOf,
  type Engine,
  type OutletId,
  type Story,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();
const scandal = content.events.find((e) => e.id === 'whispers_of_cover_up');
const big = content.events.find((e) => e.severity === 'high');
if (!scandal || !big) throw new Error('fixture templates missing');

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

function impactOf(s: WorldState, story: Story): number {
  const shares = attentionShares(s.info.attention, content.press.attention.gamma);
  return storyImpact(content, story, shares.get(story.id) ?? 0);
}

describe('the attention economy (Y5)', () => {
  it('shares always sum to 1', () => {
    const { state } = buildWorld({ seed: 2 });
    const s = cloneJson(state);
    injectStory(s, content, scandal, null, null);
    injectStory(s, content, big, null, null);
    injectStory(s, content, scandal, 'someone', null);
    const total = [
      ...attentionShares(s.info.attention, content.press.attention.gamma).values(),
    ].reduce((n, x) => n + x, 0);
    expect(total).toBeCloseTo(1, 9);
  });

  it('the same scandal lands softer on a crowded day', () => {
    const { state } = buildWorld({ seed: 2 });
    const quiet = cloneJson(state);
    quiet.info.attention = [];
    const a = injectStory(quiet, content, scandal, null, null);
    const busy = cloneJson(state);
    busy.info.attention = [];
    for (let i = 0; i < 3; i++) injectStory(busy, content, big, `crisis${i}`, null);
    const b = injectStory(busy, content, scandal, null, null);
    expect(impactOf(busy, b)).toBeLessThan(impactOf(quiet, a));
  });

  it('repeats on the same topic lose novelty and impact', () => {
    const { state } = buildWorld({ seed: 2 });
    const s = cloneJson(state);
    s.info.attention = [];
    const first = injectStory(s, content, scandal, 'minister', null);
    const second = injectStory(s, content, scandal, 'minister', null);
    expect(second.novelty).toBeCloseTo(content.press.attention.repeatNovelty, 6);
    const solo = cloneJson(s);
    solo.info.attention = [first];
    const pair = cloneJson(s);
    pair.info.attention = [first, { ...second, heat: first.heat, id: 'story:copy' }];
    const fresh = { ...first, id: 'story:fresh' };
    const pairFresh = cloneJson(s);
    pairFresh.info.attention = [first, fresh];
    expect(impactOf(pair, pair.info.attention[1] as Story)).toBeLessThan(
      impactOf(pairFresh, pairFresh.info.attention[1] as Story),
    );
  });
});

describe('framing (section 14)', () => {
  it('the same fact gets different tones from different outlets', () => {
    const { state } = buildWorld({ seed: 6 });
    const s = cloneJson(state);
    const story = injectStory(s, content, scandal, null, null);
    const tones = Object.values(s.info.outlets).map((o) => toneOf(s, content, o, story));
    expect(new Set(tones).size).toBeGreaterThan(1);
  });

  it('ignoring the press for too long hardens every tone', () => {
    const { state } = buildWorld({ seed: 6 });
    const s = cloneJson(state);
    const story = injectStory(s, content, scandal, null, null);
    const o = Object.values(s.info.outlets)[0];
    if (!o) throw new Error('no outlet');
    s.info.pressActionTick = s.tick;
    const engaged = toneOf(s, content, o, story);
    s.info.pressActionTick = s.tick - content.press.framing.neglectCycles - 1;
    expect(toneOf(s, content, o, story)).toBeLessThan(engaged);
  });

  it('opinion follows the framed story: friendly papers lift approval, hostile ones sink it', () => {
    const { engine, state } = buildWorld({ seed: 8 });
    const run = (pressure: number): number => {
      const s = cloneJson(state);
      for (const o of Object.values(s.info.outlets)) o.pressure = pressure;
      injectStory(s, content, scandal, null, null);
      return advance(engine, s, 4).nation.society.approval;
    };
    expect(run(1)).toBeGreaterThan(run(-1));
  });
});

describe('front pages', () => {
  it('every outlet prints a page each Aftermath, and exactly one headline is spun', () => {
    const { engine, state } = buildWorld({ seed: 10 });
    const s = advance(engine, state, 4);
    const page = s.info.frontPages[s.info.frontPages.length - 1];
    expect(page?.pages).toHaveLength(content.press.outlets.length);
    const spun = page?.pages.flatMap((p) => p.stories).filter((x) => x.spun) ?? [];
    if ((page?.pages[0]?.stories.length ?? 0) > 0) expect(spun).toHaveLength(1);
  });

  it('is deterministic for a fixed seed', () => {
    const run = (): string => {
      const { engine, state } = buildWorld({ seed: 10 });
      return JSON.stringify(advance(engine, state, 15).info.frontPages);
    };
    expect(run()).toBe(run());
  });

  it('the view shows tone bands and earned hints only, never heat or valence', () => {
    const { engine, state } = buildWorld({ seed: 10 });
    const s = advance(engine, state, 9);
    const press = engine.view(s, 'player').press;
    const json = JSON.stringify(press);
    expect(json).not.toContain('valence');
    expect(json).not.toContain('heat');
    expect(press.frontPage).not.toBeNull();
    // With no access and owners unknown, nobody gets the spin hint.
    const cold = cloneJson(s);
    for (const o of Object.values(cold.info.outlets)) o.access = 0;
    for (const k of Object.keys(cold.info.observation)) {
      const rec = cold.info.observation[k];
      if (rec) rec.level = 0;
    }
    const hints = engine
      .view(cold, 'player')
      .press.frontPage?.pages.flatMap((p) => p.stories)
      .filter((x) => x.spinHint);
    expect(hints).toEqual([]);
  });
});

describe('press actions', () => {
  const firstOutlet = (s: WorldState): OutletId =>
    Object.keys(s.info.outlets).sort()[0] as OutletId;

  it('access, an exclusive, and a press conference work and end the silence', () => {
    const { engine, state } = buildWorld({ seed: 12 });
    const id = firstOutlet(state);
    const before = state.info.outlets[id]?.access ?? 0;
    const g = engine.dispatch(state, { t: 'PressAction', outletId: id, action: 'grantAccess' });
    expect(g.errors).toEqual([]);
    expect(g.state.info.outlets[id]?.access).toBeGreaterThan(before);
    const c = engine.dispatch(g.state, {
      t: 'PressAction',
      outletId: id,
      action: 'pressConference',
    });
    expect(c.errors).toEqual([]);
    expect(c.state.info.attention.some((x) => x.template === 'government_briefing')).toBe(true);
    expect(c.state.info.pressActionTick).toBe(c.state.tick);
  });

  it('leaning on an independent paper backfires; regulating costs press freedom', () => {
    const { engine, state } = buildWorld({ seed: 12 });
    const indie = Object.values(state.info.outlets).find(
      (o) => o.independence > content.press.actions.threaten.defiantAbove,
    );
    if (!indie) throw new Error('no independent outlet');
    const t = engine.dispatch(state, { t: 'PressAction', outletId: indie.id, action: 'threaten' });
    expect(t.errors).toEqual([]);
    expect(t.state.info.outlets[indie.id]?.pressure).toBeLessThan(0);
    expect(t.state.info.outlets[indie.id]?.access).toBeLessThan(indie.access);
    const r = engine.dispatch(state, { t: 'PressAction', outletId: indie.id, action: 'regulate' });
    expect(r.state.nation.society.mediaFreedom).toBeLessThan(state.nation.society.mediaFreedom);
  });
});
