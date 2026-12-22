/**
 * Section 20 bots (M9 slice 7): Heuristic Competent, Habitual, and Oracle play legal games
 * without stalling; the habitual bot keeps to one style; the oracle reads the truth and does
 * nothing without it; and a varied player is read less than a habitual one.
 */
import { describe, expect, it } from 'vitest';
import { cloneJson, createEngine, type Command, type WorldState } from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, makeBot, playerOdds, testEngine } from '../src';
import { gateIt } from './tier';

const content = loadContent();

const engine = testEngine();

/** Play with a bot for `cycles`, counting rejected commands; returns the state and the acts. */
function play(name: string, seed: number, cycles: number, truth = true) {
  let s: WorldState = cloneJson(buildWorld({ seed }).state);
  s.difficulty.adaptation = 'Ruthless';
  const bot = makeBot(name, seed);
  const acts: string[] = [];
  let rejected = 0;
  for (let c = 0; c < cycles && s.phase !== 'GameOver'; c++) {
    const tick = s.tick;
    let n = 0;
    while (s.tick === tick && s.phase !== 'GameOver') {
      expect(++n).toBeLessThan(60);
      const cmd: Command = bot.choose(engine.view(s, 'player'), truth ? s : undefined);
      if (cmd.t === 'ApplyVerb') acts.push(String(cmd.verb));
      const r = engine.dispatch(s, cmd);
      if (r.errors.length > 0) {
        rejected += 1;
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      } else s = r.state;
    }
  }
  return { s, acts, rejected };
}

describe('section 20 bots', () => {
  it('the competent bot acts every cycle it can, varies, and is rarely refused', () => {
    const { acts, rejected } = play('competent', 3, 8);
    expect(acts.length).toBeGreaterThanOrEqual(5);
    expect(new Set(acts).size).toBeGreaterThan(1);
    expect(rejected).toBeLessThanOrEqual(2);
  });

  it('the habitual bot keeps to one style, and income pays for it in at least half its cycles', () => {
    // D-138: a force style ran dry after three deployments, a dirty one after two bribes.
    const { acts } = play('habitual:force', 3, 16);
    expect(acts.length).toBeGreaterThanOrEqual(8);
    for (const a of acts) expect(a).toBe('deploy');
  });

  it('income reaches all five kinds of capital and stops at the cap', () => {
    const c = cloneJson(content);
    c.tunables.player.incomePerCycle.foreign = 2;
    c.tunables.player.capitalCaps.foreign = 10;
    const engine = createEngine(c, { validate: false });
    let s = engine.init(defaultSetup(4));
    const kinds = Object.keys(s.player.capitals) as (keyof typeof s.player.capitals)[];
    expect(kinds).toHaveLength(5);
    for (const k of kinds) {
      s.player.capitalCaps[k] = 10;
      s.player.capitals[k] = 5;
    }
    const cycles = (n: number): void => {
      const end = s.tick + n;
      while (s.tick < end) s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    };
    const before = { ...s.player.capitals };
    cycles(1);
    for (const k of kinds) expect(s.player.capitals[k], k).toBeGreaterThan(before[k]);
    cycles(6);
    for (const k of kinds) expect(s.player.capitals[k], k).toBeLessThanOrEqual(10);
    expect(s.player.capitals.military).toBe(10);
    expect(s.player.capitals.donor).toBe(10);
  });

  gateIt(
    'no style falls below 25% average success at any adaptation setting (section 16)',
    () => {
      for (const adaptation of ['Naive', 'Observant', 'Ruthless', 'Paranoid'] as const)
        for (const style of ['force', 'dirty', 'speed', 'spending']) {
          const odds: number[] = [];
          for (const seed of [1, 2, 3]) {
            let s = engine.init(
              defaultSetup(seed, {
                difficulty: { ...defaultSetup(seed).difficulty, adaptation },
              }),
            );
            const bot = makeBot(`habitual:${style}`, seed);
            while (s.phase !== 'GameOver' && s.tick < 32) {
              let r = engine.dispatch(s, bot.choose(engine.view(s, 'player'), s, content));
              if (r.errors.length > 0) r = engine.dispatch(s, { t: 'AdvancePhase' });
              odds.push(...playerOdds(r.events));
              s = r.state;
            }
          }
          const mean = odds.reduce((a, b) => a + b, 0) / odds.length;
          expect(odds.length, `${style} on ${adaptation}: checks`).toBeGreaterThan(10);
          expect(mean, `${style} on ${adaptation}`).toBeGreaterThan(0.25);
        }
    },
    300_000,
  );

  it('the oracle reads the truth, and does nothing without it', () => {
    expect(play('oracle', 3, 4).acts.length).toBeGreaterThan(0);
    expect(play('oracle', 3, 4, false).acts).toEqual([]);
  });

  it('a habit is read; a varied player much less', () => {
    const habit = play('habitual:force', 5, 10).s;
    const varied = play('competent', 5, 10).s;
    const army = (s: WorldState) =>
      Object.entries(s.dossier.views)
        .filter(([k]) => k.startsWith('faction:faction:military'))
        .map(([, v]) => v.axes.force.value)[0] ?? 0;
    expect(army(habit)).toBeGreaterThan(30);
    expect(army(varied)).toBeLessThan(army(habit));
  });
});
