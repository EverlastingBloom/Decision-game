/**
 * The nation guard (M11 slice 6e): can the Oracle, which sees the truth, still win with a given
 * nation or pack on Statesman? Ardesh, Sarvenia and Fragile Republic once could not be won by any
 * bot, and nothing noticed, because survival was only ever measured on Valdoria (D-134).
 */
import { createEngine } from '@mandate/core';
import { oracleBot } from './bots';
import { defaultSetup, loadContent } from './index';

export interface NationGuard {
  survived: number;
  played: number;
}

/**
 * Play Oracle runs of five terms from seed 1 until the verdict is certain: `need` survivals, or
 * too few runs left to reach them. The verdict is the same as playing all `runs`.
 */
export function oracleGuard(
  setup: { nation?: string; pack?: string },
  runs: number,
  need: number,
): NationGuard {
  const content = loadContent();
  const engine = createEngine(content, { validate: false });
  const end = 5 * content.tunables.engine.cyclesPerTerm;
  let survived = 0;
  let played = 0;
  for (let seed = 1; seed <= runs; seed++) {
    if (survived >= need || survived + (runs - played) < need) break;
    let s = engine.init(
      defaultSetup(seed, {
        ...(setup.nation ? { templateId: setup.nation } : {}),
        ...(setup.pack ? { packId: setup.pack } : {}),
      }),
    );
    const bot = oracleBot(seed);
    while (s.phase !== 'GameOver' && s.tick <= end) {
      let r = engine.dispatch(s, bot.choose(engine.view(s, 'player'), s, content));
      if (r.errors.length > 0) r = engine.dispatch(s, { t: 'AdvancePhase' });
      s = r.state;
    }
    played += 1;
    if (s.phase !== 'GameOver' || s.gameOver?.cause === 'termLimit') survived += 1;
  }
  return { survived, played };
}
