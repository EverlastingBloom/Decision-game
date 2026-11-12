/**
 * Coalition and bargaining panels (M5, section 9). Placeholder UI: reads the FoggedView, sends
 * Commands. No numbers the player could not know: trust is a word, red lines may be "?".
 */
import { useState } from 'preact/hooks';
import type { Command, FoggedView, NegotiationId, PartyId } from '@mandate/core';
import { t, type SessionSnapshot } from './session';

function partyName(v: FoggedView, id: string): string {
  return v.parties.find((p) => p.id === id)?.short ?? id;
}

export function CoalitionPanel({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const c = v.coalitionDetail;
  return (
    <section class="panel" aria-label={t('coalition.panel')}>
      <h3>{t('coalition.panel')}</h3>
      <table>
        <thead>
          <tr>
            <th>{t('coalition.party')}</th>
            <th>{t('coalition.seats')}</th>
            <th>{t('coalition.power')}</th>
            <th>{t('coalition.redLines')}</th>
          </tr>
        </thead>
        <tbody>
          {v.parties.map((p) => (
            <tr key={p.id}>
              <td>
                {p.short}
                {p.inGovernment ? ' *' : ''}
              </td>
              <td>{p.seats}</td>
              <td>{Math.round((c.power[p.id] ?? 0) * 100)}%</td>
              <td>
                {p.redLines.length === 0
                  ? '-'
                  : p.redLines
                      .map((r) =>
                        r.party ? `${t(r.labelKey)} ${partyName(v, r.party)}` : t(r.labelKey),
                      )
                      .join('; ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {c.partners.length === 0 ? (
        <p class="note">{t('coalition.alone')}</p>
      ) : (
        <ul>
          {c.partners.map((p) => (
            <li key={p.party}>
              {partyName(v, p.party)}: {t(`ladder.${p.ladder}`)}, {t(`trust.band.${p.trustBand}`)}
            </li>
          ))}
        </ul>
      )}
      {c.clauses.length > 0 && (
        <>
          <h4>{t('coalition.clauses')}</h4>
          <ul>
            {c.clauses.map((cl) => (
              <li key={cl.id}>
                {partyName(v, cl.owner)}: {t(cl.text)} ({t(`clause.status.${cl.status}`)}
                {cl.visible ? '' : `, ${t('talks.secret')}`})
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function TalksPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const open = v.negotiations.find((n) => n.status === 'open');
  const mine = v.parties.find((p) => p.leader === v.player.actorId)?.id;
  const others = v.parties.filter((p) => p.id !== mine && p.seats > 0);
  const [withParty, setWith] = useState(others[0]?.id ?? '');
  const [issue, setIssue] = useState('');
  const [position, setPosition] = useState('0');
  const [to, setTo] = useState('');
  const [secret, setSecret] = useState(false);

  if (!open) {
    return (
      <section class="panel" aria-label={t('talks.panel')}>
        <h3>{t('talks.panel')}</h3>
        {v.formation && (
          <>
            <p>
              {t('formation.panel')} ({t('formation.deadline')} {v.formation.deadline})
            </p>
            <ul>
              {v.formation.options.map((set) => (
                <li key={set.join(',')}>
                  {set.map((p) => partyName(v, p)).join(' + ')}{' '}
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
              ))}
            </ul>
          </>
        )}
        <label>
          {t('talks.with')}{' '}
          <select
            value={withParty}
            onChange={(e) => setWith((e.target as HTMLSelectElement).value)}
          >
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.short}
              </option>
            ))}
          </select>
        </label>{' '}
        <button
          onClick={() =>
            withParty &&
            send({ t: 'OpenNegotiation', parties: [withParty as PartyId], purpose: 'deal' })
          }
        >
          {t('talks.open')}
        </button>{' '}
        {v.coalitionDetail.canCourt && (
          <button
            onClick={() =>
              withParty &&
              send({ t: 'OpenNegotiation', parties: [withParty as PartyId], purpose: 'formation' })
            }
          >
            {t('talks.invite')}
          </button>
        )}
      </section>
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
  return (
    <section class="panel" aria-label={t('talks.panel')}>
      <h3>
        {t('talks.panel')} ({t('talks.round')} {open.round}/{open.rounds})
      </h3>
      <ul>
        {open.parties.map((p) => {
          const w = open.lastWord[p];
          return (
            <li key={p}>
              {partyName(v, p)}: {w ? t(`move.${w.move}`) : '-'}
              {w?.issue ? ` (${w.issue.split(':').pop()} ${String(w.position)})` : ''}
              {open.accepted.includes(p) ? ` [${t('move.Accept')}]` : ''}{' '}
              {w && (w.move === 'Counter' || w.move === 'Package') && (
                <button
                  onClick={() =>
                    send({ t: 'Negotiate', session, offer: { t: 'Accept', from: p as PartyId } })
                  }
                >
                  {t('talks.accept')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <label>
        {t('talks.issue')}{' '}
        <select value={curIssue} onChange={(e) => setIssue((e.target as HTMLSelectElement).value)}>
          {open.issues.map((i) => (
            <option key={i.id} value={i.id}>
              {i.kind}: {i.subject.replace(/^office:/, '')}
            </option>
          ))}
        </select>
      </label>{' '}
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
      )}{' '}
      <label>
        {t('talks.to')}{' '}
        <select value={to} onChange={(e) => setTo((e.target as HTMLSelectElement).value)}>
          <option value="">{t('talks.everyone')}</option>
          {open.parties.map((p) => (
            <option key={p} value={p}>
              {partyName(v, p)}
            </option>
          ))}
        </select>
      </label>{' '}
      {to && (
        <label>
          <input
            type="checkbox"
            checked={secret}
            onChange={(e) => setSecret((e.target as HTMLInputElement).checked)}
          />{' '}
          {t('talks.secret')}
        </label>
      )}{' '}
      <button onClick={offer}>{t('talks.offer')}</button>{' '}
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
      )}{' '}
      <button onClick={() => send({ t: 'Negotiate', session, offer: { t: 'WalkAway' } })}>
        {t('talks.walk')}
      </button>
    </section>
  );
}
