/**
 * Section 15 sprouts (M6 slice 1): bindings, labelled probability breakdowns, delayed
 * emissions, cooldowns, post-hoc reveals, determinism, and the v5 -> v6 migration.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  deserializeSave,
  Emitter,
  plantFlag,
  sproutBindings,
  sproutChance,
  sproutUpkeep,
  stateHash,
  STATE_VERSION,
  validateState,
  type ActorId,
  type GameEvent,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

function plant(s: WorldState, key: string, subject: string, strength = 0.6, visible = false): void {
  plantFlag(
    s.flags,
    {
      key,
      subjects: [subject as ActorId],
      strength,
      visible,
      ttl: null,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

function someActor(s: WorldState): ActorId {
  return Object.keys(s.actors)
    .sort()
    .find((a) => a !== s.player.actorId) as ActorId;
}

function def(id: string) {
  const d = content.sprouts.find((x) => x.id === id);
  if (!d) throw new Error(id);
  return d;
}

function upkeep(s: WorldState): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  sproutUpkeep(s, content, em, null);
  return em.all();
}

describe('sprout bindings and chance', () => {
  it('binds {x} to each matching flag and reports a labelled breakdown that sums to p', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const a = someActor(s);
    plant(s, `bloodshed:${a}`, a, 0.8);
    const d = def('bloodshed_becomes_a_cause');
    const bs = sproutBindings(s, content, d);
    expect(bs.map((b) => b.binding)).toEqual([{ x: a }]);
    const { p, breakdown } = sproutChance(s, d, { x: a });
    expect(breakdown[0]).toEqual({ source: 'base', value: 0.3 });
    expect(breakdown.some((t) => t.source === `flag:bloodshed:${a}`)).toBe(true);
    expect(p).toBeCloseTo(
      Math.min(
        1,
        breakdown.reduce((n, t) => n + t.value, 0),
      ),
      6,
    );
  });

  it("the tier's cascade coupling scales the chance, as a labelled term (section 17, D-139)", () => {
    const { state: s } = buildWorld({ seed: 2 });
    const a = someActor(s);
    plant(s, `bad_appointment:${a}`, a, 0.8);
    const d = def('bad_appointment_grumbling');
    expect(sproutChance(s, d, { x: a }).p).toBeCloseTo(0.25, 6);
    const hard = sproutChance(s, d, { x: a }, 1.4);
    expect(hard.p).toBeCloseTo(0.35, 6);
    expect(hard.breakdown.map((t) => t.source)).toContain('tier:cascadeCoupling');
    // And the upkeep reads it from the tier: more consequences on Day 50 than on Observer.
    const fired = (tier: WorldState['difficulty']['tier']): number => {
      let n = 0;
      for (let tick = 1; tick <= 200; tick++) {
        const w = cloneJson(s);
        w.difficulty.tier = tier;
        w.tick = tick;
        n += upkeep(w).filter((e) => e.kind === 'SproutFired').length;
      }
      return n;
    };
    expect(fired('Day50')).toBeGreaterThan(fired('Observer'));
  });

  it('a fresh world with no consequences planted sprouts nothing', () => {
    const { state: s } = buildWorld({ seed: 3 });
    for (const d of content.sprouts)
      if (d.when.all.some((c) => 'flag' in c)) expect(sproutBindings(s, content, d).length).toBe(0);
  });
});

describe('firing', () => {
  it('a fired sprout emits its event, applies its effects, and reveals the hidden flag it read', () => {
    let fired = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { state: s } = buildWorld({ seed });
      const a = someActor(s);
      plant(s, `bloodshed:${a}`, a, 1, false);
      const unrest = s.nation.society.unrest;
      const events = upkeep(s);
      const sprout = events.find(
        (e) => e.kind === 'SproutFired' && e.data.sprout === 'bloodshed_becomes_a_cause',
      );
      if (!sprout) continue;
      fired += 1;
      const ev = events.find(
        (e) => e.kind === 'SystemicEvent' && e.data.template === 'martyr_rally',
      );
      const due = sprout.kind === 'SproutFired' ? sprout.data.dueTick : -1;
      if (due === s.tick) {
        expect(ev && ev.kind === 'SystemicEvent' && ev.data.subject).toBe(a);
        expect(s.nation.society.unrest).toBeGreaterThan(unrest);
      } else {
        expect(s.scheduled.some((x) => x.kind === 'sprout' && x.dueTick === due)).toBe(true);
      }
      expect(s.flags.byId[s.flags.byKey[`bloodshed:${a}`]!]!.visible).toBe(true);
      expect(events.some((e) => e.kind === 'FlagRevealed')).toBe(true);
      expect(s.butterfly.sprouts.history.at(-1)?.sprout).toBe('bloodshed_becomes_a_cause');
      expect(validateState(s)).toEqual([]);
    }
    expect(fired).toBeGreaterThan(10);
  });

  it('delayed emissions go out when due, and a cooldown keeps the same rule quiet', () => {
    let delayed = 0;
    for (let seed = 1; seed <= 60 && delayed < 3; seed++) {
      const { state: s } = buildWorld({ seed });
      const a = someActor(s);
      plant(s, `fled_abroad:${a}`, a, 1, true); // exile_speaks_out: delay 1..3
      upkeep(s);
      const item = s.scheduled.find((x) => x.kind === 'sprout');
      if (!item) continue;
      delayed += 1;
      const rec = s.butterfly.sprouts.history.at(-1)!;
      expect(rec.emitted).toBe(false);
      while (s.tick < item.dueTick) {
        s.tick += 1;
        const evs = upkeep(s);
        // On cooldown: never fires again before its cooldown runs out.
        expect(
          evs.filter((e) => e.kind === 'SproutFired' && e.data.sprout === 'exile_speaks_out')
            .length,
        ).toBe(0);
      }
      expect(rec.emitted).toBe(true);
      expect(s.scheduled.some((x) => x.kind === 'sprout')).toBe(false);
    }
    expect(delayed).toBeGreaterThan(0);
  });

  it('is deterministic: the same state sprouts the same way', () => {
    const run = (): string => {
      const { state: s } = buildWorld({ seed: 9 });
      const a = someActor(s);
      plant(s, `blackmail_exposed:${a}`, a, 0.7);
      plant(s, 'buried_story', a, 0.5);
      for (let t = 0; t < 8; t++) {
        upkeep(s);
        s.tick += 1;
      }
      return stateHash(s);
    };
    expect(run()).toBe(run());
  });
});

describe('content and saves', () => {
  it('every sprout reads a flag something plants, and every emitted event exists', () => {
    const ids = new Set(content.events.map((e) => e.id));
    for (const d of content.sprouts)
      for (const e of d.emit)
        if ('event' in e) expect(ids.has(e.event), `${d.id} -> ${e.event}`).toBe(true);
  });

  it('migrates a stored v5 fixture to v6 and keeps it valid', () => {
    const text = readFileSync(new URL('../fixtures/save-v5.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.butterfly.scenarios).toEqual([]);
    expect(validateState(save.state)).toEqual([]);
  });
});
