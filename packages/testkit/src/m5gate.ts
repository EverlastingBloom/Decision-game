/**
 * The M5 gate playthrough (section 21): a scripted run through the engine that passes a budget,
 * loses a coalition partner over broken promises, and rebuilds a majority with a new partner.
 * Commands drive everything; the only setup is a larger Attention pool so talks can run
 * several rounds in one phase (a scenario seam, not a rule change).
 */
import {
  enumerateFormations,
  leaderEgo,
  playerParty,
  stateHash,
  type Command,
  type Engine,
  type GameEvent,
  type IssueId,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, testEngine } from './index';

export interface GateLog {
  seed: number;
  budgetEnacted: number | null;
  partnerLost: { party: string; tick: number } | null;
  rebuilt: { party: string; tick: number; seats: number } | null;
  removed: boolean;
  finalHash: string;
  steps: string[];
}

const AXES = ['economic', 'social', 'national', 'authority'] as const;

export function runM5Gate(seed: number, maxCycles = 24): GateLog {
  const engine: Engine = testEngine({ shocks: false });
  let s: WorldState = engine.init(defaultSetup(seed));
  const log: GateLog = {
    seed,
    budgetEnacted: null,
    partnerLost: null,
    rebuilt: null,
    removed: false,
    finalHash: '',
    steps: [],
  };
  s.player.attentionMax = 30;
  s.player.attention = 30;
  const own = playerParty(s);
  const partner = s.coalition?.members.find((m) => m !== s.coalition?.formateur) ?? null;
  if (!own || !partner || s.coalition?.formateur !== own) {
    log.steps.push('no suitable coalition');
    return log;
  }

  const over = (): boolean => (s.phase as string) === 'GameOver';
  const send = (cmd: Command): GameEvent[] => {
    const r = engine.dispatch(s, cmd);
    if (r.errors.length > 0) log.steps.push(`! ${cmd.t}: ${r.errors[0]?.message ?? ''}`);
    s = r.state;
    for (const e of r.events) {
      if (e.kind === 'CoalitionPartnerLeft' && log.partnerLost === null)
        log.partnerLost = { party: e.data.party, tick: s.tick };
      if (e.kind === 'GameOver' || s.phase === 'GameOver') log.removed = true;
    }
    return r.events;
  };
  const advance = (): void => {
    send({ t: 'AdvancePhase' });
  };
  const toPhase = (phase: WorldState['phase']): void => {
    for (let i = 0; i < 10 && s.phase !== phase && !over(); i++) advance();
  };
  /** Push a package at the party's own positions, sweetening until they sign or leave. */
  /**
   * Court parties at the table: a package at each party's own positions, then take their
   * counters and sweeten until everyone signs or walks out.
   */
  const strikeDeal = (
    parties: PartyId[],
    purpose: 'deal' | 'formation',
    axes: string[],
  ): boolean => {
    send({ t: 'OpenNegotiation', parties, purpose });
    const ses = s.coalitionSys.sessions.at(-1);
    if (!ses || ses.status !== 'open') return false;
    for (const party of parties) {
      const ideal = s.parties[party]?.ideology;
      if (!ideal) continue;
      send({
        t: 'Negotiate',
        session: ses.id,
        offer: {
          t: 'Package',
          to: party,
          items: axes.map((a) => ({
            issue: `issue:policy:${a}` as IssueId,
            position: ideal[a as keyof typeof ideal],
          })),
        },
      });
    }
    for (let i = 0; i < 20; i++) {
      const cur = s.coalitionSys.sessions.find((x) => x.id === ses.id);
      if (!cur || cur.status !== 'open') break;
      const waiting = cur.parties.filter((q) => !cur.accepted.includes(q));
      const q = waiting[i % Math.max(1, waiting.length)];
      if (!q) break;
      const word = [...cur.log].reverse().find((m) => m.by === q);
      if (word && (word.t === 'Counter' || word.t === 'Package'))
        send({ t: 'Negotiate', session: ses.id, offer: { t: 'Accept', from: q } });
      else
        send({
          t: 'Negotiate',
          session: ses.id,
          offer: { t: 'Sweetener', kind: 'favor', value: 5, to: q },
        });
    }
    return s.coalitionSys.sessions.find((x) => x.id === ses.id)?.status === 'agreed';
  };

  const promisePost = (party: PartyId, office: string): boolean => {
    send({
      t: 'OpenNegotiation',
      parties: [party],
      purpose: 'deal',
      issues: [{ kind: 'portfolio', subject: office }],
    });
    const ses = s.coalitionSys.sessions.at(-1);
    if (!ses || ses.status !== 'open') return false;
    send({
      t: 'Negotiate',
      session: ses.id,
      offer: { issue: `issue:portfolio:${office}`, position: party, to: party },
    });
    for (let i = 0; i < 12; i++) {
      const cur = s.coalitionSys.sessions.find((x) => x.id === ses.id);
      if (!cur || cur.status !== 'open') break;
      send({
        t: 'Negotiate',
        session: ses.id,
        offer: { t: 'Sweetener', kind: 'favor', value: 5, to: party },
      });
    }
    return s.coalitionSys.sessions.find((x) => x.id === ses.id)?.status === 'agreed';
  };

  // 1. The budget: introduced automatically at the start of year two; let it run its course.
  for (let cycle = 0; cycle < maxCycles && log.budgetEnacted === null && !over(); cycle++) {
    toPhase('Briefing');
    advance();
    const b = s.laws.enacted.find((x) => x.budget);
    if (b) log.budgetEnacted = b.enactedTick;
    toPhase('Aftermath');
    advance();
    const b2 = s.laws.enacted.find((x) => x.budget);
    if (b2) log.budgetEnacted = b2.enactedTick;
  }
  log.steps.push(`budget enacted at ${String(log.budgetEnacted)}`);
  if (log.budgetEnacted === null || s.phase === 'GameOver') return finish();

  // 2-3. Promises the government never keeps: each cycle the partner is promised a ministry
  // the player's party holds. Breaches cost trust and push the partner up the ladder; after
  // two, new deals carry an exit clause, and low trust triggers it.
  const ministry = (Object.keys(s.institutions.offices) as string[]).sort().find((o) => {
    const off = s.institutions.offices[o as keyof typeof s.institutions.offices];
    const holder = off?.holder ? s.actors[off.holder] : undefined;
    return (
      off?.institution === 'executive' &&
      o !== s.institutions.executive.headOfGovernment &&
      holder?.partyId === own
    );
  });
  for (let cycle = 0; cycle < maxCycles && !log.partnerLost && !over(); cycle++) {
    toPhase('Negotiation');
    if (ministry && s.coalition?.members.includes(partner)) {
      const ok = promisePost(partner, ministry);
      log.steps.push(
        `tick ${s.tick}: promised ${ministry} to ${partner}: ${ok ? 'agreed' : 'refused'}`,
      );
    }
    toPhase('Aftermath');
    advance();
  }
  log.steps.push(`partner lost: ${JSON.stringify(log.partnerLost)}`);
  if (!log.partnerLost || over()) return finish();

  // 4. Rebuild: court the party that best restores a majority, before any confidence vote.
  toPhase('Negotiation');
  const options = enumerateFormations({
    parties: s.parties,
    ego: leaderEgo(s),
    majority: s.institutions.legislature.majority,
    def: engine.content.coalition.formation,
    formateur: own,
  }).filter((o) => !o.members.includes(log.partnerLost?.party as PartyId));
  const courted = options
    .map((o) => o.members.filter((m) => m !== own && !s.parties[m]?.inGovernment))
    .find((m) => m.length > 0);
  if (courted) {
    const ok = strikeDeal(courted, 'formation', [...AXES]);
    log.steps.push(`courted ${courted.join('+')}: ${ok ? 'agreed' : 'refused'}`);
    const joined = courted.filter((m) => s.parties[m]?.inGovernment);
    if (ok && joined.length > 0)
      log.rebuilt = { party: joined.join('+'), tick: s.tick, seats: s.coalition?.seats ?? 0 };
  } else log.steps.push('no coalition can restore a majority');
  // Play on through the next Resolution (a pending no-confidence vote, if any).
  toPhase('Aftermath');
  advance();
  return finish();

  function finish(): GateLog {
    log.removed = over();
    log.finalHash = stateHash(s);
    return log;
  }
}
