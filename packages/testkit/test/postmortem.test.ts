/**
 * Section 15 cascade tracker and post-mortem (M6 slice 4), and the full content linter
 * (section 15 test 4: orphan flags, positive-only effects, scenarios without tripwires).
 */
import { describe, expect, it } from 'vitest';
import { lintContent } from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import {
  buildPostMortem,
  plantFlag,
  sproutUpkeep,
  type ActorId,
  type EventId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function data(): ContentData {
  const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = loadContent();
  return JSON.parse(JSON.stringify(rest)) as ContentData;
}

describe('the content linter (section 15, test 4)', () => {
  it('fails on an orphan flag', () => {
    const d = data();
    d.clauses[0]!.effects.push({
      at: 1,
      plantFlag: { key: 'nobody:reads_this', strength: 0.5, visible: false },
      hidden: false,
    });
    expect(lintContent(d).errors.some((e) => e.rule === 'orphan-flag')).toBe(true);
  });

  it('fails on a purely good clause', () => {
    const d = data();
    d.clauses[0]!.losers = [];
    d.clauses[0]!.enforcement.cost = 0;
    expect(lintContent(d).errors.some((e) => e.rule === 'no-free-lunch')).toBe(true);
  });

  it('fails on a catastrophic scenario with no tripwire', () => {
    const d = data();
    const coup = d.scenarios.find((x) => x.id === 'military_coup')!;
    // Tripwires and heralds (M10) are both warnings: strip them all.
    for (const st of Object.values(coup.states)) {
      st.tripwires = [];
      delete st.herald;
    }
    expect(lintContent(d).errors.some((e) => e.rule === 'telegraph')).toBe(true);
  });

  it('passes the shipped content', () => {
    expect(lintContent(data()).errors).toEqual([]);
  });
});

describe('the post-mortem', () => {
  /** A player verb planted a flag; a sprout read it and fired. */
  function causalWorld(): { s: WorldState; ev: EventId } {
    for (let seed = 1; seed <= 60; seed++) {
      const { state: s } = buildWorld({ seed });
      const target = Object.keys(s.actors)
        .sort()
        .find((a) => a !== s.player.actorId) as ActorId;
      const ev = `ev:test:${seed}` as EventId;
      s.verbs.history.push({
        seq: 9999,
        tick: s.tick,
        verb: 'deploy',
        actor: s.player.actorId,
        side: 'player',
        targetKey: `actor:${target}`,
        tags: ['deploy'],
        tier: 'success',
        fallback: false,
        event: ev,
      });
      plantFlag(
        s.flags,
        {
          key: `bloodshed:${target}`,
          subjects: [target],
          strength: 1,
          visible: true,
          ttl: null,
          halfLife: null,
          source: ev,
        },
        s.tick,
        0.5,
      );
      sproutUpkeep(s, content, null, null);
      if (s.butterfly.sprouts.history.some((r) => r.sprout === 'bloodshed_becomes_a_cause'))
        return { s, ev };
    }
    throw new Error('the sprout never fired');
  }

  it('traces a fired sprout back to the player verb that planted its flag', () => {
    const { s, ev } = causalWorld();
    const pm = buildPostMortem(s, content);
    const top = pm.pivotal[0]!;
    expect(top.kind).toBe('verb');
    expect(top.ref).toBe(ev);
    expect(top.label).toContain('deploy');
    expect(top.contribution).toBeGreaterThan(0.3);
    expect(top.via[0]).toContain('bloodshed_becomes_a_cause');
    expect(top.alternatives.length).toBeGreaterThan(0);
  });

  it('the view carries the post-mortem only once the run has ended', () => {
    const engine = testEngine({ shocks: false });
    const { s } = causalWorld();
    expect(engine.view(s, 'player').postMortem).toBeNull();
    s.gameOver = { tick: s.tick, cause: 'coup', terminalEvent: null };
    s.phase = 'GameOver';
    const pm = engine.view(s, 'player').postMortem!;
    expect(pm.ended).toBe(true);
    expect(pm.cause).toBe('coup');
    expect(pm.pivotal.length).toBeGreaterThan(0);
  });
});
