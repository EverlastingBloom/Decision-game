/**
 * pnpm sim:adapt [--cycles 20] [--seeds 3] [--start 1] [--adaptation Ruthless]
 *                [--bots habitual:force,habitual:dirty,habitual:spending,competent]
 *
 * Section 16 debug tooling: scripted habit bots, how quickly each observer learns the habit
 * (first cycle its view holds the style's axis past the line, with confidence), when each
 * counter switches on, and which counters fire, how often, on which channel. A varied player
 * (the competent bot) is the contrast: few beliefs, few counters.
 *
 * It also shows whether the style can be played at all: the share of cycles with an act, which
 * verbs they were, and the average chance of success. Exit 1 when that average falls under 25%
 * for any bot (section 16: no style may be reduced below it over a run). `--adaptation all`
 * runs every setting.
 */
import type { AxisId, Command, WorldState } from '@mandate/core';
import { defaultSetup, makeBot, playerOdds } from '@mandate/testkit';
import { num, parseArgs, str } from '../args';
import { makeEngine, MAX_COMMANDS_PER_CYCLE } from '../run';

const args = parseArgs(process.argv.slice(2));
const cycles = num(args, 'cycles', 20);
const seeds = num(args, 'seeds', 3);
const start = num(args, 'start', 1);
type Adaptation = WorldState['difficulty']['adaptation'];
const asked = str(args, 'adaptation', 'Ruthless');
const settings: Adaptation[] =
  asked === 'all' ? ['Naive', 'Observant', 'Ruthless', 'Paranoid'] : [asked as Adaptation];
const bots = str(args, 'bots', 'habitual:force,habitual:dirty,habitual:spending,competent').split(
  ',',
);

/** The axis each style trains (and the line a belief must pass to count as learned). */
const AXIS: Record<string, AxisId> = { force: 'force', dirty: 'dirty', spending: 'spending' };
const LEARNED_AT = 45;
const LEARNED_CONFIDENCE = 0.5;
/** Section 16: no style's average chance of success may fall below this over a run. */
const SUCCESS_FLOOR = 0.25;

const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });

let broken = 0;
for (const adaptation of settings)
  for (const name of bots) {
    const axis: AxisId = AXIS[name.split(':')[1] ?? ''] ?? 'force';
    const learned = new Map<string, number[]>();
    const peaks = new Map<string, number[]>();
    const switchedOn = new Map<string, number[]>();
    const fired = new Map<string, { n: number; channels: Set<string> }>();
    const acts = new Map<string, number>();
    const odds: number[] = [];
    let played = 0;
    for (let k = 0; k < seeds; k++) {
      const seed = start + k;
      const base = defaultSetup(seed);
      let s = engine.init({ ...base, difficulty: { ...base.difficulty, adaptation } });
      const bot = makeBot(name, seed);
      const firstLearn = new Map<string, number>();
      const firstOn = new Map<string, number>();
      const peak = new Map<string, number>();
      for (let c = 1; c <= cycles && s.phase !== 'GameOver'; c++) {
        const tick = s.tick;
        let n = 0;
        while (s.tick === tick && s.phase !== 'GameOver' && n++ < MAX_COMMANDS_PER_CYCLE) {
          const cmd: Command = bot.choose(engine.view(s, 'player'), s, engine.content);
          const r = engine.dispatch(s, cmd);
          if (cmd.t === 'ApplyVerb' && r.errors.length === 0)
            acts.set(cmd.verb, (acts.get(cmd.verb) ?? 0) + 1);
          odds.push(...playerOdds(r.events));
          s = r.errors.length > 0 ? engine.dispatch(s, { t: 'AdvancePhase' }).state : r.state;
        }
        played += 1;
        for (const [key, v] of Object.entries(s.dossier.views)) {
          const cell = v.axes[axis];
          if (cell.confidence >= LEARNED_CONFIDENCE)
            peak.set(key, Math.max(peak.get(key) ?? -100, cell.value));
          if (
            !firstLearn.has(key) &&
            cell.value >= LEARNED_AT &&
            cell.confidence >= LEARNED_CONFIDENCE
          )
            firstLearn.set(key, c);
        }
        for (const id of Object.keys(s.dossier.counters.active))
          if (!firstOn.has(id)) firstOn.set(id, c);
      }
      for (const [k2, c] of firstLearn) learned.set(k2, [...(learned.get(k2) ?? []), c]);
      for (const [k2, p] of peak) peaks.set(k2, [...(peaks.get(k2) ?? []), p]);
      for (const [k2, c] of firstOn) switchedOn.set(k2, [...(switchedOn.get(k2) ?? []), c]);
      for (const f of s.dossier.counters.fired) {
        const cur = fired.get(f.counter) ?? { n: 0, channels: new Set<string>() };
        cur.n += 1;
        cur.channels.add(f.channel);
        fired.set(f.counter, cur);
      }
    }
    const mean = (xs: number[]): string => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1);
    console.log(
      `\n=== ${name} (${adaptation}, ${seeds} seeds x ${cycles} cycles, axis ${axis}) ===`,
    );
    const total = [...acts.values()].reduce((a, b) => a + b, 0);
    const pct = (x: number): string => `${Math.round(x * 100)}%`;
    const chance = odds.length > 0 ? odds.reduce((a, b) => a + b, 0) / odds.length : 1;
    if (chance < SUCCESS_FLOOR) broken += 1;
    console.log(
      `acted in ${pct(total / Math.max(1, played))} of ${played} cycles: ${
        [...acts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([v, n]) => `${v} ${pct(n / Math.max(1, played))}`)
          .join(', ') || 'nothing'
      }`,
    );
    console.log(
      `average chance of success ${pct(chance)} over ${odds.length} checks${
        chance < SUCCESS_FLOOR ? '  BELOW THE 25% FLOOR (section 16)' : ''
      }`,
    );
    console.log('learned the habit (observer: runs, mean first cycle)');
    for (const [k2, xs] of [...learned.entries()].sort((a, b) => b[1].length - a[1].length))
      console.log(`  ${k2.padEnd(30)} ${xs.length}/${seeds}  cycle ${mean(xs)}`);
    if (learned.size === 0) console.log('  nobody');
    console.log(
      `peak belief on ${axis} held with confidence >= ${LEARNED_CONFIDENCE} (observer: mean)`,
    );
    for (const [k2, xs] of [...peaks.entries()]
      .sort((a, b) => Number(mean(b[1])) - Number(mean(a[1])))
      .slice(0, 8))
      console.log(`  ${k2.padEnd(30)} ${mean(xs)}`);
    if (peaks.size === 0) console.log('  nobody is sure of anything');
    console.log('counters switched on (counter: runs, mean first cycle)');
    for (const [k2, xs] of [...switchedOn.entries()].sort((a, b) => b[1].length - a[1].length))
      console.log(`  ${k2.padEnd(36)} ${xs.length}/${seeds}  cycle ${mean(xs)}`);
    if (switchedOn.size === 0) console.log('  none');
    console.log('counters fired (last 60 kept per run)');
    for (const [k2, v] of [...fired.entries()].sort((a, b) => b[1].n - a[1].n))
      console.log(
        `  ${k2.padEnd(36)} ${String(v.n).padStart(3)}x  ${[...v.channels].sort().join(', ')}`,
      );
    if (fired.size === 0) console.log('  none');
  }
if (broken > 0) process.exitCode = 1;
