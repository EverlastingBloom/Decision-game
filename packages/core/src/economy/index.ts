/**
 * Economy v1 (section 11): a compact coupled macro model on monthly sub-steps.
 *
 * Update order per sub-step (fixed): 1 policy effects and shocks, 2 sector growth and GDP,
 * 3 labor (Okun), 4 inflation (Phillips), 5 central bank (last sub-step of the cycle, Taylor),
 * 6 fiscal flows, 7 debt and bond yield, 8 currency and trade, 9 derived indices and society
 * drift, 10 validation and clamping. Coefficients live in content `economy`.
 *
 * Determinism: sector noise uses the 'economy' stream, shock draws use 'economy.shocks'.
 * Sectors and regions are iterated in sorted id order.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { assertFinite, clamp, pow15 } from '../math';
import { rngStream, type RngStream } from '../rng';
import type { RegionId, SectorId, Tick } from '../state/ids';
import type { ActiveShock, EconAnchors, EconHistoryEntry, WorldState } from '../state/types';
import { computeDerived, readMetric, writeMetric } from '../telemetry';

/** Regulation level that counts as "unchanged" (policy.regulation is 0..100). */
export const REGULATION_NEUTRAL = 50;
/** Months per year: sub-step flows are annual rates divided by this. */
const MONTHS = 12;

export type EconEvent =
  | {
      kind: 'ShockStarted';
      data: { shockId: string; sign: number; untilTick: number; crisis: boolean };
    }
  | { kind: 'ShockEnded'; data: { shockId: string } }
  | { kind: 'CentralBankDecision'; data: { from: number; to: number; independence: number } }
  | {
      kind: 'DebtSpiralWarning';
      data: { debtToGdp: number; bondYield: number; nominalGrowth: number };
    }
  | { kind: 'RolloverShortfall'; data: { bondYield: number; debtToGdp: number } };

export interface EconomyOptions {
  /** Draw new shocks this cycle (tests disable for steady-state checks). */
  shocks: boolean;
}

function sectorIds(s: WorldState): SectorId[] {
  return (Object.keys(s.nation.econ.sectors) as SectorId[]).sort();
}

function volatilityFactor(s: WorldState, content: ContentBundle): number {
  /** Volatility 50 means "nominal" noise amplitude. */
  const NOMINAL_VOLATILITY = 50;
  return (
    (s.world.volatility / NOMINAL_VOLATILITY) *
    content.difficulty.tiers[s.difficulty.tier].volatilityScale
  );
}

/** Fiscal flows at current state (annual, same units as gdp). */
export function fiscalFlows(
  s: WorldState,
  content: ContentBundle,
): { revenue: number; spending: number; interest: number } {
  const econ = s.nation.econ;
  const F = content.economy.fiscal;
  const compliance =
    F.complianceBase + (F.complianceFromBureaucracy * s.institutions.bureaucracy.compliance) / 100;
  let revenue = 0;
  let subsidies = 0;
  for (const id of sectorIds(s)) {
    const sec = econ.sectors[id];
    if (!sec) continue;
    revenue += (clamp(sec.tax + econ.policy.taxAdjust, 0, 90) / 100) * sec.output * compliance;
    subsidies += (sec.subsidy / 100) * sec.output;
  }
  const spending =
    ((econ.policy.spendingPct + econ.policy.transfersPct) / 100) * econ.gdp + subsidies;
  const interest = (econ.effectiveRate / 100) * econ.debt;
  return { revenue, spending, interest };
}

/** Bond yield = policy rate + risk premium (section 11). */
export function bondYield(s: WorldState, content: ContentBundle): number {
  const econ = s.nation.econ;
  const B = content.economy.bonds;
  const premium = Math.max(
    B.minPremium,
    econ.anchors.riskPremiumBase + riskPremiumTerms(s, content),
  );
  return clamp(econ.centralBankRate + premium, 0, B.maxYield);
}

/** The state-dependent part of the risk premium (everything except the calibrated base). */
export function riskPremiumTerms(s: WorldState, content: ContentBundle): number {
  const econ = s.nation.econ;
  const B = content.economy.bonds;
  const ratio = econ.debtToGdp / 100;
  return (
    B.beta1 * pow15(Math.max(0, ratio - B.debtThreshold)) +
    B.beta2 * (econ.deficit / 100) +
    B.beta3 * (100 - s.derived.cred) +
    B.beta4 * (100 - s.nation.society.stability) +
    B.beta5 * Math.max(0, econ.inflation - s.institutions.centralBank.inflationTarget)
  );
}

