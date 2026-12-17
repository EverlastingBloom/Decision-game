/**
 * Alpha gaps closed (D-123): systems the engine had and the client never showed.
 *
 * - AgendaToggle: put a faction or another party on this cycle's agenda (`SetAgenda`, section 4's
 *   Agenda phase). A focus is attention to them, which keeps their tension meter from counting
 *   you as neglectful (section 17). It costs attention, refunded if you take it off again.
 * - ExpelButton: expel a member of your own party (`Expel`, section 9 fragmentation; also a
 *   counter to a challenger in a leadership spill).
 * - FavorLedger: who owes whom (the desk's ledger, section 18).
 * - FlagsInPlay: the flags you can see, and how strong they still are (section 15).
 *
 * The engine checks every rule; these only send what the player picks and show its answer.
 */
import { useState } from 'preact/hooks';
import type { AgendaItem, Command, FoggedView, TargetRef } from '@mandate/core';
import { content, t } from './session';
import { Empty, humanize, tf } from './ui';
import './ledger.css';

type Send = (c: Command) => void;

const same = (a: TargetRef, b: TargetRef): boolean =>
  a.kind === b.kind && String(a.id) === String(b.id);

/** A name for any id the engine uses in a flag key or a favor. */
function nameOf(v: FoggedView, id: string): string {
  if (id === v.player.actorId || id === 'player') return t('ui.war.you');
  return (
    v.actors.find((a) => a.id === id)?.name ??
    v.parties.find((p) => p.id === id)?.name ??
    v.factions.find((f) => f.id === id)?.name ??
    v.world.nations.find((n) => n.id === id)?.name ??
    (id.startsWith('act:')
      ? id
          .slice(4)
          .split('_')
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
      : humanize(id.replace(/^[a-z]+:/, '')))
  );
}

export function AgendaToggle({
  v,
  target,
  send,
}: {
  v: FoggedView;
  target: TargetRef;
  send: Send;
}) {
  if (!v.agendaOptions.some((o) => same(o, target))) return null;
  const agenda = v.player.agenda;
  const on = agenda.some((a) => a.kind === 'focus' && same(a.target, target));
  const cost = content.tunables.player.agendaAttentionCost;
  const live = v.phase === 'Agenda';
  const next: AgendaItem[] = on
    ? agenda.filter((a) => !(a.kind === 'focus' && same(a.target, target)))
    : [...agenda, { kind: 'focus', target }];
  return (
    <div class="agenda-row">
      <div class="grow">
        <strong>{t('ui.agenda.title')}</strong>
        <span class="note">
          {' '}
          · {t(on ? 'ui.agenda.on' : 'ui.agenda.off')} ·{' '}
          {t('ui.agenda.cost').replace('{n}', String(cost))}
        </span>
        {!live && <p class="note">{t('ui.agenda.rule')}</p>}
      </div>
      <button
        aria-pressed={on}
        disabled={!live}
        onClick={() => send({ t: 'SetAgenda', items: next })}
      >
        {t(on ? 'ui.agenda.remove' : 'ui.agenda.add')}
      </button>
    </div>
  );
}

export function ExpelButton({ v, id, send }: { v: FoggedView; id: string; send: Send }) {
  const [confirm, setConfirm] = useState(false);
  const own = v.actors.find((a) => a.id === v.player.actorId)?.partyId ?? null;
  const a = v.actors.find((x) => x.id === id);
  if (!a || own === null || a.partyId !== own || a.id === v.player.actorId) return null;
  const live = v.phase === 'Agenda' || v.phase === 'Negotiation';
  return (
    <div class="agenda-row">
      <div class="grow">
        <strong>{t('ui.expel.title')}</strong>
        {!live && <p class="note">{t('ui.expel.rule')}</p>}
      </div>
      {confirm ? (
        <>
          <button
            class="primary"
            onClick={() => {
              setConfirm(false);
              send({ t: 'Expel', actor: a.id });
            }}
          >
            {t('ui.expel.yes').replace('{name}', a.name)}
          </button>
          <button onClick={() => setConfirm(false)}>{t('ui.expel.no')}</button>
        </>
      ) : (
        <button disabled={!live} onClick={() => setConfirm(true)}>
          {t('ui.expel.title')}
        </button>
      )}
    </div>
  );
}

export function FavorLedger({ v }: { v: FoggedView }) {
  const rows = [...v.favors].sort(
    (a, b) => (a.dueTick ?? 1e9) - (b.dueTick ?? 1e9) || b.weight - a.weight,
  );
  return (
    <section class="block" aria-label={t('ui.favors.title')}>
      <h3>{t('ui.favors.title')}</h3>
      {rows.length === 0 ? (
        <Empty>{t('ui.favors.none')}</Empty>
      ) : (
        <ul class="plain">
          {rows.map((f, k) => (
            <li key={k}>
              {t('ui.favors.row')
                .replace('{by}', nameOf(v, f.owedBy))
                .replace('{to}', nameOf(v, f.owedTo))
                .replace('{weight}', String(Math.round(f.weight * 10) / 10))}
              {f.dueTick !== null && (
                <span class="note">
                  {' '}
                  · {t('ui.war.due').replace('{n}', String(Math.max(0, f.dueTick - v.tick)))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A flag key reads as its kind, then whoever or whatever it names. */
export function flagLabel(v: FoggedView, key: string): string {
  const kind = key.split(':')[0] ?? key;
  // The subject is the trailing id (a person, party, nation, region, faction, or outlet); what
  // sits between the kind and the subject is a detail, such as the act that was exposed.
  const m = /(?:act|party|nation|region|faction|outlet):[a-z0-9_]+$/.exec(key);
  const subject = m ? m[0] : key.slice(kind.length + 1);
  const middle = key.slice(kind.length + 1, m ? m.index - 1 : kind.length + 1);
  let base = tf(`flag.${kind}`, humanize(kind));
  if (middle) {
    const verb = v.verbs.catalog.find((c) => c.id === middle)?.label;
    base = t('ui.flags.detail')
      .replace('{flag}', base)
      .replace('{detail}', verb ?? humanize(middle));
  }
  return subject
    ? t('ui.flags.about').replace('{flag}', base).replace('{who}', nameOf(v, subject))
    : base;
}

export function FlagsInPlay({ v }: { v: FoggedView }) {
  const flags = [...v.visibleFlags].sort((a, b) => b.strength - a.strength);
  return (
    <section class="block" aria-label={t('ui.flags.title')}>
      <h3>{t('ui.flags.title')}</h3>
      <p class="note">{t('ui.flags.hint')}</p>
      {flags.length === 0 ? (
        <Empty>{t('ui.flags.none')}</Empty>
      ) : (
        <ul class="plain">
          {flags.map((f) => (
            <li key={f.key} class="gauge-row">
              <span>{flagLabel(v, f.key)}</span>
              <div
                class="bar"
                role="img"
                aria-label={`${flagLabel(v, f.key)} ${Math.round(f.strength * 100)}`}
              >
                <span style={{ width: `${Math.round(f.strength * 100)}%` }} />
              </div>
              <span class="mono">{Math.round(f.strength * 100)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
