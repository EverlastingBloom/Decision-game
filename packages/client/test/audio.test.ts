/**
 * What plays, and why (D-150). The rule that matters most: sound follows only what the player
 * can see, so two worlds that differ in secret sound the same.
 */
import type { FoggedView } from '@mandate/core';
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOLUMES, gainOf, isSilent } from '../src/audio/bus';
import { captionKeys } from '../src/audio/captions';
import { cuesFor, CUES } from '../src/audio/cues';
import { layerChanges, LAYERS, mixFor, SILENCE, type Layer } from '../src/audio/mix';
import { content, GameSession } from '../src/session';

const start = new GameSession({ seed: 7 }).snapshot().view;
const metric = (shown: number | null): FoggedView['nation']['telemetry'][string] => ({
  shown,
  band: 0,
  level: 4,
  lag: 0,
  series: [],
});
const showing = (
  metrics: Record<string, number | null>,
  more: Partial<FoggedView> = {},
): FoggedView => ({
  ...start,
  news: [],
  ...more,
  nation: {
    ...start.nation,
    telemetry: Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, metric(v)])),
  },
});
const news = (id: string, domain: string, severity: string, warning = false) => ({
  tick: start.tick,
  labelKey: `event.${id}`,
  domain,
  severity,
  warning,
});

describe('the music', () => {
  it('rises with what is shown, and never past full', () => {
    expect(mixFor(showing({ 'society.unrest': 20, 'society.stability': 60 }))).toEqual({
      ...SILENCE,
      base: 1,
    });
    const at = (unrest: number): number => mixFor(showing({ 'society.unrest': unrest })).tension;
    expect(at(55)).toBeCloseTo(0.5);
    expect(at(40)).toBeLessThan(at(60));
    expect(at(100)).toBe(1);
    const beat = (stability: number): number =>
      mixFor(showing({ 'society.stability': stability })).heartbeat;
    expect([beat(45), beat(27.5), beat(5)]).toEqual([0, 0.5, 1]);
  });

  it('takes an unknown figure for silence, not for calm or danger', () => {
    expect(mixFor(showing({ 'society.unrest': null, 'society.stability': null }))).toEqual({
      ...SILENCE,
      base: 1,
    });
  });

  it('hears a printed warning for two cycles, and an open decision until it is answered', () => {
    const warned = showing({}, { news: [news('coup_rumor', 'security', 'medium', true)] });
    expect(mixFor(warned).tension).toBeGreaterThan(0);
    expect(mixFor({ ...warned, tick: warned.tick + 2 }).tension).toBe(0);
    const decision = { id: 'd', promptKey: 'x', options: [], actionsRemaining: 1 };
    expect(mixFor(showing({}, { pendingDecisions: [decision] })).crisis).toBe(1);
  });

  it('is only the theme once the run is over', () => {
    const over = showing({ 'society.unrest': 100 }, { phase: 'GameOver' });
    expect(mixFor(over)).toEqual({ ...SILENCE, base: 1 });
  });

  it('captions a layer when it comes and when it has gone, without flicker', () => {
    const steps = [0, 0.25, 0.15, 0.22, 0.05].map((tension) => ({ ...SILENCE, tension }));
    let noticed: ReadonlySet<Layer> = new Set();
    const said = steps.map((mix) => {
      const c = layerChanges(noticed, mix);
      noticed = c.now;
      return captionKeys([], c);
    });
    expect(said).toEqual([[], ['caption.music.tension.on'], [], [], ['caption.music.tension.off']]);
  });
});