function historyEntry(s: WorldState, content: ContentBundle): EconHistoryEntry {
  const values: Record<string, number> = {};
  for (const m of Object.keys(content.tunables.fog.metricNoise).sort())
    values[m] = readMetric(s, m);
  return { tick: s.tick, values };
}

/**
 * Calibrate the model so the generated world is a neutral-policy steady state: spending is
 * solved from the sampled deficit, the risk premium base from the sampled bond yield, and
 * society anchors from the sampled values. Mutates `s`. Used by the generator and migration v1->v2.
 */
export function calibrateEconomy(
  s: WorldState,
  content: ContentBundle,
  bankFragility: number,
): void {
  const econ = s.nation.econ;
  const F = content.economy.fiscal;
  econ.realGdp = econ.gdp;
  econ.potentialGdp = econ.gdp;
  econ.potentialGrowth = econ.gdpGrowth;
  econ.naturalUnemployment = econ.unemployment;
  econ.bankFragility = bankFragility;
  econ.effectiveRate = econ.bondYield;
  econ.rateLag = econ.centralBankRate;
  econ.realRateLag = econ.centralBankRate - econ.inflation;
  econ.lastDepreciation = 0;
  econ.energyShock = 0;
  econ.shocks = [];
  econ.spiral = { substeps: 0, lastWarningTick: null };
  econ.policy = {
    playerRate: econ.centralBankRate,
    spendingPct: 0,
    transfersPct: F.startingTransfersPct,
    taxAdjust: 0,
    regulation: REGULATION_NEUTRAL,
    devaluePending: 0,
  };
  // Solve spending so the flows reproduce the sampled deficit.
  const flows = fiscalFlows(s, content);
  const subsidies = flows.spending - (F.startingTransfersPct / 100) * econ.gdp;
  const targetSpending = flows.revenue - flows.interest + (econ.deficit / 100) * econ.gdp;
  econ.policy.spendingPct = Math.max(
    content.economy.policyRanges.spendingPct[0],
    ((targetSpending - subsidies) / econ.gdp) * 100 - F.startingTransfersPct,
  );
  const solved = fiscalFlows(s, content);
  econ.revenue = solved.revenue;
  econ.spending = solved.spending;
  econ.deficit = ((solved.spending + solved.interest - solved.revenue) / econ.gdp) * 100;

  computeDerived(s, content, false);
  const sectorTax0: Record<SectorId, number> = {};
  for (const id of sectorIds(s)) sectorTax0[id] = econ.sectors[id]?.tax ?? 0;
  const regionUnrestOffset: Record<RegionId, number> = {};
  for (const r of Object.keys(s.nation.society.regions).sort() as RegionId[]) {
    regionUnrestOffset[r] = (s.nation.society.regions[r]?.unrest ?? 0) - s.nation.society.unrest;
  }
  const soc = s.nation.society;
  const anchors: EconAnchors = {
    spendingPct0: econ.policy.spendingPct,
    transfersPct0: econ.policy.transfersPct,
    sectorTax0,
    riskPremiumBase: 0,
    currencyBase: econ.currency,
    currencyAnchor: econ.currency,
    rateDiff0: econ.centralBankRate - s.world.worldRate,
    tradeBalance0: econ.tradeBalance,
    cred0: s.derived.cred,
    approval0: soc.approval,
    unrest0: soc.unrest,
    stability0: soc.stability,
    gini0: soc.gini,
    ehi0: s.derived.ehi,
    up0: s.derived.up,
    bankFragility0: bankFragility,
    regionUnrestOffset,
  };
  econ.anchors = anchors;
  const terms = riskPremiumTerms(s, content);
  anchors.riskPremiumBase =
    Math.max(econ.bondYield - econ.centralBankRate, content.economy.bonds.minPremium) - terms;
  econ.bondYield = bondYield(s, content);
  econ.effectiveRate = econ.bondYield;
  econ.history = [historyEntry(s, content)];
}

// ---------------------------------------------------------------------------------------------
// Shocks
// ---------------------------------------------------------------------------------------------

