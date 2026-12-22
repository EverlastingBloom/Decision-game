/**
 * tsx packages/testkit/scripts/debt-sweep.ts [nation id ...] [--shocks] : where debt/GDP ends for
 * each nation after 100 cycles of neutral policy, over 100 seeds (M11 slice 6b). A nation must
 * stay between 0% and 110%: nobody's choices are in play here, so a debt crisis would be one that
 * no choice caused.
 */
import { createEngine, economyCycle } from '@mandate/core';
import { defaultSetup, loadContent } from '../src';

const content = loadContent();
const shocks = process.argv.includes('--shocks');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SEEDS = 100;
const CYCLES = 100;
for (const t of content.nations.filter((n) => only.length === 0 || only.includes(n.id))) {
  const ends: { seed: number; d: number; hi: number; why: string }[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const s = createEngine(content, { validate: false }).init({
      ...defaultSetup(seed),
      templateId: t.id,
    });
    const e = s.nation.econ;
    const why = `debt0 ${e.debtToGdp.toFixed(0)} deficit0 ${e.deficit.toFixed(1)} g ${e.gdpGrowth.toFixed(2)} pot ${e.potentialGrowth.toFixed(2)} yield ${e.bondYield.toFixed(2)} rate ${e.effectiveRate.toFixed(2)} pi ${e.inflation.toFixed(1)}`;
    let hi = 0;
    for (let c = 0; c < CYCLES; c++) {
      s.tick += 1;
      economyCycle(s, content, { shocks });
      hi = Math.max(hi, e.debtToGdp);
    }
    ends.push({
      seed,
      d: e.debtToGdp,
      hi,
      why: `${why} | end g ${e.gdpGrowth.toFixed(2)} yield ${e.bondYield.toFixed(2)} pi ${e.inflation.toFixed(2)} def ${e.deficit.toFixed(2)}`,
    });
  }
  ends.sort((a, b) => b.d - a.d);
  console.log(
    `${t.id}: ${ends.at(-1)?.d.toFixed(0)}% to ${ends[0]?.d.toFixed(0)}%, over 110%: ${ends.filter((x) => x.d >= 110).length} of ${SEEDS}`,
  );
  for (const x of ends.slice(0, 5))
    console.log(`  seed ${x.seed}: ends ${x.d.toFixed(0)}%, peak ${x.hi.toFixed(0)}%  ${x.why}`);
}
