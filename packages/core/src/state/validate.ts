/**
 * `validateState` (section 4 invariants). Called in tests and in dev builds after every dispatch.
 * Returns a list of violations; `assertValidState` throws on the first batch.
 */
import { canonicalJson, CanonicalJsonError, findNonJson } from '../save/canonical';
import { validateCoalition } from '../coalition/validate';
import type { ActorId, FactionId, FlagId, OfficeId, PartyId } from './ids';
import type { WorldState } from './types';

/** Tolerance for the debt identity (section 4, invariant 3). */
export const DEBT_EPSILON = 1e-6;
/** Relative tolerance for gdp == sum of sector output. */
export const GDP_REL_EPSILON = 1e-9;

export interface Violation {
  invariant: string;
  path: string;
  message: string;
}

export interface ValidateOptions {
  /** Invariant 6: 'walk' (default) checks JSON-ness, which implies round-trip; 'full' re-serializes. */
  roundTrip?: 'walk' | 'full';
}

export class InvariantError extends Error {
  constructor(readonly violations: Violation[]) {
    super(
      `state invariants violated:\n${violations
        .slice(0, 10)
        .map((v) => `  [${v.invariant}] ${v.path}: ${v.message}`)
        .join('\n')}`,
    );
    this.name = 'InvariantError';
  }
}

function sortedKeys<T extends string>(r: Record<T, unknown>): T[] {
  return (Object.keys(r) as T[]).sort();
}