function shockTotals(
  s: WorldState,
  content: ContentBundle,
): { all: number; energy: number; global: number; bySector: Record<string, number> } {
  const out = { all: 0, energy: 0, global: 0, bySector: {} as Record<string, number> };
  for (const a of s.nation.econ.shocks) {
    const def = content.shocks.find((d) => d.id === a.shockId);
    if (!def) continue;
    out.all += def.allSectors * a.sign;
    out.energy += def.energyShock * a.sign;
    out.global += def.globalDemand * a.sign;
    for (const sec of Object.keys(def.sectorGrowth).sort())
      out.bySector[sec] = (out.bySector[sec] ?? 0) + (def.sectorGrowth[sec] ?? 0) * a.sign;
  }
  return out;
}

function updateShocks(
  s: WorldState,
  content: ContentBundle,
  opts: EconomyOptions,
  events: EconEvent[],
): void {
  const econ = s.nation.econ;
  const kept: ActiveShock[] = [];
  for (const a of econ.shocks) {
    if (a.untilTick < s.tick) events.push({ kind: 'ShockEnded', data: { shockId: a.shockId } });
    else kept.push(a);
  }
  econ.shocks = kept;
  if (!opts.shocks) return;
  const st = rngStream(s.rng, 'economy.shocks');
  const vol = volatilityFactor(s, content);
  for (const def of [...content.shocks].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const roll = st.next(); // always draw: adding conditions never shifts later draws
    if (econ.shocks.length >= content.economy.fiscal.maxActiveShocks) continue;
    if (econ.shocks.some((a) => a.shockId === def.id)) continue;
    if (def.requires && readMetric(s, def.requires.metric) < def.requires.gte) continue;
    if (roll >= clamp(def.chancePerCycle * vol, 0, 1)) continue;
    const sign: 1 | -1 = def.signRandom && st.next() < 0.5 ? -1 : 1;
    const duration =
      Math.floor(def.duration[0]) +
      st.int(Math.floor(def.duration[1]) - Math.floor(def.duration[0]) + 1);
    const shock: ActiveShock = {
      id: `shock:${def.id}:${s.tick}`,
      shockId: def.id,
      sign,
      startTick: s.tick,
      untilTick: s.tick + duration - 1,
      crisis: def.crisis,
    };
    econ.shocks.push(shock);
    for (const path of Object.keys(def.onStart).sort()) {
      const range = content.economy.ranges[path];
      const v = readMetric(s, path) + (def.onStart[path] ?? 0);
      writeMetric(s, path, range ? clamp(v, range[0], range[1]) : v);
    }
    events.push({
      kind: 'ShockStarted',
      data: { shockId: def.id, sign, untilTick: shock.untilTick, crisis: def.crisis },
    });
  }
  econ.energyShock = shockTotals(s, content).energy;
}

/**
 * M10 slice 4: the world AI starts one of the economy's shocks (a global recession, a commodity
 * swing). Null when it is already running or the shock slots are full. It takes effect from the
 * next Briefing, like any shock.
 */
export function startWorldShock(
  s: WorldState,
  content: ContentBundle,
  shockId: string,
  sign: 1 | -1,
  r: RngStream,
): ActiveShock | null {
  const econ = s.nation.econ;
  const def = content.shocks.find((d) => d.id === shockId);
  if (!def) return null;
  if (econ.shocks.length >= content.economy.fiscal.maxActiveShocks) return null;
  if (econ.shocks.some((a) => a.shockId === def.id)) return null;
  const duration =
    Math.floor(def.duration[0]) +
    r.int(Math.floor(def.duration[1]) - Math.floor(def.duration[0]) + 1);
  const shock: ActiveShock = {
    id: `shock:${def.id}:${s.tick}:world`,
    shockId: def.id,
    sign,
    startTick: s.tick + 1,
    untilTick: s.tick + duration,
    crisis: def.crisis,
  };
  econ.shocks.push(shock);
  for (const path of Object.keys(def.onStart).sort()) {
    const range = content.economy.ranges[path];
    const v = readMetric(s, path) + (def.onStart[path] ?? 0);
    writeMetric(s, path, range ? clamp(v, range[0], range[1]) : v);
  }
  return shock;
}

// ---------------------------------------------------------------------------------------------
// One monthly sub-step
// ---------------------------------------------------------------------------------------------

