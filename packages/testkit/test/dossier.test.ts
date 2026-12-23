/**
 * Section 16 (M9 slice 1): per-observer views built only from what each observer witnessed,
 * proxies absorbing signals, decay (test 4), pattern memory and predictability, the adaptation
 * dial, the truth profile, and the v7 -> v8 migration.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  deserializeSave,
  dossierAfterVerb,
  dossierUpkeep,
  label,
  learn,
  playbook,
  predict,
  predictability,
  renderText,
  STATE_VERSION,
  type GameEvent,
  type QueuedVerb,
  type SequenceModel,
  type WorldState,
  validateState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

function world(adaptation: WorldState['difficulty']['adaptation'] = 'Ruthless'): WorldState {
  const { state } = buildWorld({ seed: 21 });
  const s = cloneJson(state);
  s.difficulty.adaptation = adaptation;
  return s;
}

function act(s: WorldState, verb: string, seq = 1): QueuedVerb {
  return {
    seq,
    verb,
    actor: s.player.actorId,
    target: { kind: 'public', id: 'public' },
    params: {},
    priority: 0,
    queuedTick: s.tick,
    source: 'player',
    side: 'player',
    planId: null,
    stepId: null,
    checkAdjust: [],
    capitalSpent: 0,
    causedBy: null,
  };
}

function report(
  seq: number,
  outcome: 'unseen' | 'rumor' | 'attributed',
  observer: string | null,
  attributedTo: string | null,
  tracedToPlayer = false,
): GameEvent {
  return {
    id: `ev:${seq}:${observer ?? 'press'}` as never,
    kind: 'WitnessReport',
    tick: 1,
    phase: 'Resolution',
    causedBy: null,
    actors: [],
    data: {
      seq,
      observerType: observer ? 'rival_intel' : 'press',
      observer,
      outcome,
      attributedTo,
      tracedToPlayer,
    },
  } as unknown as GameEvent;
}

const outletKeys = (s: WorldState): string[] => Object.keys(s.info.outlets).sort();
const forceOf = (s: WorldState, key: string): number => s.dossier.views[key]?.axes.force.value ?? 0;

describe('witnesses (section 16 test 2)', () => {
  it('an unseen act never changes the press view; a leaked one does, with low clarity', () => {
    const s = world();
    const item = act(s, 'deploy');
    dossierAfterVerb(s, content, item, [report(1, 'unseen', null, null)]);
    for (const k of outletKeys(s)) expect(forceOf(s, k)).toBe(0);
    // The truth still learned it.
    expect(s.dossier.truth.axes.force).toBeGreaterThan(0);

    const rumor = world();
    dossierAfterVerb(rumor, content, act(rumor, 'deploy'), [report(1, 'rumor', null, null)]);
    const seen = world();
    dossierAfterVerb(seen, content, act(seen, 'deploy'), [
      report(1, 'attributed', null, seen.player.actorId),
    ]);
    const k = outletKeys(s)[0] ?? '';
    expect(forceOf(rumor, k)).toBeGreaterThan(0);
    expect(forceOf(rumor, k)).toBeLessThan(forceOf(seen, k));
    expect(rumor.dossier.views[k]?.axes.force.confidence).toBeLessThan(
      seen.dossier.views[k]?.axes.force.confidence ?? 0,
    );
  });

  it('dirty work pinned on a proxy teaches nobody about you, unless it is traced', () => {
    const s = world();
    const rival = Object.keys(s.actors).find((k) => k !== s.player.actorId) ?? '';
    const proxy = Object.keys(s.actors).find((k) => k !== s.player.actorId && k !== rival) ?? '';
    dossierAfterVerb(s, content, act(s, 'bribe'), [report(1, 'attributed', rival, proxy)]);
    expect(s.dossier.views[`actor:${rival}`]?.axes.dirty.value ?? 0).toBe(0);
    dossierAfterVerb(s, content, act(s, 'bribe', 2), [report(2, 'attributed', rival, proxy, true)]);
    expect(s.dossier.views[`actor:${rival}`]?.axes.dirty.value ?? 0).toBeGreaterThan(0);
  });

  it('a witness teaches its party and faction too, more faintly', () => {
    const s = world();
    const rival = Object.keys(s.actors)
      .sort()
      .find((k) => k !== s.player.actorId && s.actors[k as keyof typeof s.actors]?.partyId);
    const party = s.actors[rival as keyof typeof s.actors]?.partyId;
    dossierAfterVerb(s, content, act(s, 'deploy'), [
      report(1, 'attributed', rival ?? '', s.player.actorId),
    ]);
    const own = forceOf(s, `actor:${rival}`);
    const inst = forceOf(s, `party:${party}`);
    expect(own).toBeGreaterThan(0);
    expect(inst).toBeGreaterThan(0);
    expect(inst).toBeLessThan(own);
  });

  it('the Naive dial learns nothing', () => {
    const s = world('Naive');
    dossierAfterVerb(s, content, act(s, 'deploy'), [
      report(1, 'attributed', null, s.player.actorId),
    ]);
    for (const k of outletKeys(s)) expect(forceOf(s, k)).toBe(0);
  });
});

describe('decay (section 16 test 4)', () => {
  it('after 12 cycles of reversed behavior every view falls by at least half from its peak', () => {
    const s = world();
    const keys = ['actor:a', 'faction:f', 'outlet:x', 'market'];
    for (let i = 0; i < 10; i++)
      for (const k of keys) learn(s, content, k, { force: 4 }, 1, null, null);
    const peak = Object.fromEntries(keys.map((k) => [k, forceOf(s, k)]));
    for (let c = 0; c < 12; c++) {
      for (const k of keys) learn(s, content, k, { force: -2 }, 1, null, null);
      dossierUpkeep(s, content);
    }
    for (const k of keys) {
      expect(peak[k]).toBeGreaterThan(45);
      expect(forceOf(s, k)).toBeLessThanOrEqual((peak[k] ?? 0) / 2);
    }
  });
});

describe('pattern memory', () => {
  it('a habit is predictable; a rotation is not', () => {
    const habit: SequenceModel = { counts: { unrest: { 'force:state': 12 } } };
    const rota: SequenceModel = {
      counts: {
        unrest: {
          'force:state': 2,
          'influence:group': 2,
          'accommodation:group': 2,
          'communication:state': 2,
          'probe:state': 2,
          'legal:person': 2,
        },
      },
    };
    expect(predictability(content, habit)).toBeGreaterThan(predictability(content, rota));
    expect(predict(content, habit, 'unrest', 'force:state')).toBeGreaterThan(0.2);
    expect(predict(content, habit, 'unrest', 'probe:state')).toBeLessThan(0.1);
    expect(playbook(content, habit)[0]).toMatchObject({
      situation: 'unrest',
      action: 'force:state',
    });
  });

  it('upkeep turns pattern memory into the predictability axis and a playbook', () => {
    const s = world();
    for (let i = 0; i < 8; i++)
      learn(s, content, 'faction:f', { force: 3 }, 1, 'unrest', 'force:state');
    dossierUpkeep(s, content);
    const v = s.dossier.views['faction:f'];
    expect(v?.axes.predictability.value).toBeGreaterThan(-100);
    expect(v?.predictedPlaybook[0]?.action).toBe('force:state');
  });
});

describe('saves', () => {
  it('migrates a stored v7 fixture to v8 and keeps it valid', () => {
    const text = readFileSync(new URL('../fixtures/save-v7.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.dossier.truthSequences).toEqual({ counts: {} });
    expect(validateState(save.state)).toEqual([]);
  });

  it('turns the English bill titles of a v18 save into labels (D-147)', () => {
    const text = readFileSync(new URL('../fixtures/save-v18.json', import.meta.url), 'utf8');
    const titles = (t: string): string[] => {
      const { state } = deserializeSave(t, { content }).save;
      expect(state.version).toBe(STATE_VERSION);
      expect(validateState(state)).toEqual([]);
      return [...state.laws.enacted, ...state.laws.pipeline].map((b) => b.title);
    };
    const now = titles(text);
    expect(new Set(now)).toEqual(
      new Set([
        '@bill.budget',
        '@clause.arms_export_controls.title',
        '@clause.police_powers.title',
        label('bill.repeal', { law: '@clause.arms_export_controls.title' }),
      ]),
    );
    // In words they read as before.
    const words = (t: string): string => renderText(t, (k) => content.strings['en']?.[k] ?? k);
    expect(now.map(words)).toContain('Repeal of Arms export controls');

    // A treaty bill, a template's name, and a title of the player's own.
    const other = text.split('"title":"Expand police powers"');
    expect(other.length).toBeGreaterThan(1);
    const as = (title: string): string[] => titles(other.join(`"title":"${title}"`));
    expect(as('Ratify the trade pact with Kestria')).toContain(
      label('treaty.trade_pact.ratify', { partner: 'Kestria' }),
    );
    expect(as('My own act')).toContain('My own act');
  });
});
