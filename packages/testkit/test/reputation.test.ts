/**
 * Section 16 fairness rule 1 (M9 slice 6): "What They Think of You" is gated by what you know
 * (counterintelligence reports always; watched observers only where the tier makes the screen
 * readable, and people only once observed), never shows exact values, carries the Out of
 * Character tags only when you can read your own habits; and the dev Dossier Inspector.
 */
import { describe, expect, it } from 'vitest';
import {
  buildReputation,
  cloneJson,
  dossierInspector,
  emptyDossierView,
  situationOf,
  type ActorId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();
type Tier = WorldState['difficulty']['tier'];

function world(tier: Tier): WorldState {
  return cloneJson(
    buildWorld({
      seed: 12,
      difficulty: { tier, adaptation: 'Ruthless', chaosMode: false, consequenceSpeed: 1 },
    }).state,
  );
}

function believes(s: WorldState, key: string, force = 70): void {
  const v = (s.dossier.views[key] ??= emptyDossierView());
  v.axes.force = { value: force, confidence: 0.8, lastSeenTick: s.tick };
}

describe('What They Think of You', () => {
  it('readable tiers show the public and the papers in a band, never the exact value', () => {
    const s = world('Observer');
    s.dossier.public.axes.force = { value: 64, confidence: 0.7, lastSeenTick: s.tick };
    const r = buildReputation(s, content);
    expect(r.readable).toBe(true);
    const pub = r.entries.find((e) => e.observer === 'public')!;
    const f = pub.axes.find((a) => a.axis === 'force')!;
    expect(f.low).toBeLessThan(64);
    expect(f.high).toBeGreaterThan(64);
    expect(f.high - f.low).toBe(2 * content.dossier.reputation.publicBand);
    expect(pub.source).toBe('watched');
  });

  it('people show only once you observe them, with a narrower band the better you do', () => {
    const s = world('Observer');
    const id = Object.keys(s.actors)
      .sort()
      .find((a) => a !== s.player.actorId) as ActorId;
    believes(s, `actor:${id}`);
    s.actors[id]!.observation = 1;
    expect(buildReputation(s, content).entries.some((e) => e.observer === `actor:${id}`)).toBe(
      false,
    );
    s.actors[id]!.observation = 2;
    const wide = buildReputation(s, content).entries.find((e) => e.observer === `actor:${id}`)!;
    s.actors[id]!.observation = 4;
    const tight = buildReputation(s, content).entries.find((e) => e.observer === `actor:${id}`)!;
    const w = (e: typeof wide) => e.axes[0]!.high - e.axes[0]!.low;
    expect(w(tight)).toBeLessThan(w(wide));
  });

  it('on hard tiers only counterintelligence shows anything, as reported then', () => {
    const s = world('Realpolitik');
    s.dossier.public.axes.force = { value: 64, confidence: 0.7, lastSeenTick: s.tick };
    expect(buildReputation(s, content)).toEqual({
      readable: false,
      entries: [],
      outOfCharacter: [],
    });
    s.dossier.intel.push({
      tick: s.tick,
      observer: 'market',
      accuracy: 0.8,
      axes: [{ axis: 'spending', low: 20, high: 40, confidence: 0.5 }],
      blur: 10,
    });
    const r = buildReputation(s, content);
    // The report earns the Habit Meter (and so the screen) on these tiers.
    expect(r.readable).toBe(true);
    const m = r.entries.find((e) => e.observer === 'market')!;
    expect(m.source).toBe('intel');
    expect(m.accuracy).toBe(0.8);
    expect(m.axes).toEqual([{ axis: 'spending', low: 20, high: 40, confidence: 0.5 }]);
  });

  it('Out of Character tags appear when you have an established habit and can read it', () => {
    const s = world('Observer');
    s.dossier.truthSequences.counts[situationOf(s, content)] = { 'force:state': 6 };
    const r = buildReputation(s, content);
    expect(r.outOfCharacter).toContain('audit:institution');
    expect(r.outOfCharacter).not.toContain('deploy:region');
    const hidden = world('Realpolitik');
    hidden.dossier.truthSequences.counts[situationOf(hidden, content)] = { 'force:state': 6 };
    expect(buildReputation(hidden, content).outOfCharacter).toEqual([]);
  });

  it('the view carries it', () => {
    const engine = testEngine();
    const s = world('Observer');
    expect(engine.view(s, 'player').reputation.readable).toBe(true);
  });
});

describe('the dev Dossier Inspector', () => {
  it('shows the truth against every view, active counters with their factors, and tension', () => {
    const s = world('Statesman');
    s.difficulty.adaptation = 'Ruthless';
    believes(s, 'faction:faction:military', 80);
    const d0 = dossierInspector(s, content);
    expect(d0.dial).toBe(1);
    expect(d0.views.map((v) => v.observer)).toContain('faction:faction:military');
    expect(d0.tension.length).toBe(Object.keys(s.tension).length);
    s.dossier.counters.active['price_in_the_army'] = {
      since: 1,
      observers: ['faction:faction:military'],
    };
    const d = dossierInspector(s, content);
    const c = d.counters.find((x) => x.id === 'price_in_the_army')!;
    expect(c.eventWeights[0]?.factor).toBeCloseTo(1.6, 6);
    expect(d.baits.every).toBe(content.dossier.caps['Ruthless']!.baitEvery);
  });
});