/** Run one sub-step. `last` marks the final sub-step of the cycle (central-bank meeting). */
export function economySubstep(
  s: WorldState,
  content: ContentBundle,
  last: boolean,
  events: EconEvent[],
): void {
  const E = content.economy;
  const G = E.growth;
  const econ = s.nation.econ;
  const A = econ.anchors;
  const P = econ.policy;
  const soc = s.nation.society;
  const cb = s.institutions.centralBank;
  const rStar = cb.neutralRate;
  const piT = cb.inflationTarget;
  const vol = volatilityFactor(s, content);
  const noise = rngStream(s.rng, 'economy');
  const shocks = shockTotals(s, content);
  // M10 slice 4: the world's business cycle, less what sanctions, tariffs, and neighbours'
  // crises take from demand for your exports.
  const globalDemand = s.world.globalDemand + shocks.global - (s.world.demandDrag ?? 0);

  // 1. transmission lags (policy reaches the economy gradually)
  const alpha = E.transmission.rateLagAlpha;
  econ.rateLag += alpha * (econ.centralBankRate - econ.rateLag);
  econ.realRateLag += alpha * (econ.centralBankRate - econ.inflation - econ.realRateLag);

  // 2. sector growth and GDP
  const gapPct = (econ.realGdp / econ.potentialGdp - 1) * 100;
  const fiscalImpulse = P.spendingPct + P.transfersPct - (A.spendingPct0 + A.transfersPct0);
  const gdpBefore = econ.gdp;
  let gReal = 0;
  for (const id of sectorIds(s)) {
    const sec = econ.sectors[id];
    const traits = E.sectors[id as keyof typeof E.sectors];
    if (!sec || !traits) continue;
    const taxDev = sec.tax + P.taxAdjust - (A.sectorTax0[id] ?? sec.tax);
    const g =
      econ.potentialGrowth +
      G.fiscal * fiscalImpulse -
      G.rate * (econ.realRateLag - rStar) -
      G.tax * taxDev +
      G.subsidy * sec.subsidy +
      G.globalDemand * ((globalDemand - 100) / 10) * traits.exportShare +
      G.fx * ((A.currencyBase - econ.currency) / 10) * traits.exportShare -
      G.energy * Math.max(0, shocks.energy) * traits.energyIntensity -
      G.unrest * (Math.max(0, soc.unrest - G.unrestCalm) / 10) -
      G.gapReversion * gapPct +
      (shocks.bySector[id] ?? 0) +
      shocks.all +
      (noise.next() * 2 - 1) * G.noise * vol;
    sec.growth = g;
    gReal += (gdpBefore > 0 ? sec.output / gdpBefore : 0) * g;
    sec.output = Math.max(0, sec.output * (1 + (g + econ.inflation) / 100 / MONTHS));
  }
  let gdp = 0;
  for (const id of sectorIds(s)) gdp += econ.sectors[id]?.output ?? 0;
  econ.gdp = gdp;
  for (const id of sectorIds(s)) {
    const sec = econ.sectors[id];
    if (sec) sec.employment = gdp > 0 ? (sec.output / gdp) * 100 : 0;
  }
  econ.realGdp *= 1 + gReal / 100 / MONTHS;
  econ.potentialGdp *= 1 + econ.potentialGrowth / 100 / MONTHS;
  econ.gdpGrowth += G.ema * (gReal - econ.gdpGrowth);

  // 3. labor market (Okun + reversion to the natural rate)
  const Lb = E.labor;
  econ.unemployment = clamp(
    econ.unemployment +
      (-Lb.okun * (gReal - econ.potentialGrowth) +
        Lb.naturalReversion * (econ.naturalUnemployment - econ.unemployment)) /
        MONTHS,
    Lb.min,
    Lb.max,
  );

  // 4. inflation (Phillips-style, with lagged policy rate and FX pass-through)
  const I = E.inflation;
  econ.inflation +=
    (I.gap * gapPct +
      I.energy * shocks.energy -
      I.rate * (econ.rateLag - (rStar + piT)) +
      I.anchor * (piT - econ.inflation)) /
      I.perSubstepDivisor +
    I.fx * econ.lastDepreciation +
    (noise.next() * 2 - 1) * I.noise * vol;

  // 5. central bank (once per cycle): Taylor rule blended with the government's wish
  if (last) {
    const C = E.centralBank;
    const taylor =
      rStar + econ.inflation + C.taylorInflation * (econ.inflation - piT) + C.taylorGap * gapPct;
    const target = cb.independence * taylor + (1 - cb.independence) * P.playerRate;
    const from = econ.centralBankRate;
    econ.centralBankRate = clamp(from + C.smoothing * (target - from), C.minRate, C.maxRate);
    if (Math.abs(econ.centralBankRate - from) >= C.announceThreshold) {
      events.push({
        kind: 'CentralBankDecision',
        data: { from, to: econ.centralBankRate, independence: cb.independence },
      });
    }
  }

  // 6. fiscal flows
  const flows = fiscalFlows(s, content);
  const deficitAbs = flows.spending + flows.interest - flows.revenue;
  econ.revenue = flows.revenue;
  econ.spending = flows.spending;

  // 7. debt and bond yield (debt identity holds after every sub-step)
  // D-131: debt never goes below zero. A surplus beyond the last bond retired is not modelled
  // (there is no sovereign fund), so it is spent; the deficit still reports the flow.
  econ.debt = Math.max(0, econ.debt + deficitAbs / MONTHS);
  econ.deficit = (deficitAbs / econ.gdp) * 100;
  econ.debtToGdp = (econ.debt / econ.gdp) * 100;
  const B = E.bonds;
  econ.bondYield = bondYield(s, content);
  econ.effectiveRate += B.rolloverSharePerSubstep * (econ.bondYield - econ.effectiveRate);
  const nominalGrowth = gReal + econ.inflation;
  econ.spiral.substeps =
    econ.debtToGdp > B.spiralMinDebtToGdp && econ.bondYield > nominalGrowth
      ? econ.spiral.substeps + 1
      : 0;
  if (econ.spiral.substeps >= B.spiralSubsteps) {
    const lastW = econ.spiral.lastWarningTick;
    if (lastW === null || s.tick - lastW >= B.spiralWarningCooldown) {
      econ.spiral.lastWarningTick = s.tick;
      events.push({
        kind: 'DebtSpiralWarning',
        data: { debtToGdp: econ.debtToGdp, bondYield: econ.bondYield, nominalGrowth },
      });
    }
  }

  // 8. currency and trade
  const Cu = E.currency;
  const fxTarget =
    A.currencyAnchor +
    Cu.rate * (econ.centralBankRate - s.world.worldRate - A.rateDiff0) +
    Cu.trade * (econ.tradeBalance - A.tradeBalance0) +
    Cu.cred * (s.derived.cred - A.cred0) -
    Cu.flight * Math.max(0, Cu.stabilityCalm - soc.stability);
  const prevFx = econ.currency;
  econ.currency += Cu.speed * (fxTarget - econ.currency);
  econ.lastDepreciation = prevFx > 0 ? ((prevFx - econ.currency) / prevFx) * 100 : 0;
  const T = E.trade;
  econ.tradeBalance =
    A.tradeBalance0 +
    T.fx * ((A.currencyBase - econ.currency) / 10) +
    T.globalDemand * ((globalDemand - 100) / 10) -
    T.gap * gapPct;

  // bank fragility: credit booms build it, regulation removes it
  const Bk = E.bank;
  const realRate = econ.centralBankRate - econ.inflation;
  econ.bankFragility = clamp(
    econ.bankFragility +
      (Bk.boomRate * Math.max(0, rStar - realRate) +
        Bk.boomGrowth * Math.max(0, gReal - econ.potentialGrowth) -
        Bk.regulation * ((P.regulation - REGULATION_NEUTRAL) / 10) -
        Bk.decay * (econ.bankFragility - A.bankFragility0)) /
        MONTHS,
    0,
    100,
  );

  // 9. derived indices and society drift
  const d = computeDerived(s, content, false);
  const S = E.society;
  soc.approval +=
    S.approvalSpeed * (A.approval0 + S.approvalPerEhi * (d.ehi - A.ehi0) - soc.approval);
  soc.unrest += S.unrestSpeed * (A.unrest0 + S.unrestPerUp * (d.up - A.up0) - soc.unrest);
  soc.stability +=
    S.stabilitySpeed *
    (A.stability0 -
      S.stabilityPerUnrest * (soc.unrest - A.unrest0) +
      S.stabilityPerApproval * (soc.approval - A.approval0) -
      soc.stability);
  soc.gini +=
    S.giniSpeed * (A.gini0 - S.giniPerTransfer * (P.transfersPct - A.transfersPct0) - soc.gini);
  for (const r of Object.keys(soc.regions).sort() as RegionId[]) {
    const reg = soc.regions[r];
    if (reg)
      reg.unrest = clamp(
        reg.unrest + S.regionSpeed * (soc.unrest + (A.regionUnrestOffset[r] ?? 0) - reg.unrest),
        0,
        100,
      );
  }

  // 10. clamp to documented ranges and assert finiteness
  clampRanges(s, content);
}