describe('the effects', () => {
  const ids = (before: FoggedView, after: FoggedView): string[] =>
    cuesFor(before, after).map((c) => c.id);

  it('are silent when nothing changed', () => expect(ids(start, start)).toEqual([]));

  it('follow what the screen shows', () => {
    const decision = { id: 'd', promptKey: 'x', options: [], actionsRemaining: 1 };
    expect(ids(start, { ...start, pendingDecisions: [decision] })).toEqual(['phone']);
    const vote = { kind: 'bill', passed: true, yes: 9, no: 1, abstain: 0, tick: 3 };
    const voted = { ...start, legislature: { ...start.legislature, lastVote: vote } };
    expect(ids(start, voted)).toEqual(['gavel']);
    const printed = (n: FoggedView['news'][number]): string[] =>
      ids({ ...start, news: [] }, { ...start, news: [n] });
    expect(printed(news('coup_under_way', 'security', 'high'))).toEqual(['gunfire']);
    expect(printed(news('hostage_crisis', 'security', 'high'))).toEqual(['siren']);
    expect(printed(news('general_strike', 'society', 'high'))).toEqual(['chant']);
    expect(printed(news('export_boom', 'economy', 'low'))).toEqual([]);
  });

  it('swell with the crowd everyone can see', () => {
    const crowd = (mobilization: number): FoggedView => ({
      ...showing({ 'society.unrest': 10 }),
      tick: start.tick + 1,
      crises: { spill: null, uprising: { state: 'x', mobilization, paralysis: 0, marks: [] } },
    });
    const level = (m: number, id: string): number | undefined =>
      cuesFor(start, crowd(m)).find((c) => c.id === id)?.level;
    expect(level(20, 'murmur')).toBeCloseTo(0.2);
    expect(level(20, 'chant')).toBeUndefined();
    expect(level(80, 'chant')).toBeCloseTo(0.8);
    expect(level(80, 'murmur')).toBeUndefined();
  });

  it('are at most three at once, the gravest first', () => {
    const after: FoggedView = {
      ...showing({ 'society.unrest': 90 }),
      tick: start.tick + 1,
      pendingDecisions: [{ id: 'd', promptKey: 'x', options: [], actionsRemaining: 1 }],
      news: [
        news('coup_under_way', 'security', 'high'),
        news('hostage_crisis', 'security', 'high'),
        news('general_strike', 'society', 'high'),
      ],
    };
    expect(ids({ ...start, news: [] }, after)).toEqual(['gunfire', 'siren', 'phone']);
  });

  it('listen for news that exists', () => {
    const known = new Set(content.events.map((e) => e.labelKey));
    const shots = ['coup_under_way', 'civil_war_breaks_out', 'limited_war_begins'];
    for (const id of [...shots, 'wider_war_breaks_out', 'regional_conflict'])
      expect(known.has(`event.${id}`), id).toBe(true);
  });

  it('and the music all have a caption', () => {
    const en = content.strings['en'] ?? {};
    const all = LAYERS.filter((l) => l !== 'base');
    const cues = CUES.map((id) => ({ id, level: 1 }));
    for (const key of captionKeys(cues, { came: all, went: all }))
      expect(en, key).toHaveProperty([key]);
  });
});

describe('nothing hidden is heard', () => {
  /** The same run, with a coup, a secret mood and hidden memories pushed to the limit. */
  function withSecrets(text: string): string {
    const save = JSON.parse(text) as { state: Record<string, never> };
    const s = save.state as unknown as {
      derived: Record<string, number>;
      nation: { military: { officerCorps: Record<string, number> } };
      flags: { byId: Record<string, { visible: boolean; strength: number }> };
      actors: Record<string, { goals: { weight: number }[]; traits: Record<string, number> }>;
    };
    for (const k of ['cri', 'up']) if (k in s.derived) s.derived[k] = 99;
    s.nation.military.officerCorps['discontent'] = 100;
    for (const f of Object.values(s.flags.byId)) if (!f.visible) f.strength = 1;
    for (const a of Object.values(s.actors)) {
      a.traits['loyalty'] = 0;
      for (const g of a.goals) g.weight = 1;
    }
    return JSON.stringify(save);
  }

  it('over a run: two worlds that differ only in secret sound the same', () => {
    const s = new GameSession({ seed: 11 });
    let differed = false;
    for (let i = 0; i < 40; i++) {
      const before = s.snapshot().view;
      const after = s.send({ t: 'AdvancePhase' }).view;
      const text = s.save();
      const secret = withSecrets(text);
      differed ||= secret !== text;
      const twin = GameSession.fromSave(secret).session.snapshot().view;
      expect(mixFor(twin)).toEqual(mixFor(after));
      expect(cuesFor(before, twin)).toEqual(cuesFor(before, after));
      if (after.phase === 'GameOver') break;
    }
    expect(differed).toBe(true);
  });
});

describe('the buses', () => {
  it('are silent at 0, alone or through the master', () => {
    expect(isSilent(DEFAULT_VOLUMES, 'music')).toBe(false);
    expect(isSilent({ ...DEFAULT_VOLUMES, music: 0 }, 'music')).toBe(true);
    expect(isSilent({ ...DEFAULT_VOLUMES, music: 0 }, 'sfx')).toBe(false);
    expect(isSilent({ ...DEFAULT_VOLUMES, master: 0 }, 'ui')).toBe(true);
    expect([gainOf(0), gainOf(50), gainOf(100)]).toEqual([0, 0.25, 1]);
  });
});
