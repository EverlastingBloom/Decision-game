/**
 * Coalition invariants (M5, section 9), called from validateState. Kept here so the state
 * validator stays a list of sections and this file grows with the coalition system.
 */
import type { PartyId } from '../state/ids';
import type { WorldState } from '../state/types';
import { LADDER_STEPS } from './state';

type Bad = (invariant: string, path: string, message: string) => void;

const inPct = (x: number): boolean => Number.isFinite(x) && x >= 0 && x <= 100;
const sameKeys = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().every((k, i) => k === [...b].sort()[i]);

export function validateCoalition(s: WorldState, bad: Bad): void {
  const partyIds = (Object.keys(s.parties) as PartyId[]).sort();

  for (const pid of partyIds) {
    const p = s.parties[pid];
    if (!p) continue;
    for (const [axis, w] of Object.entries(p.salience))
      if (!Number.isFinite(w) || w < 0 || w > 1)
        bad('coalition', `parties.${pid}.salience.${axis}`, `salience ${w} outside 0..1`);
  }

  const c = s.coalition;
  if (c) {
    if (!c.members.includes(c.formateur))
      bad('coalition', 'coalition.formateur', `formateur ${c.formateur} is not a member`);
    const partners = c.members.filter((m) => m !== c.formateur);
    if (!sameKeys(Object.keys(c.trust), partners))
      bad('coalition', 'coalition.trust', 'trust must cover exactly the partners');
    if (!sameKeys(Object.keys(c.ladder), partners))
      bad('coalition', 'coalition.ladder', 'the ladder must cover exactly the partners');
    for (const p of partners) {
      const t = c.trust[p];
      if (t === undefined || !inPct(t)) bad('coalition', `coalition.trust.${p}`, `trust ${t}`);
      const l = c.ladder[p];
      if (!l) continue;
      if (!LADDER_STEPS.includes(l.step))
        bad('coalition', `coalition.ladder.${p}.step`, `unknown step ${l.step}`);
      if (!inPct(l.grievance))
        bad('coalition', `coalition.ladder.${p}.grievance`, `grievance ${l.grievance}`);
      if ((l.deadline !== null) !== (l.step === 'ultimatum'))
        bad('coalition', `coalition.ladder.${p}.deadline`, 'only an ultimatum has a deadline');
    }
    c.clauses.forEach((cl, i) => {
      const path = `coalition.clauses[${i}]`;
      if (!Number.isInteger(cl.severity) || cl.severity < 1 || cl.severity > 10)
        bad('coalition', `${path}.severity`, `severity ${cl.severity} outside 1..10`);
      if (cl.parties.length === 0) bad('coalition', `${path}.parties`, 'a clause needs parties');
      for (const p of cl.parties)
        if (!s.parties[p]) bad('coalition', `${path}.parties`, `unknown party ${p}`);
      if (!Number.isInteger(cl.breaches) || cl.breaches < 0)
        bad('coalition', `${path}.breaches`, `breaches ${cl.breaches}`);
    });
  }

  // M5 law: fidelity and reports are fractions, one per clause once enacted.
  for (const b of s.laws.enacted)
    for (const f of [...b.fidelity, ...b.reportedFidelity])
      if (!Number.isFinite(f) || f < 0 || f > 1)
        bad('law', `laws.enacted.${b.id}.fidelity`, `fidelity ${f} outside 0..1`);

  const cs = s.coalitionSys;
  for (const [axis, v] of Object.entries(cs.policy))
    if (!Number.isFinite(v) || v < -100 || v > 100)
      bad('coalition', `coalitionSys.policy.${axis}`, `policy ${v} outside -100..100`);
  if (c)
    for (const t of c.exitTriggers)
      if (!c.members.includes(t.party) || t.party === c.formateur)
        bad('coalition', 'coalition.exitTriggers', `exit trigger for non-partner ${t.party}`);
  if (!sameKeys(Object.keys(cs.credibility), partyIds))
    bad('coalition', 'coalitionSys.credibility', 'credibility must cover every party');
  for (const [p, v] of Object.entries(cs.credibility))
    if (!inPct(v)) bad('coalition', `coalitionSys.credibility.${p}`, `credibility ${v}`);
  if (!Number.isInteger(cs.playerBreaches) || cs.playerBreaches < 0)
    bad('coalition', 'coalitionSys.playerBreaches', `playerBreaches ${cs.playerBreaches}`);
  cs.sessions.forEach((ses, i) => {
    const path = `coalitionSys.sessions[${i}]`;
    if (ses.round < 0 || ses.round > ses.maxRounds)
      bad('coalition', `${path}.round`, `round ${ses.round} outside 0..${ses.maxRounds}`);
    for (const p of ses.parties)
      if (!s.parties[p]) bad('coalition', `${path}.parties`, `unknown party ${p}`);
    for (const p of ses.accepted)
      if (!ses.parties.includes(p))
        bad('coalition', `${path}.accepted`, `${p} accepted but is not at the table`);
  });
  const f = cs.formation;
  if (f) {
    if (!s.parties[f.formateur])
      bad('coalition', 'coalitionSys.formation.formateur', `unknown party ${f.formateur}`);
    if (f.deadline < f.startedTick)
      bad('coalition', 'coalitionSys.formation.deadline', 'deadline before the start');
  }
}
