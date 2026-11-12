/**
 * Negotiation scene (M5, section 9): pick who to talk to, form a government, and work the
 * bargaining table (what each side last said, what is on the table, make an offer). Reads the
 * FoggedView, sends Commands. Trust is a word, never a number; red lines may be unknown.
 */
import { useState } from 'preact/hooks';
import type { Command, FoggedView, NegotiationId, PartyId } from '@mandate/core';
import { t, type SessionSnapshot } from './session';
import { humanize, officeName, PartyDot, partyColours, tf } from './ui';

function partyShort(v: FoggedView, id: string): string {
  return v.parties.find((p) => p.id === id)?.short ?? id;
}
function partyName(v: FoggedView, id: string): string {
  return v.parties.find((p) => p.id === id)?.name ?? id;
}
function issueLabel(kind: string, subject: string): string {
  return `${tf(`issue.kind.${kind}`, humanize(kind))}: ${officeName(subject)}`;
}

function PartyPicker({
  v,
  value,
  onPick,
}: {
  v: FoggedView;
  value: string;
  onPick: (id: string) => void;
}) {
  const colours = partyColours(v);
  const mine = v.parties.find((p) => p.leader === v.player.actorId)?.id;
  const others = v.parties.filter((p) => p.id !== mine && p.seats > 0);
  return (
    <div class="pick-grid" role="group" aria-label={t('talks.with')}>
      {others.map((p) => {
        const partner = v.coalitionDetail.partners.find((x) => x.party === p.id);
        return (
          <button
            key={p.id}
            class="pick"
            aria-pressed={value === p.id}
            onClick={() => onPick(p.id)}
          >
            <span class="pick-title">
              <PartyDot colour={colours[p.id] ?? '#999'} /> {p.name}
            </span>
            <span class="pick-sub">
              {p.seats} {t('ui.desk.seats')} · {p.inGovernment ? t('ui.gov') : t('ui.opp')}
              {partner ? ` · ${t(`trust.band.${partner.trustBand}`)}` : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TalksPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const colours = partyColours(v);
  const open = v.negotiations.find((n) => n.status === 'open');
  const mine = v.parties.find((p) => p.leader === v.player.actorId)?.id;
  const first = v.parties.find((p) => p.id !== mine && p.seats > 0)?.id ?? '';
  const [withParty, setWith] = useState(first);
  const [issue, setIssue] = useState('');
  const [position, setPosition] = useState('0');
  const [to, setTo] = useState('');
  const [secret, setSecret] = useState(false);

  if (!open) {
    const closed = v.negotiations
      .filter((n) => n.status !== 'open')
      .slice(-4)
      .reverse();
    return (
      <>
        {v.formation && (
          <section class="block crisis" aria-label={t('formation.panel')}>
            <h3>{t('formation.panel')}</h3>
            <p class="note">
              {t('formation.deadline')}: {t('ui.cycle')} {v.formation.deadline}
            </p>
            <ul class="plain">
              {v.formation.options.map((set) => {
                const seats = set.reduce(
                  (n, id) => n + (v.parties.find((p) => p.id === id)?.seats ?? 0),
                  0,
                );
                return (
                  <li key={set.join(',')} class="row option-row">
                    <span class="grow">
                      {set.map((id) => (
                        <span key={id} class="inline-party">
                          <PartyDot colour={colours[id] ?? '#999'} />
                          {partyShort(v, id)}
                        </span>
                      ))}
                    </span>
                    <span class="mono">
                      {seats}/{v.legislature.size}
                    </span>
                    <button
                      onClick={() =>
                        send({
                          t: 'OpenNegotiation',
                          parties: set.filter((p) => p !== mine) as PartyId[],
                          purpose: 'formation',
                        })
                      }
                    >
                      {t('formation.start')}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <section class="block" aria-label={t('talks.panel')}>
          <h3>{t('ui.talks.start')}</h3>
          <p class="lede">{t('ui.talks.pick')}</p>
          <PartyPicker v={v} value={withParty} onPick={setWith} />
          <div class="actions-row">
            <button
              class="primary"
              disabled={!withParty}
              onClick={() =>
                withParty &&
                send({ t: 'OpenNegotiation', parties: [withParty as PartyId], purpose: 'deal' })
              }
            >
              {t('talks.open')}
            </button>
            {v.coalitionDetail.canCourt && (
              <button
                disabled={!withParty}
                onClick={() =>
                  withParty &&
                  send({
                    t: 'OpenNegotiation',
                    parties: [withParty as PartyId],
                    purpose: 'formation',
                  })
                }
              >
                {t('talks.invite')}
              </button>
            )}
          </div>
        </section>
        {closed.length > 0 && (
          <section class="block" aria-label={t('ui.talks.past')}>
            <h3>{t('ui.talks.past')}</h3>
            <ul class="plain">
              {closed.map((n) => (
                <li key={n.id} class="row">
                  <span class="grow">
                    {n.parties.map((p) => partyShort(v, p)).join(', ')} ·{' '}
                    {tf(`purpose.${n.purpose}`, humanize(n.purpose))}
                  </span>
                  <span class="tag">{tf(`talks.status.${n.status}`, humanize(n.status))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  }

  const session = open.id as NegotiationId;
  const curIssue = issue || open.issues[0]?.id || '';
  const issueDef = open.issues.find((i) => i.id === curIssue);
  const offer = (): void => {
    const pos = issueDef?.kind === 'portfolio' ? position : Number(position);
    send({
      t: 'Negotiate',
      session,
      offer: {
        issue: curIssue,
        position: pos,
        ...(to ? { to: to as PartyId, secret } : {}),
      },
    });
  };
  const tabled = Object.entries(open.offers);
  return (
    <>
      <section class="block" aria-label={t('talks.panel')}>
        <header class="block-head">
          <h3>
            {t('talks.panel')} · {tf(`purpose.${open.purpose}`, humanize(open.purpose))}
          </h3>
          <span class="rounds" aria-label={`${t('talks.round')} ${open.round}/${open.rounds}`}>
            {Array.from({ length: open.rounds }, (_, i) => (
              <span key={i} class={`pip${i < open.round ? ' full' : ''}`} />
            ))}
            <span class="note">
              {' '}
              {t('talks.round')} {open.round}/{open.rounds}
            </span>
          </span>
        </header>
        <div class="sides">
          {open.parties.map((p) => {
            const w = open.lastWord[p];
            const agreed = open.accepted.includes(p);
            return (
              <article
                key={p}
                class="side"
                style={{ '--party': colours[p] ?? '#999' } as Record<string, string>}
              >
                <header>
                  <span class="party-tag">{partyShort(v, p)}</span>
                  <strong>{partyName(v, p)}</strong>
                  {agreed && <span class="tag strong">{t('move.Accept')}</span>}
                </header>
                <p class="bubble">
                  {w ? t(`move.${w.move}`) : t('ui.talks.silent')}
                  {w?.issue && (
                    <>
                      {' '}
                      <span class="note">
                        ({humanize(w.issue)}: {String(w.position)})
                      </span>
                    </>
                  )}
                </p>
                {w && (w.move === 'Counter' || w.move === 'Package') && (
                  <button
                    onClick={() =>
                      send({ t: 'Negotiate', session, offer: { t: 'Accept', from: p as PartyId } })
                    }
                  >
                    {t('talks.accept')}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
      {tabled.length > 0 && (
        <section class="block" aria-label={t('ui.talks.table')}>
          <h3>{t('ui.talks.table')}</h3>
          <table class="grid-table">
            <thead>
              <tr>
                <th>{t('talks.issue')}</th>
                {tabled.map(([p]) => (
                  <th key={p}>{partyShort(v, p)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {open.issues.map((i) => (
                <tr key={i.id}>
                  <td>{issueLabel(i.kind, i.subject)}</td>
                  {tabled.map(([p, o]) => (
                    <td key={p} class="mono">
                      {o[i.id] === undefined
                        ? '–'
                        : i.kind === 'portfolio'
                          ? partyShort(v, String(o[i.id]))
                          : String(o[i.id])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section class="block" aria-label={t('ui.talks.yourMove')}>
        <h3>{t('ui.talks.yourMove')}</h3>
        <div class="form-grid">
          <label class="field">
            <span>{t('talks.issue')}</span>
            <select
              value={curIssue}
              onChange={(e) => setIssue((e.target as HTMLSelectElement).value)}
            >
              {open.issues.map((i) => (
                <option key={i.id} value={i.id}>
                  {issueLabel(i.kind, i.subject)}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>{t('ui.talks.position')}</span>
            {issueDef?.kind === 'portfolio' ? (
              <select
                value={position}
                onChange={(e) => setPosition((e.target as HTMLSelectElement).value)}
              >
                {[mine ?? '', ...open.parties].map((p) => (
                  <option key={p} value={p}>
                    {partyName(v, p)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                value={position}
                onInput={(e) => setPosition((e.target as HTMLInputElement).value)}
              />
            )}
            {issueDef?.kind !== 'portfolio' && tabled.length > 0 && (
              <span class="note">{t('ui.talks.positionHint')}</span>
            )}
          </label>
          <label class="field">
            <span>{t('talks.to')}</span>
            <select value={to} onChange={(e) => setTo((e.target as HTMLSelectElement).value)}>
              <option value="">{t('talks.everyone')}</option>
              {open.parties.map((p) => (
                <option key={p} value={p}>
                  {partyName(v, p)}
                </option>
              ))}
            </select>
          </label>
          {to && (
            <label class="check">
              <input
                type="checkbox"
                checked={secret}
                onChange={(e) => setSecret((e.target as HTMLInputElement).checked)}
              />
              {t('ui.talks.secret')}
            </label>
          )}
        </div>
        <div class="actions-row">
          <button class="primary" onClick={offer}>
            {t('talks.offer')}
          </button>
          {to && (
            <button
              onClick={() =>
                send({
                  t: 'Negotiate',
                  session,
                  offer: { t: 'Bluff', claim: 'options', to: to as PartyId },
                })
              }
            >
              {t('talks.bluff')}
            </button>
          )}
          <button onClick={() => send({ t: 'Negotiate', session, offer: { t: 'WalkAway' } })}>
            {t('talks.walk')}
          </button>
        </div>
      </section>
    </>
  );
}
