/**
 * Rivals with theory of mind, and Out of Character moves (section 16), M9 slice 3.
 *
 * - An observer that has seen you act in a situation (at least `minSamples` weighted acts there)
 *   predicts with P(a | c) from its own pattern memory. A move it gave under `outOfCharacter`
 *   (10%) surprises it.
 * - A counter whose every qualifying observer is surprised misfires: its A_adapt terms drop out
 *   of the check, the player gets a labelled surprise bonus instead, and when the check resolves
 *   each of those observers plants `rival_misread` and loses confidence in its read of you.
 * - Key rivals (opposition leaders) prepare for the move they expect: when your most frequent
 *   act in the current situation makes up at least `predictMin` of what they have seen, their
 *   answering verbs get a utility bonus (channel 2, capped with the counters).
 * - Breaking your own established habit (judged from the true pattern memory, the Habit Meter's
 *   source) costs a little: `unpracticed` points on the check. The same test gives the client its
 *   Out of Character tag.
 *
 * Smoothed probabilities over K action classes stay small (with K = 42 a habit repeated every
 * cycle peaks near 0.2), so "expects" and "established habit" use the share of observed acts;
 * "surprised" uses the smoothed P(a | c) < 10% exactly as the spec states.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { plantFlag } from '../flags';
import { roundTo } from '../math';
import type { ActorId, PartyId } from '../state/ids';
import type { DossierView, FlagSubject, SequenceModel, WorldState } from '../state/types';
import { actionClassOf, dialOf, predict, PUBLIC_KEY, situationOf } from './index';
import { noteFired } from './counters';

/** What a pattern memory says about one situation. */
export interface Read {
  /** Weighted acts seen in this situation. */
  samples: number;
  /** The most frequent action class seen, and its share of the acts. */
  top: string | null;
  topShare: number;
}

export function readSituation(seq: SequenceModel, situation: string): Read {
  const row = seq.counts[situation] ?? {};
  let samples = 0;
  let top: string | null = null;
  let topN = 0;
  for (const a of Object.keys(row).sort()) {
    const n = row[a] ?? 0;
    samples += n;
    if (n > topN) {
      topN = n;
      top = a;
    }
  }
  return { samples, top, topShare: samples > 0 ? topN / samples : 0 };
}

function viewAt(s: WorldState, key: string): DossierView | undefined {
  return key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
}

/** Would this observer be surprised by `action` in `situation`? (section 16 test 5) */
export function surprises(
  s: WorldState,
  content: ContentBundle,
  key: string,
  situation: string,
  action: string,
): boolean {
  const v = viewAt(s, key);
  if (!v) return false;
  const R = content.dossier.rivals;
  if (readSituation(v.sequences, situation).samples < R.minSamples) return false;
  return predict(content, v.sequences, situation, action) < R.outOfCharacter;
}

/**
 * Out of Character against your own record: you have an established habit in this situation
 * (enough acts, one class dominant) and the act is one you almost never do here. Returns the test
 * for the current situation, or null when you have no habit in it; ask once for many acts.
 */
export function characterTest(
  s: WorldState,
  content: ContentBundle,
): ((verb: string, targetKind: string) => boolean) | null {
  const R = content.dossier.rivals;
  const situation = situationOf(s, content);
  const seq = s.dossier.truthSequences;
  const read = readSituation(seq, situation);
  if (read.samples < R.minSamples || read.topShare < R.predictMin) return null;
  return (verb, targetKind) => {
    const action = actionClassOf(content, verb, targetKind);
    return action !== read.top && predict(content, seq, situation, action) < R.outOfCharacter;
  };
}

/** `characterTest` for one act. */
export function outOfCharacter(
  s: WorldState,
  content: ContentBundle,
  verb: string,
  targetKind: string,
): boolean {
  return characterTest(s, content)?.(verb, targetKind) ?? false;
}

