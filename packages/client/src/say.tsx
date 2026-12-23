/**
 * What a screen reader hears of the game moving on (section 18, D-148): the phase, how your
 * actions went, and what now waits for you, in the order they happen. It says only what the
 * screen shows, so the fog holds.
 */
import type { FoggedView } from '@mandate/core';
import { fillText } from '@mandate/core';
import { t } from './session';
import { humanize, targetName, tf } from './ui';

/** The lines between two views of a run, oldest first. */
export function announcements(before: FoggedView, after: FoggedView): string[] {
  const out: string[] = [];
  const last = Math.max(-1, ...before.verbs.recent.map((r) => r.seq));
  for (const r of after.verbs.recent)
    if (r.seq > last)
      out.push(
        fillText(t('ui.say.outcome'), {
          verb: tf(`verb.${r.verb}.label`, humanize(r.verb)),
          target: targetName(after, r.target),
          outcome: tf(`tier.${r.tier}`, humanize(r.tier)),
        }),
      );
  if (after.phase !== before.phase || after.tick !== before.tick)
    out.push(
      after.phase === 'GameOver'
        ? t(`gameover.${after.postMortem?.cause ?? 'other'}`)
        : fillText(t('ui.say.phase'), {
            cycle: after.cycleInTerm,
            phase: t(`phase.${after.phase}`),
            what: tf(`phase.${after.phase}.now`, ''),
          }),
    );
  const known = new Set(before.pendingDecisions.map((d) => d.id));
  for (const d of after.pendingDecisions)
    if (!known.has(d.id)) out.push(fillText(t('ui.say.decision'), { what: t(d.promptKey) }));
  return out;
}

/** The one polite live region. `n` makes the same words count as new. */
export function Announcer({ said }: { said: { lines: string[]; n: number } }) {
  return (
    <div class="sr-only" role="log" aria-live="polite" aria-label={t('ui.say.region')}>
      {said.lines.map((line, i) => (
        <p key={`${said.n}:${i}`}>{line}</p>
      ))}
    </div>
  );
}
