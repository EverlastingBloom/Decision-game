/**
 * Section 20 bots (M9 slice 7): Heuristic Competent, Habitual, and Oracle play legal games
 * without stalling; the habitual bot keeps to one style; the oracle reads the truth and does
 * nothing without it; and a varied player is read less than a habitual one.
 */
import { describe, expect, it } from 'vitest';
import { cloneJson, type Command, type WorldState } from '@mandate/core';
import { buildWorld, makeBot, testEngine } from '../src';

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

  it('the habitual bot keeps to one style (force: deploy, then arrest)', () => {
    const { acts } = play('habitual:force', 3, 8);
    expect(acts.length).toBeGreaterThanOrEqual(5);
    for (const a of acts) expect(['deploy', 'arrest']).toContain(a);
  });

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
