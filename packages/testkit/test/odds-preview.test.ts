/**
 * The odds preview reads the world without copying it (D-109), so it must never write to it.
 * Every verb is previewed against every target kind it accepts, on states from several seeds,
 * tiers and phases, and the state must be byte-identical afterwards. This covers the
 * player-only branches the NPC loop never reaches (adaptation checks, tension hints,
 * out-of-character tells, mission planning).
 */
import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  createEngine,
  type ActorId,
  type Engine,
  type NewGameSetup,
  type TargetRef,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, loadContent, randomBot } from '../src';

const content = loadContent();

/** Several targets of each kind (a missing one is fine: the preview must still not write). */
function targetsOfKind(s: WorldState, kind: TargetRef['kind'] | 'any'): TargetRef[] {
  if (kind === 'any')
    return (['actor', 'party', 'faction', 'nation', 'institution'] as const).flatMap((k) =>
      targetsOfKind(s, k).slice(0, 1),
    );
  const ids = (o: object): string[] => Object.keys(o).sort();
  const actors = (ids(s.actors) as ActorId[])
    .filter((id) => id !== s.player.actorId && s.actors[id]?.status === 'active')
    .slice(0, 4);
  const pick = (list: string[]): TargetRef[] => list.map((id) => ({ kind, id }) as TargetRef);
  switch (kind) {
    case 'actor':
      return pick([...actors, s.player.actorId]);
    case 'party':
      return pick(ids(s.parties));
    case 'faction':
      return pick(ids(s.factions));
    case 'nation':
      return pick([s.nation.id]);
    case 'bill':
      return pick(s.laws.pipeline.map((b) => b.id));
    case 'region':
      return pick(ids(s.nation.society.regions).slice(0, 2));
    case 'institution':
      return pick(['courts', 'military', 'bureaucracy', 'media', 'central_bank']);
    case 'public':
      return pick(['public']);
    case 'secret':
      return pick(s.info.secrets.map((x) => x.id).slice(0, 3));
    default:
      return [];
  }
}

/** States from random-bot play: the start, then the Agenda and Negotiation phases of later cycles. */
function states(engine: Engine, setup: NewGameSetup): WorldState[] {
  const seed = setup.seed;
  let s = engine.init(setup);
  const out = [s];
  const bot = randomBot(seed);
  const end = s.tick + 12;
  let n = 0;
  while (s.tick < end && s.phase !== 'GameOver' && n < 3000) {
    const r = engine.dispatch(s, bot.choose(engine.view(s, 'player')));
    s = r.errors.length > 0 ? engine.dispatch(s, { t: 'AdvancePhase' }).state : r.state;
    n++;
    if ((s.phase === 'Agenda' || s.phase === 'Negotiation') && s.tick % 4 === 0) out.push(s);
  }
  return out;
}

describe('odds preview', () => {
  it('never writes to the world: every verb x target kind, across seeds, tiers and phases', () => {
    let previews = 0;
    for (const tier of ['Observer', 'Day50'] as const) {
      const engine = createEngine(content, { validate: false });
      for (const seed of [2, 7]) {
        const setup = defaultSetup(seed);
        setup.difficulty = { ...setup.difficulty, tier };
        for (const s of states(engine, setup)) {
          const before = canonicalJson(s);
          for (const v of content.verbs)
            for (const kind of v.targets)
              for (const tg of targetsOfKind(s, kind)) {
                engine.odds(s, v.id, tg);
                previews++;
              }
          expect(canonicalJson(s), `seed ${seed} ${tier} tick ${s.tick} ${s.phase}`).toBe(before);
        }
      }
    }
    expect(previews).toBeGreaterThan(1000);
  });

  it('gives the same odds as a preview on a private copy', () => {
    const engine = createEngine(content, { validate: false });
    const s = states(engine, defaultSetup(5)).at(-1)!;
    for (const v of content.verbs.slice(0, 25))
      for (const kind of v.targets)
        for (const tg of targetsOfKind(s, kind).slice(0, 2)) {
          const copy = JSON.parse(JSON.stringify(s)) as WorldState;
          expect(engine.odds(s, v.id, tg)).toEqual(engine.odds(copy, v.id, tg));
        }
  });
});