export function validateState(s: WorldState, opts: ValidateOptions = {}): Violation[] {
  const v: Violation[] = [];
  const bad = (invariant: string, path: string, message: string): void => {
    v.push({ invariant, path, message });
  };
  const actorExists = (id: ActorId): boolean => s.actors[id] !== undefined;

  // 1. Actor references resolve; dead actors hold no office; office links are bidirectional.
  if (!actorExists(s.player.actorId))
    bad('refs', 'player.actorId', `unknown actor ${s.player.actorId}`);
  for (const pid of sortedKeys(s.parties)) {
    const p = s.parties[pid];
    if (!p) continue;
    if (!actorExists(p.leader)) bad('refs', `parties.${pid}.leader`, `unknown actor ${p.leader}`);
  }
  for (const fid of sortedKeys(s.factions)) {
    const f = s.factions[fid];
    if (f?.leader != null && !actorExists(f.leader))
      bad('refs', `factions.${fid}.leader`, `unknown actor ${f.leader}`);
    if (s.tension[fid] === undefined) bad('refs', `tension.${fid}`, 'faction has no tension meter');
  }
  for (const fid of sortedKeys(s.tension)) {
    if (s.factions[fid as FactionId] === undefined)
      bad('refs', `tension.${fid}`, 'tension meter for unknown faction');
  }
  for (const oid of sortedKeys(s.institutions.offices)) {
    const o = s.institutions.offices[oid];
    if (!o || o.holder === null) continue;
    const holder = s.actors[o.holder];
    if (!holder) bad('refs', `institutions.offices.${oid}.holder`, `unknown actor ${o.holder}`);
    else {
      if (!holder.alive || holder.status === 'dead')
        bad('refs', `institutions.offices.${oid}`, `dead actor ${holder.id} holds office`);
      if (holder.office !== oid)
        bad(
          'refs',
          `institutions.offices.${oid}`,
          `holder ${holder.id}.office is ${holder.office}`,
        );
    }
  }
  for (const aid of sortedKeys(s.actors)) {
    const a = s.actors[aid];
    if (!a) continue;
    if (a.id !== aid) bad('refs', `actors.${aid}.id`, 'id does not match key');
    if (a.partyId !== null && s.parties[a.partyId] === undefined)
      bad('refs', `actors.${aid}.partyId`, `unknown party ${a.partyId}`);
    if (a.factionId !== null && s.factions[a.factionId] === undefined)
      bad('refs', `actors.${aid}.factionId`, `unknown faction ${a.factionId}`);
    if (a.office !== null) {
      const o = s.institutions.offices[a.office as OfficeId];
      if (!o) bad('refs', `actors.${aid}.office`, `unknown office ${a.office}`);
      else if (o.holder !== aid)
        bad('refs', `actors.${aid}.office`, `office ${a.office} is held by ${o.holder}`);
    }
    if (a.status === 'dead' && a.alive) bad('refs', `actors.${aid}`, 'status dead but alive=true');
    for (const other of sortedKeys(a.relations)) {
      if (!actorExists(other as ActorId))
        bad('refs', `actors.${aid}.relations.${other}`, 'unknown actor');
    }
    if (![0, 1, 2, 3, 4].includes(a.observation))
      bad('range', `actors.${aid}.observation`, `invalid level ${a.observation}`);
    if (a.goals.length > 4) bad('range', `actors.${aid}.goals`, 'more than 4 live goals');
  }
  for (const r of sortedKeys(s.nation.society.regions)) {
    const g = s.nation.society.regions[r]?.governor;
    if (g != null && !actorExists(g))
      bad('refs', `nation.society.regions.${r}.governor`, `unknown actor ${g}`);
  }
  for (const c of s.nation.military.commanders)
    if (!actorExists(c)) bad('refs', 'nation.military.commanders', `unknown actor ${c}`);
  // M10: the escalation ladder and mission records name real nations, branches, and actors.
  const LADDER = ['none', 'showOfForce', 'skirmish', 'limitedWar', 'fullWar'];
  for (const n of sortedKeys(s.nation.security.escalation)) {
    const path = `nation.security.escalation.${n}`;
    if (s.world.nations[n] === undefined) bad('refs', path, 'unknown nation');
    if (!LADDER.includes(s.nation.security.escalation[n] as string))
      bad('range', path, 'unknown escalation state');
  }
  // M10 slice 4 (section 13 test 1): no negative GDP, relations and meters in range, real refs.
  const pct = (v: number): boolean => Number.isFinite(v) && v >= 0 && v <= 100;
  for (const id of sortedKeys(s.world.nations)) {
    const n = s.world.nations[id];
    if (!n) continue;
    const path = `world.nations.${id}`;
    if (!(n.econ.gdp > 0)) bad('range', path, 'GDP must stay positive');
    if (!pct(n.domesticStability)) bad('range', path, 'stability out of range');
    const rp = n.relationToPlayer;
    if (!pct(rp.trust) || !pct(rp.tension) || !pct(rp.tradeDependence))
      bad('range', `${path}.relationToPlayer`, 'relation out of range');
    for (const o of sortedKeys(n.relations)) {
      const r = n.relations[o];
      if (s.world.nations[o] === undefined) bad('refs', `${path}.relations.${o}`, 'unknown nation');
      if (r && (!pct(r.trust) || !pct(r.tension) || !pct(r.tradeDependence)))
        bad('range', `${path}.relations.${o}`, 'relation out of range');
    }
    const b = n.beliefs;
    if (b && (!pct(b.resolve) || !pct(b.hostility) || !pct(b.reliability)))
      bad('range', `${path}.beliefs`, 'belief out of range');
    if (n.leader !== undefined && !actorExists(n.leader))
      bad('refs', `${path}.leader`, `unknown actor ${n.leader}`);
  }
  for (const r of s.world.sanctions ?? [])
    for (const by of r.by)
      if (s.world.nations[by] === undefined)
        bad('refs', `world.sanctions.${r.id}`, `unknown nation ${by}`);
  if (s.world.foreignBacking !== undefined && !pct(s.world.foreignBacking))
    bad('range', 'world.foreignBacking', 'out of range');
  // M10 slice 5: treaties name real nations, a ratification bill exists while signed, and an
  // obligation names a real treaty.
  for (const id of sortedKeys(s.world.treaties ?? {})) {
    const t = s.world.treaties[id];
    if (!t || !Array.isArray(t.clauses)) continue;
    const path = `world.treaties.${id}`;
    if (t.parties.length === 0) bad('refs', path, 'a treaty needs a party');
    for (const p of t.parties)
      if (s.world.nations[p] === undefined) bad('refs', path, `unknown nation ${p}`);
    if (
      t.status === 'signed' &&
      t.billId !== null &&
      !s.laws.pipeline.some((b) => b.id === t.billId)
    )
      bad('refs', path, `ratification bill ${t.billId} is gone`);
    if (t.status === 'inForce' && t.inForceTick === null)
      bad('refs', path, 'in force without a date');
  }
  // M10 slice 6a: a summit names a real nation, stays within its rounds, and keeps its table in 0..1.
  for (const x of s.world.summits ?? []) {
    const path = `world.summits.${x.id}`;
    if (s.world.nations[x.nation] === undefined) bad('refs', path, `unknown nation ${x.nation}`);
    if (x.round > x.maxRounds) bad('range', path, 'past its last round');
    for (const v of Object.values(x.positions))
      if (!(v >= 0 && v <= 1)) bad('range', path, 'a position out of 0..1');
  }
  for (const o of s.world.obligations ?? []) {
    if (!s.world.treaties[o.treaty]) bad('refs', `world.obligations.${o.id}`, 'unknown treaty');
    if (o.dueTick < o.sinceTick) bad('range', `world.obligations.${o.id}`, 'due before it began');
  }
  for (const d of s.nation.military.deployments) {
    const path = `nation.military.deployments.${d.id}`;
    if (s.nation.military.branches[d.branch] === undefined)
      bad('refs', path, `unknown branch ${d.branch}`);
    if (d.commander !== null && !actorExists(d.commander))
      bad('refs', path, `unknown commander ${d.commander}`);
    if (d.nation !== null && s.world.nations[d.nation] === undefined)
      bad('refs', path, `unknown nation ${d.nation}`);
    if (d.casualties < 0) bad('range', path, 'negative casualties');
  }
  for (const b of sortedKeys(s.nation.military.branches)) {
    const br = s.nation.military.branches[b];
    if (br && (br.size < 0 || br.morale < 0 || br.morale > 100))
      bad('range', `nation.military.branches.${b}`, 'size or morale out of range');
    // M10 slice 2: orders name a kickback taker who exists; stats stay in range.
    for (const q of br?.procurementQueue ?? []) {
      if (q.kickback !== null && !actorExists(q.kickback))
        bad(
          'refs',
          `nation.military.branches.${b}.procurementQueue`,
          `unknown actor ${q.kickback}`,
        );
      if (!(q.value >= 0))
        bad('range', `nation.military.branches.${b}.procurementQueue`, 'negative value');
    }
    if (
      br &&
      (br.equipment < 0 ||
        br.equipment > 100 ||
        br.quality < 0 ||
        br.readiness < 0 ||
        br.readiness > 100)
    )
      bad(
        'range',
        `nation.military.branches.${b}`,
        'equipment, quality, or readiness out of range',
      );
  }
  {
    const cp = s.nation.military.coupProofing;
    for (const k of [
      'counterbalance',
      'politicalCommissars',
      'rotation',
      'patronage',
      'counterintel',
    ] as const)
      if (!(cp[k] >= 0 && cp[k] <= 100))
        bad('range', `nation.military.coupProofing.${k}`, 'outside 0..100');
    if (!(cp.purgeScars >= 0)) bad('range', 'nation.military.coupProofing.purgeScars', 'negative');
    // M10 slice 3: the coup record names real actors and branches.
    const coup = s.nation.military.coup;
    if (coup) {
      if (!actorExists(coup.plotter)) bad('refs', 'nation.military.coup.plotter', 'unknown actor');
      if (!(coup.rebelShare >= 0 && coup.rebelShare <= 1))
        bad('range', 'nation.military.coup.rebelShare', 'outside 0..1');
      if (!(coup.evidence >= 0 && coup.evidence <= 100))
        bad('range', 'nation.military.coup.evidence', 'outside 0..100');
    }
    const inst = s.nation.military.institution;
    if (!(inst.paranoia >= 0 && inst.paranoia <= 100))
      bad('range', 'nation.military.institution.paranoia', 'outside 0..100');
    for (const [k, v] of Object.entries(inst.drivers))
      if (!(v >= 0 && v <= 100))
        bad('range', `nation.military.institution.drivers.${k}`, 'outside 0..100');
  }

  // 2. Seats sum to the legislature; coalition seats equal member seats.
  const chamber = s.institutions.legislature.chambers[0];
  let seatSum = 0;
  for (const pid of sortedKeys(s.parties)) {
    const seats = s.parties[pid]?.seats ?? 0;
    if (seats < 0 || !Number.isInteger(seats))
      bad('seats', `parties.${pid}.seats`, `invalid seats ${seats}`);
    seatSum += seats;
  }
  if (chamber && seatSum !== chamber.size)
    bad('seats', 'parties', `seats sum to ${seatSum}, legislature size is ${chamber.size}`);
  if (s.coalition) {
    let cs = 0;
    for (const m of s.coalition.members) {
      const p = s.parties[m as PartyId];
      if (!p) bad('seats', 'coalition.members', `unknown party ${m}`);
      else {
        cs += p.seats;
        if (!p.inGovernment)
          bad('seats', `parties.${m}.inGovernment`, 'coalition member not marked inGovernment');
      }
    }
    if (cs !== s.coalition.seats)
      bad('seats', 'coalition.seats', `coalition seats ${s.coalition.seats} != member sum ${cs}`);
  }

  // M5: coalition contract, reaction ladder, credibility, negotiation sessions.
  validateCoalition(s, bad);

  // M3: one legislator per seat, matching party seat counts; references resolve.
  const perParty = new Map<string, number>();
  let legislatorCount = 0;
  for (const lid of sortedKeys(s.legislators)) {
    const l = s.legislators[lid];
    if (!l) continue;
    if (l.id !== lid) bad('legislators', `legislators.${lid}.id`, 'id does not match key');
    if (s.parties[l.partyId] === undefined)
      bad('legislators', `legislators.${lid}.partyId`, `unknown party ${l.partyId}`);
    if (l.actorId !== null && !actorExists(l.actorId))
      bad('legislators', `legislators.${lid}.actorId`, `unknown actor ${l.actorId}`);
    if (chamber && l.chamber !== chamber.id)
      bad('legislators', `legislators.${lid}.chamber`, `unknown chamber ${l.chamber}`);
    perParty.set(l.partyId, (perParty.get(l.partyId) ?? 0) + 1);
    legislatorCount++;
  }
  if (chamber && legislatorCount !== chamber.size)
    bad('legislators', 'legislators', `${legislatorCount} legislators for ${chamber.size} seats`);
  for (const pid of sortedKeys(s.parties)) {
    const want = s.parties[pid]?.seats ?? 0;
    if ((perParty.get(pid) ?? 0) !== want)
      bad(
        'legislators',
        `parties.${pid}.seats`,
        `${perParty.get(pid) ?? 0} legislators for ${want} seats`,
      );
  }
  if (chamber && s.constitution.electoral[chamber.id.slice('chamber:'.length)] === undefined)
    bad('constitution', 'constitution.electoral', `no rule for ${chamber.id}`);
  if (chamber && s.institutions.legislature.majority !== Math.floor(chamber.size / 2) + 1)
    bad('seats', 'institutions.legislature.majority', 'majority out of sync with chamber size');
  for (const m of s.politics.motions) {
    for (const p of Object.keys(m.partyLines))
      if (s.parties[p as PartyId] === undefined)
        bad('politics', `politics.motions.${m.id}`, `unknown party ${p}`);
  }
  // M10 slice 6b: the second chamber's seats sum to its size; the president's party exists.
  const upper = s.institutions.legislature.upper;
  const upperDef = s.constitution.chambers.find((c) => c.role === 'upper');
  if ((upper === null) !== (upperDef === undefined))
    bad(
      'seats',
      'institutions.legislature.upper',
      'upper chamber out of step with the constitution',
    );
  if (upper) {
    let sum = 0;
    for (const [p, n] of Object.entries(upper.seats)) {
      if (s.parties[p as PartyId] === undefined)
        bad('seats', `institutions.legislature.upper.seats.${p}`, 'unknown party');
      if (n < 0) bad('seats', `institutions.legislature.upper.seats.${p}`, 'negative seats');
      sum += n;
    }
    if (sum !== upper.size)
      bad('seats', 'institutions.legislature.upper', `seats sum to ${sum}, size is ${upper.size}`);
    if (upper.majority !== Math.floor(upper.size / 2) + 1)
      bad('seats', 'institutions.legislature.upper.majority', 'majority out of sync with size');
  }
  const pres = s.politics.presidency;
  if (pres?.party && s.parties[pres.party] === undefined)
    bad('politics', 'politics.presidency.party', `unknown party ${pres.party}`);

  // 3. Debt identity; no negative output, population, or seats.
  const econ = s.nation.econ;
  if (econ.gdp <= 0) bad('econ', 'nation.econ.gdp', `non-positive GDP ${econ.gdp}`);
  else if (Math.abs(econ.debtToGdp - (econ.debt / econ.gdp) * 100) > DEBT_EPSILON) {
    bad(
      'econ',
      'nation.econ.debtToGdp',
      `debtToGdp ${econ.debtToGdp} != debt/gdp*100 ${(econ.debt / econ.gdp) * 100}`,
    );
  }
  if (s.nation.population < 0) bad('econ', 'nation.population', 'negative population');
  for (const sid of sortedKeys(econ.sectors)) {
    const out = econ.sectors[sid]?.output ?? 0;
    if (out < 0) bad('econ', `nation.econ.sectors.${sid}.output`, `negative output ${out}`);
  }
  // M2 economy model: GDP is the sum of sector output; real and potential output stay positive.
  let outputSum = 0;
  for (const sid of sortedKeys(econ.sectors)) outputSum += econ.sectors[sid]?.output ?? 0;
  if (Math.abs(outputSum - econ.gdp) > GDP_REL_EPSILON * Math.max(1, Math.abs(econ.gdp))) {
    bad('econ', 'nation.econ.gdp', `gdp ${econ.gdp} != sum of sector output ${outputSum}`);
  }
  if (!(econ.realGdp > 0) || !(econ.potentialGdp > 0))
    bad('econ', 'nation.econ.realGdp', 'real and potential GDP must be positive');
  if (econ.bankFragility < 0 || econ.bankFragility > 100)
    bad('econ', 'nation.econ.bankFragility', `outside [0,100]: ${econ.bankFragility}`);
  if (econ.unemployment < 0) bad('econ', 'nation.econ.unemployment', 'negative unemployment');
  if (econ.currency <= 0) bad('econ', 'nation.econ.currency', 'non-positive currency index');
  for (const k of ['ehi', 'up', 'cri', 'cred', 'gov', 'legitimacy'] as const) {
    const v = s.derived[k];
    if (v < 0 || v > 100) bad('derived', `derived.${k}`, `outside [0,100]: ${v}`);
  }
  for (const r of sortedKeys(s.nation.society.regions)) {
    if ((s.nation.society.regions[r]?.population ?? 0) < 0)
      bad('econ', `nation.society.regions.${r}.population`, 'negative population');
  }

  // A bill is either in the pipeline or on the statute book, never both (D-112).
  {
    const enacted = new Set(s.laws.enacted.map((b) => b.id));
    for (const b of s.laws.pipeline)
      if (enacted.has(b.id))
        bad('law', `laws.pipeline.${b.id}`, 'an enacted bill is still in the pipeline');
  }

  // 4. Flag subjects resolve; expired flags were purged; key index is consistent.
  for (const fid of sortedKeys(s.flags.byId)) {
    const f = s.flags.byId[fid as FlagId];
    if (!f) continue;
    for (const subj of f.subjects) {
      const known =
        s.actors[subj as ActorId] !== undefined ||
        s.factions[subj as FactionId] !== undefined ||
        s.parties[subj as PartyId] !== undefined ||
        subj === s.nation.id ||
        s.world.nations[subj as keyof typeof s.world.nations] !== undefined ||
        s.laws.pipeline.some((b) => b.id === subj) ||
        s.laws.enacted.some((b) => b.id === subj);
      if (!known) bad('flags', `flags.byId.${fid}.subjects`, `unresolved subject ${subj}`);
    }
    if (f.expiresTick !== null && f.expiresTick < s.tick)
      bad(
        'flags',
        `flags.byId.${fid}`,
        `expired at ${f.expiresTick} but not purged (tick ${s.tick})`,
      );
    if (s.flags.byKey[f.key] !== fid)
      bad('flags', `flags.byKey.${f.key}`, 'key index does not point at flag');
    if (f.strength < 0 || f.strength > 1)
      bad('flags', `flags.byId.${fid}.strength`, `strength ${f.strength} outside [0,1]`);
  }

  // 5. Resources in range (Y6: every capital type, plus the derived SPEC accessors).
  const pl = s.player;
  for (const k of ['public', 'elite', 'donor', 'military', 'foreign'] as const) {
    if (pl.capitals[k] < 0 || pl.capitals[k] > pl.capitalCaps[k])
      bad(
        'resources',
        `player.capitals.${k}`,
        `${pl.capitals[k]} outside [0, ${pl.capitalCaps[k]}]`,
      );
  }
  if (pl.capital !== pl.capitals.public + pl.capitals.elite)
    bad('resources', 'player.capital', 'derived capital out of sync with capitals');
  if (pl.capitalCap !== pl.capitalCaps.public + pl.capitalCaps.elite)
    bad('resources', 'player.capitalCap', 'derived capitalCap out of sync');
  if (pl.capital < 0 || pl.capital > pl.capitalCap)
    bad('resources', 'player.capital', `${pl.capital} outside [0, ${pl.capitalCap}]`);
  if (pl.attention < 0 || pl.attention > pl.attentionMax)
    bad('resources', 'player.attention', `${pl.attention} outside [0, ${pl.attentionMax}]`);

  // M4: memory, relations, verbs, plans, actor system references.
  for (const aid of sortedKeys(s.actors)) {
    const a = s.actors[aid];
    if (!a) continue;
    for (const m of a.memory) {
      if (m.magnitude < -100 || m.magnitude > 100)
        bad(
          'memory',
          `actors.${aid}.memory.${m.id}`,
          `magnitude ${m.magnitude} outside [-100,100]`,
        );
      if (!actorExists(m.other as ActorId) && s.factions[m.other as FactionId] === undefined)
        bad('memory', `actors.${aid}.memory.${m.id}`, `unknown other ${m.other}`);
    }
    if (
      (a.status === 'jailed' || a.status === 'exiled' || a.status === 'dead') &&
      a.office !== null
    )
      bad('refs', `actors.${aid}.office`, `${a.status} actor holds office ${a.office}`);
    for (const other of sortedKeys(a.relations)) {
      const r = a.relations[other];
      if (!r) continue;
      for (const f of ['trust', 'respect', 'fear', 'resentment', 'debt'] as const)
        if (!(r[f] >= 0 && r[f] <= 100))
          bad('relations', `actors.${aid}.relations.${other}.${f}`, `outside [0,100]: ${r[f]}`);
    }
  }
  for (const q of s.verbs.queue)
    if (!actorExists(q.actor)) bad('verbs', `verbs.queue.${q.seq}`, `unknown actor ${q.actor}`);
  for (const f of s.player.favors)
    if (!actorExists(f.owedBy) || !actorExists(f.owedTo))
      bad('favors', `player.favors.${f.id}`, 'favor names an unknown actor');
  for (const p of s.actorSys.plots)
    if (!actorExists(p.actor)) bad('plots', `actorSys.plots.${p.id}`, `unknown actor ${p.actor}`);
  for (const c of s.actorSys.complicity) {
    if (!actorExists(c.executor))
      bad('complicity', `actorSys.complicity.${c.id}`, `unknown executor ${c.executor}`);
    if (!s.info.secrets.some((x) => x.id === c.secret))
      bad('complicity', `actorSys.complicity.${c.id}`, `missing secret ${c.secret}`);
  }
  for (const sec of s.info.secrets)
    for (const h of sec.holders)
      if (!actorExists(h)) bad('secrets', `info.secrets.${sec.id}`, `unknown holder ${h}`);
  for (const p of s.plans.active) {
    if (p.capitalLeft < -1e-9) bad('plans', `plans.active.${p.id}`, 'negative capital left');
    if (p.attentionSpent > p.budget.attention)
      bad('plans', `plans.active.${p.id}`, 'spent more Attention than budgeted');
  }

  // Phase consistency.
  if ((s.phase === 'GameOver') !== (s.gameOver !== null))
    bad('phase', 'gameOver', 'gameOver record must exist exactly when phase is GameOver');
  if (!Number.isInteger(s.tick) || s.tick < 1) bad('phase', 'tick', `invalid tick ${s.tick}`);

  // 6. JSON-serializable, so it round-trips (no undefined, NaN, functions, classes).
  //    The cheap walk is exact for plain JSON data; `roundTrip: 'full'` also re-serializes.
  const nonJson = findNonJson(s);
  if (nonJson) bad('roundtrip', nonJson.path, nonJson.message);
  else if (opts.roundTrip === 'full') {
    try {
      const once = canonicalJson(s);
      if (canonicalJson(JSON.parse(once)) !== once)
        bad('roundtrip', '', 'canonical serialization does not round-trip');
    } catch (e) {
      if (e instanceof CanonicalJsonError) bad('roundtrip', e.path, e.message);
      else throw e;
    }
  }

  return v;
}

export function assertValidState(s: WorldState, opts: ValidateOptions = {}): void {
  const v = validateState(s, opts);
  if (v.length > 0) throw new InvariantError(v);
}
