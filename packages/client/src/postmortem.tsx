/**
 * The Post-Mortem screen (section 17), M9 slice 6. After every run end: how it ended, the
 * timeline, the pivotal choices with what else you could have done, the habits that killed you
 * (who learned them, which counters answered), what you did not know (the true odds at each
 * choice, how close each crisis was that cycle, planted intel, hidden goals, the baits set for
 * you), and the knowledge this run unlocked. The main learning engine: it explains, it does not
 * grade (no choice is called good or bad).
 */
import type { FoggedView } from '@mandate/core';
import type { SessionSnapshot } from './session';
import { t } from './session';
import { useDialog } from './dialog';
import { flagLabel } from './ledger';
import { noteText } from './notebook';
import { humanize, targetKeyName, tf } from './ui';

type PM = NonNullable<FoggedView['postMortem']>;

/** A step of a crisis in words. */
const stepName = (state: string): string => tf(`scenario.state.${state}`, humanize(state));
const pctText = (p: number | null): string => (p === null ? '?' : `${Math.round(p * 100)}%`);

function Pivotal({ pm, v }: { pm: PM; v: FoggedView }) {
  return (
    <section class="pm-section" aria-label={t('postmortem.pivotal')}>
      <h3>{t('postmortem.pivotal')}</h3>
      {pm.pivotal.length === 0 ? (
        <p class="note">{t('postmortem.noPivotal')}</p>
      ) : (
        <ol class="pivotal">
          {pm.pivotal.map((c) => {
            const at = pm.unknowns.atChoices.find((a) => a.ref === c.ref);
            return (
              <li key={c.ref}>
                <p>
                  <strong>{c.kind === 'event' ? flagLabel(v, c.ref) : c.label}</strong>{' '}
                  <span class="note">
                    · {t('ui.cycle')} {c.tick}
                  </span>
                </p>
                <div
                  class="bar"
                  aria-label={`${t('postmortem.contribution')} ${c.contribution.toFixed(2)}`}
                >
                  <span style={{ width: `${Math.min(100, Math.round(c.contribution * 100))}%` }} />
                </div>
                {c.via.length > 0 && (
                  <p class="note">
                    {t('postmortem.via')} {c.via.join('; ')}
                  </p>
                )}
                {at && (
                  <div class="pm-truth">
                    {at.p !== null && (
                      <p>
                        {t('postmortem.trueOdds')} <strong class="mono">{pctText(at.p)}</strong>
                      </p>
                    )}
                    {at.scenarios.map((sc) => (
                      <p key={sc.def}>
                        {t(`scenario.${sc.def}`)} ({stepName(sc.state)}):{' '}
                        {sc.next.length === 0
                          ? t('postmortem.stuck')
                          : sc.next.map((n) => `${stepName(n.to)} ${pctText(n.p)}`).join(', ')}
                      </p>
                    ))}
                  </div>
                )}
                <p class="note">
                  {t('postmortem.instead')}{' '}
                  {c.alternatives
                    .map((id) => v.verbs.catalog.find((x) => x.id === id)?.label ?? humanize(id))
                    .join(', ')}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Habits({ pm, v }: { pm: PM; v: FoggedView }) {
  return (
    <section class="pm-section" aria-label={t('postmortem.habits')}>
      <h3>{t('postmortem.habits')}</h3>
      {pm.habits.length === 0 ? (
        <p class="note">{t('postmortem.noHabits')}</p>
      ) : (
        <ul class="plain">
          {pm.habits.map((h) => (
            <li key={h.axis}>
              <strong>{t(`habit.${h.axis}.${h.truth >= 0 ? 'high' : 'low'}`)}</strong>{' '}
              <span class="note">({t(`habit.${h.axis}`)})</span>
              {h.learnedBy.length > 0 && (
                <p class="note">
                  {t('postmortem.learnedBy')}{' '}
                  {h.learnedBy
                    .map(
                      (o) => `${observerName(v, o.observer)} (${t('ui.cycle')} ${o.lastSeenTick})`,
                    )
                    .join(', ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {pm.counters.length > 0 && (
        <>
          <h4>{t('postmortem.counters')}</h4>
          <ul class="plain">
            {pm.counters.map((c) => (
              <li key={c.id}>
                <strong>{c.label}</strong>{' '}
                <span class="note">
                  · {t('postmortem.since')} {c.firstTick} · {c.fired}×
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** An observer key as a name the player recognises. */
function observerName(v: FoggedView, key: string): string {
  if (key === 'public') return t('ui.reputation.public');
  if (key === 'market') return t('ui.reputation.market');
  const kind = key.slice(0, key.indexOf(':'));
  if (['actor', 'party', 'faction', 'nation'].includes(kind))
    return targetKeyName(v, `${kind}:${key.slice(key.indexOf(':') + 1)}`);
  return tf(key, humanize(key));
}

/** A claim subject (a bare id) as a name: a person, party, faction, or the nation. */
function subjectName(v: FoggedView, id: string): string {
  return (
    v.actors.find((a) => a.id === id)?.name ??
    v.parties.find((p) => p.id === id)?.name ??
    v.factions.find((f) => f.id === id)?.name ??
    (id === String(v.nation.id) ? v.nation.name : humanize(id))
  );
}

function Unknowns({ pm, v }: { pm: PM; v: FoggedView }) {
  const U = pm.unknowns;
  return (
    <section class="pm-section" aria-label={t('postmortem.unknowns')}>
      <h3>{t('postmortem.unknowns')}</h3>
      {U.plantedIntel.length > 0 && (
        <>
          <h4>{t('postmortem.planted')}</h4>
          <ul class="plain">
            {U.plantedIntel.map((r) => (
              <li key={r.id}>
                {tf(`intel.topic.${r.topic}`, humanize(r.topic))}: {subjectName(v, r.subject)}{' '}
                <span class="note">
                  · {r.verified ? t('postmortem.youChecked') : t('postmortem.youDidNotCheck')}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {U.secretGoals.length > 0 && (
        <>
          <h4>{t('postmortem.secretGoals')}</h4>
          <ul class="plain">
            {U.secretGoals.map((g) => (
              <li key={`${g.actor}|${g.goal}`}>
                <strong>{g.name}</strong>: {tf(`goal.${g.goal}`, humanize(g.goal))}
              </li>
            ))}
          </ul>
        </>
      )}
      {U.baits.length > 0 && (
        <>
          <h4>{t('postmortem.baits')}</h4>
          <ul class="plain">
            {U.baits.map((b) => (
              <li key={`${b.id}|${b.tick}`}>
                {b.label}{' '}
                <span class="note">
                  · {t('ui.cycle')} {b.tick} ·{' '}
                  {b.taken === true
                    ? t('postmortem.baitTaken')
                    : b.taken === false
                      ? t('postmortem.baitLeft')
                      : t('postmortem.baitOpen')}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {U.plantedIntel.length === 0 && U.secretGoals.length === 0 && U.baits.length === 0 && (
        <p class="note">{t('postmortem.noUnknowns')}</p>
      )}
    </section>
  );
}

function Timeline({ pm, v }: { pm: PM; v: FoggedView }) {
  return (
    <section class="pm-section" aria-label={t('postmortem.timeline')}>
      <h3>{t('postmortem.timeline')}</h3>
      <ol class="pm-timeline">
        {pm.timeline.map((e, i) => (
          <li key={i} class={`pm-ev ${e.kind} dom-${e.domain}`}>
            <span class="mono note">{e.tick}</span>{' '}
            {e.kind === 'event'
              ? tf(`event.${e.label}`, humanize(e.label))
              : e.kind === 'scenario'
                ? scenarioStep(e.label)
                : choiceName(pm, v, e.label)}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A choice of the timeline; one that is only a flag is named as the Notebook names flags. */
function choiceName(pm: PM, v: FoggedView, text: string): string {
  const flag = pm.pivotal.find((c) => c.kind === 'event' && c.label === text);
  return flag ? flagLabel(v, flag.ref) : text;
}

function scenarioStep(label: string): string {
  const [def = '', state = ''] = label.split(': ');
  return `${tf(`scenario.${def}`, humanize(def))}: ${stepName(state)}`;
}

export function PostMortemScreen({
  snap,
  onNewRun,
}: {
  snap: SessionSnapshot;
  onNewRun: () => void;
}) {
  const v = snap.view;
  const pm = v.postMortem;
  const ref = useDialog<HTMLDivElement>();
  if (!pm) return null;
  const runs = v.carryOver?.runsCompleted ?? 0;
  return (
    <div
      ref={ref}
      class="overlay menu-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('postmortem.panel')}
    >
      <div class="overlay-card wide postmortem-screen">
        {/* the top, not the button at the end: a reader starts here */}
        <h2 tabIndex={-1} data-first-focus>
          {t('ui.gameover.title')}
        </h2>
        <p class="lede">
          {t(`gameover.${pm.cause ?? 'other'}`)}{' '}
          <span class="note">
            · {t('ui.cycle')} {pm.tick}
          </span>
        </p>
        <div class="pm-grid">
          <Pivotal pm={pm} v={v} />
          <Habits pm={pm} v={v} />
          <Unknowns pm={pm} v={v} />
          <Timeline pm={pm} v={v} />
        </div>
        <section class="pm-section" aria-label={t('postmortem.learned')}>
          <h3>{t('postmortem.learned')}</h3>
          {pm.knowledgeUnlocked.length === 0 ? (
            <p class="note">{t('postmortem.learnedNothing')}</p>
          ) : (
            <p>{pm.knowledgeUnlocked.map((k) => noteText(v, k.id)).join(', ')}</p>
          )}
          <p class="note">{t('postmortem.legend').replace('{n}', String(runs))}</p>
        </section>
        <div class="pm-actions">
          <button class="primary" onClick={onNewRun}>
            {t('postmortem.newRun')}
          </button>
        </div>
      </div>
    </div>
  );
}