/** Clamp every ranged metric except debt/GDP (it is derived from the debt identity). */
function clampRanges(s: WorldState, content: ContentBundle): void {
  for (const path of Object.keys(content.economy.ranges).sort()) {
    const range = content.economy.ranges[path];
    if (!range) continue;
    const v = assertFinite(readMetric(s, path), path);
    if (path !== 'econ.debtToGdp') writeMetric(s, path, clamp(v, range[0], range[1]));
  }
  const econ = s.nation.econ;
  assertFinite(econ.gdp, 'econ.gdp');
  assertFinite(econ.debt, 'econ.debt');
  assertFinite(econ.realGdp, 'econ.realGdp');
}

// ---------------------------------------------------------------------------------------------
// Whole cycle
// ---------------------------------------------------------------------------------------------

/**
 * Advance the economy one Term Cycle (run at Briefing). Mutates `s`; returns events for the
 * engine to emit. Enforces per-cycle change caps unless a crisis shock is active, then advances
 * CRED, checks debt rollover, and appends a history entry.
 */
export function economyCycle(
  s: WorldState,
  content: ContentBundle,
  opts: EconomyOptions = { shocks: true },
): EconEvent[] {
  const events: EconEvent[] = [];
  const econ = s.nation.econ;
  const E = content.economy;
  const start: Record<string, number> = {};
  for (const path of Object.keys(E.cycleCaps).sort()) start[path] = readMetric(s, path);

  // One-shot devaluation: shifts the anchor and passes through to inflation next sub-step.
  if (econ.policy.devaluePending > 0) {
    const f = 1 - econ.policy.devaluePending / 100;
    econ.currency *= f;
    econ.anchors.currencyAnchor *= f;
    econ.lastDepreciation += econ.policy.devaluePending;
    econ.policy.devaluePending = 0;
  }
  updateShocks(s, content, opts, events);

  const n = content.tunables.engine.economySubsteps;
  for (let k = 0; k < n; k++) economySubstep(s, content, k === n - 1, events);

  const crisis = econ.shocks.some((a) => a.crisis);
  if (!crisis) {
    for (const path of Object.keys(E.cycleCaps).sort()) {
      const cap = E.cycleCaps[path] ?? Infinity;
      const s0 = start[path] ?? 0;
      writeMetric(s, path, clamp(readMetric(s, path), s0 - cap, s0 + cap));
    }
  }
  computeDerived(s, content, true);

  // Rollover auction: fails only after a spiral warning in an earlier cycle (telegraph rule).
  const B = E.bonds;
  if (econ.bondYield >= B.rolloverFailureYield) {
    const lastW = econ.spiral.lastWarningTick;
    if (lastW !== null && lastW < s.tick) {
      events.push({
        kind: 'RolloverShortfall',
        data: { bondYield: econ.bondYield, debtToGdp: econ.debtToGdp },
      });
    } else if (lastW === null) {
      econ.spiral.lastWarningTick = s.tick;
      events.push({
        kind: 'DebtSpiralWarning',
        data: {
          debtToGdp: econ.debtToGdp,
          bondYield: econ.bondYield,
          nominalGrowth: econ.gdpGrowth + econ.inflation,
        },
      });
    }
  }

  econ.history.push(historyEntry(s, content));
  const max = E.stats.historyLength;
  if (econ.history.length > max) econ.history = econ.history.slice(econ.history.length - max);
  return events;
}

/** Reporting lag in cycles for a statistics agency quality (section 11). */
export function statsLag(quality: number, content: ContentBundle): number {
  for (const [minQuality, lag] of content.economy.stats.lagByQuality)
    if (quality >= minQuality) return lag;
  return (
    content.economy.stats.lagByQuality[content.economy.stats.lagByQuality.length - 1]?.[1] ?? 0
  );
}

/** Value of a metric `lag` cycles ago (falls back to the oldest entry). */
export function laggedValue(s: WorldState, path: string, lag: number): number {
  const h = s.nation.econ.history;
  if (lag <= 0 || h.length === 0) return readMetric(s, path);
  const want: Tick = s.tick - lag;
  for (let i = h.length - 1; i >= 0; i--) {
    const e = h[i];
    if (e && e.tick <= want) return e.values[path] ?? readMetric(s, path);
  }
  return h[0]?.values[path] ?? readMetric(s, path);
}