/** Opposition party leaders still in play: the rivals who model you (section 16). */
export function keyRivals(s: WorldState): ActorId[] {
  const mine = s.actors[s.player.actorId]?.partyId ?? null;
  const out: ActorId[] = [];
  for (const pid of Object.keys(s.parties).sort() as PartyId[]) {
    const p = s.parties[pid];
    if (!p || pid === mine || p.inGovernment) continue;
    const a = s.actors[p.leader];
    if (a && a.alive && a.status === 'active') out.push(p.leader);
  }
  return out;
}

/** The move a key rival expects from you now, from its own view (or its party's). */
export function rivalExpectation(
  s: WorldState,
  content: ContentBundle,
  rival: ActorId,
): { action: string; share: number } | null {
  if (!keyRivals(s).includes(rival)) return null;
  const R = content.dossier.rivals;
  const situation = situationOf(s, content);
  const party = s.actors[rival]?.partyId ?? null;
  for (const key of [`actor:${rival}`, ...(party ? [`party:${party}`] : [])]) {
    const v = s.dossier.views[key];
    if (!v) continue;
    const read = readSituation(v.sequences, situation);
    if (read.samples < R.minSamples || read.top === null) continue;
    return read.topShare >= R.predictMin ? { action: read.top, share: read.topShare } : null;
  }
  return null;
}

/** Verbs a key rival would answer its expectation with (sorted, with their target rule). */
export function rivalAnswers(
  s: WorldState,
  content: ContentBundle,
  rival: ActorId,
): { verb: string; target: 'player' | 'any' }[] {
  if (dialOf(s, content) <= 0) return [];
  const exp = rivalExpectation(s, content, rival);
  if (!exp) return [];
  const category = exp.action.split(':')[0];
  const out: { verb: string; target: 'player' | 'any' }[] = [];
  for (const a of content.dossier.rivals.answers)
    if (a.category === category) for (const verb of a.verbs) out.push({ verb, target: a.target });
  return out.sort((x, y) => (x.verb < y.verb ? -1 : x.verb > y.verb ? 1 : 0));
}

function subjectsOf(s: WorldState, key: string): FlagSubject[] {
  const [kind, ...rest] = key.split(':');
  const id = rest.join(':');
  if (kind === 'actor' && s.actors[id as ActorId]) return [id as FlagSubject];
  if ((kind === 'party' || kind === 'faction' || kind === 'nation') && id)
    return [id as FlagSubject];
  return [];
}

/**
 * After a check resolves: every counter that misfired on it (a `surprise:<counter>` term)
 * leaves its observers misreading you: `rival_misread:<observer>` is planted and the view keeps
 * only `misreadKeep` of its confidence on every axis.
 */
export function misreadAfterCheck(
  s: WorldState,
  content: ContentBundle,
  checkId: string,
  modifiers: readonly { source: string; value: number }[],
): string[] {
  const R = content.dossier.rivals;
  const misread: string[] = [];
  for (const m of modifiers) {
    if (!m.source.startsWith('surprise:')) continue;
    const counter = m.source.slice('surprise:'.length);
    const on = s.dossier.counters.active[counter];
    noteFired(s, content, {
      tick: s.tick,
      counter,
      channel: 'misfire',
      detail: checkId,
      value: m.value,
    });
    for (const key of on?.observers ?? []) {
      if (misread.includes(key)) continue;
      misread.push(key);
      const v = viewAt(s, key);
      if (v)
        for (const cell of Object.values(v.axes))
          cell.confidence = roundTo(cell.confidence * R.misreadKeep, 4);
      plantFlag(
        s.flags,
        {
          key: `rival_misread:${key}`,
          subjects: subjectsOf(s, key),
          strength: 1,
          visible: false,
          ttl: R.misreadTtl,
          halfLife: null,
          source: null,
          data: { counter },
        },
        s.tick,
        content.tunables.flags.replantGain,
      );
    }
  }
  return misread;
}
