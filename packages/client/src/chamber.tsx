/**
 * The chamber (section 8 and 18): the hemicycle with one dot per member, a party roster, the
 * motions with the whip count as the player sees it, the last vote, and the coalition's
 * standing. Display only; whip states are drawn as patterns, not good/bad colours.
 */
import { useContext, useState } from 'preact/hooks';
import type { FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { t, tn, type SessionSnapshot } from './session';
import { useAsText } from './settings';
import { PartySeats } from './textview';
import { Empty, Hemicycle, humanize, refFor, seatGroups } from './ui';
import { PartyDot, PartyTag, partyProps, partyStyles } from './party';

const WHIP = ['yes', 'leanYes', 'undecided', 'leanNo', 'no', 'unknown'] as const;

function partyShort(v: FoggedView, id: string): string {
  return v.parties.find((p) => p.id === id)?.short ?? id;
}

/** The hemicycle with its legend; hovering a party (dot or legend) highlights its members. */
export function Chamber({ snap, compact }: { snap: SessionSnapshot; compact?: boolean }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const L = v.legislature;
  const asText = useAsText();
  const looks = partyStyles(v);
  const groups = seatGroups(v, looks);
  const [focus, setFocus] = useState<string | null>(null);
  const gov = groups.filter((g) => g.government).reduce((n, g) => n + g.seats, 0);
  const margin = gov - L.majority;
  return (
    <div class={`chamber${compact ? ' compact' : ''}`}>
      {asText ? (
        <PartySeats v={v} onPick={(tg) => ui.select(tg)} />
      ) : (
        <Hemicycle
          groups={groups}
          size={L.size}
          majority={L.majority}
          focus={focus}
          onFocus={setFocus}
          onPick={(id) => ui.select(refFor(v, 'party', id))}
          caption={`${t('ui.desk.government')} ${gov} / ${L.size}`}
        />
      )}
      <p class="chamber-hover" aria-live="polite">
        {focus
          ? (() => {
              const p = v.parties.find((x) => x.id === focus);
              return p
                ? `${p.name} · ${tn('ui.seatCount', p.seats)} · ${p.inGovernment ? t('ui.gov') : t('ui.opp')} · ${t('ui.chamber.click')}`
                : '';
            })()
          : t('ui.chamber.hint')}
      </p>
      <p class="chamber-sum">
        <strong>{t('ui.desk.government')}</strong> {tn('ui.seatCount', gov)} ·{' '}
        {margin >= 0
          ? t('ui.margin.over').replace('{n}', String(margin + 1))
          : t('ui.margin.short').replace('{n}', String(-margin))}
      </p>
      <ul class="legend-list" onMouseLeave={() => setFocus(null)}>
        {groups.map((g) => {
          const p = v.parties.find((x) => x.id === g.id);
          return (
            <li
              key={g.id}
              class={focus && focus !== g.id ? 'dim' : ''}
              onMouseEnter={() => setFocus(g.id)}
            >
              <button
                class="lg-btn"
                onClick={() => ui.select(refFor(v, 'party', g.id))}
                onFocus={() => setFocus(g.id)}
                onBlur={() => setFocus(null)}
              >
                <PartyDot party={g.style} />
                <span class="lg-name">{compact ? g.label : (p?.name ?? g.label)}</span>
              </button>
              {g.government && <span class="tag gov">{t('ui.gov')}</span>}
              <span class="lg-seats">{g.seats}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One card per party: who they are, seats, voting power, red lines, how they stand with you. */
export function PartyRoster({ snap }: { snap: SessionSnapshot }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const looks = partyStyles(v);
  const c = v.coalitionDetail;
  const parties = [...v.parties].sort(
    (a, b) => Number(b.inGovernment) - Number(a.inGovernment) || b.seats - a.seats,
  );
  return (
    <section class="block" aria-label={t('coalition.party')}>
      <h3>{t('ui.parties')}</h3>
      <div class="roster">
        {parties.map((p) => {
          const leader = v.actors.find((a) => a.id === p.leader);
          const partner = c.partners.find((x) => x.party === p.id);
          const power = Math.round((c.power[p.id] ?? 0) * 100);
          return (
            <article
              class={`party-card ${partyProps(looks[p.id]).class}`}
              key={p.id}
              style={partyProps(looks[p.id]).style}
            >
              <header>
                <PartyTag party={looks[p.id]}>{p.short}</PartyTag>
                <div>
                  <h4>
                    <button class="link" onClick={() => ui.select(refFor(v, 'party', p.id))}>
                      {p.name}
                    </button>
                  </h4>
                  <p class="note">
                    {leader ? `${t('ui.leader')}: ${leader.name}` : ''}
                    {leader?.id === v.player.actorId ? ` (${t('ui.you')})` : ''}
                  </p>
                </div>
                <span class={`tag ${p.inGovernment ? 'gov' : ''}`}>
                  {p.inGovernment ? t('ui.gov') : t('ui.opp')}
                </span>
              </header>
              <dl class="facts">
                <div>
                  <dt>{t('ui.seats')}</dt>
                  <dd class="mono">{p.seats}</dd>
                </div>
                <div>
                  <dt title={t('ui.power.hint')}>{t('coalition.power')}</dt>
                  <dd class="mono">{power}%</dd>
                </div>
                <div>
                  <dt>{t('ui.cohesion')}</dt>
                  <dd class="mono">
                    {p.cohesion.shown === null ? '?' : Math.round(p.cohesion.shown)}
                  </dd>
                </div>
              </dl>
              <div class="bar" aria-hidden="true">
                <span style={{ width: `${power}%` }} />
              </div>
              {partner && (
                <p class="standing">
                  {t('ui.standing')}: <strong>{t(`trust.band.${partner.trustBand}`)}</strong> ·{' '}
                  {t(`ladder.${partner.ladder}`)}
                </p>
              )}
              <div class="redlines">
                <span class="note">{t('coalition.redLines')}:</span>{' '}
                {p.redLines.length === 0 ? (
                  <span class="note">{t('ui.none')}</span>
                ) : (
                  p.redLines.map((r, i) => (
                    <span key={i} class={`chip ${r.kind === null ? 'hidden' : ''}`}>
                      {r.kind === null
                        ? t('ui.redline.hidden')
                        : r.party
                          ? `${t(r.labelKey)} ${partyShort(v, r.party)}`
                          : t(r.labelKey)}
                    </span>
                  ))
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function WhipBar({ counts }: { counts: Record<string, number> }) {
  const sum = WHIP.reduce((n, k) => n + (counts[k] ?? 0), 0) || 1;
  return (
    <div
      class="whip"
      role="img"
      aria-label={WHIP.map((k) => `${t(`ui.whip.${k}`)} ${counts[k] ?? 0}`).join(', ')}
    >
      {WHIP.map((k) =>
        (counts[k] ?? 0) > 0 ? (
          <span
            key={k}
            class={`w-${k}`}
            style={{ flexGrow: counts[k] ?? 0 }}
            title={`${t(`ui.whip.${k}`)}: ${counts[k] ?? 0}`}
          >
            {(100 * (counts[k] ?? 0)) / sum >= 7 ? counts[k] : ''}
          </span>
        ) : null,
      )}
    </div>
  );
}

export function Motions({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const L = v.legislature;
  return (
    <section class="block" aria-label={t('ui.motions')}>
      <h3>{t('ui.motions')}</h3>
      {L.motions.length === 0 ? (
        <Empty>{t('ui.motions.none')}</Empty>
      ) : (
        L.motions.map((m) => {
          const c = m.whip.counts as Record<string, number>;
          const firm = c['yes'] ?? 0;
          const lean = c['leanYes'] ?? 0;
          const wait = m.voteTick - v.tick;
          return (
            <article class="motion" key={m.id}>
              <header>
                <h4>{t(`motion.${m.kind}`)}</h4>
                <span class="tag">{wait <= 0 ? t('ui.vote.now') : tn('ui.vote.in', wait)}</span>
              </header>
              <p class="note">
                {t('ui.tabledBy')}: {partyShort(v, m.tabledBy) || humanize(m.tabledBy)}
              </p>
              <WhipBar counts={c} />
              <ul class="whip-key">
                {WHIP.map((k) => (
                  <li key={k}>
                    <span class={`sw w-${k}`} aria-hidden="true" />
                    {t(`ui.whip.${k}`)} <strong class="mono">{c[k] ?? 0}</strong>
                  </li>
                ))}
              </ul>
              <p class="count-line">
                {t('ui.count.line')
                  .replace('{firm}', String(firm))
                  .replace('{lean}', String(firm + lean))
                  .replace('{need}', String(L.majority))}
              </p>
            </article>
          );
        })
      )}
    </section>
  );
}

export function LastVote({ snap }: { snap: SessionSnapshot }) {
  const lv = snap.view.legislature.lastVote;
  if (!lv) return null;
  const total = Math.max(1, lv.yes + lv.no + lv.abstain);
  return (
    <section class="block" aria-label={t('ui.lastVote')}>
      <h3>{t('ui.lastVote')}</h3>
      <article class="motion">
        <header>
          <h4>{t(`motion.${lv.kind}`)}</h4>
          <span class={`tag ${lv.passed ? 'strong' : ''}`}>
            {lv.passed ? t('ui.carried') : t('ui.defeated')}
          </span>
        </header>
        <div class="whip">
          <span class="w-yes" style={{ flexGrow: lv.yes }}>
            {(100 * lv.yes) / total >= 7 ? lv.yes : ''}
          </span>
          <span class="w-no" style={{ flexGrow: lv.no }}>
            {(100 * lv.no) / total >= 7 ? lv.no : ''}
          </span>
          <span class="w-unknown" style={{ flexGrow: lv.abstain }}>
            {(100 * lv.abstain) / total >= 7 ? lv.abstain : ''}
          </span>
        </div>
        <p class="note">
          {t('ui.whip.yes')} {lv.yes} · {t('ui.whip.no')} {lv.no} · {t('ui.absent')} {lv.abstain} ·{' '}
          {t('ui.cycle')} {lv.tick}
        </p>
      </article>
    </section>
  );
}

/** Partners on the reaction ladder and the promises in force. */
export function CoalitionStanding({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const c = v.coalitionDetail;
  const looks = partyStyles(v);
  return (
    <section class="block" aria-label={t('coalition.panel')}>
      <h3>{t('coalition.panel')}</h3>
      {c.partners.length === 0 ? (
        <Empty>{t('coalition.alone')}</Empty>
      ) : (
        <ul class="plain">
          {c.partners.map((p) => (
            <li key={p.party} class="row">
              <PartyDot party={looks[p.party]} />
              <strong>{partyShort(v, p.party)}</strong>
              <span>
                {t(`trust.band.${p.trustBand}`)} · {t(`ladder.${p.ladder}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.clauses.length > 0 && (
        <>
          <h4 class="sub">{t('coalition.clauses')}</h4>
          <ul class="plain">
            {c.clauses.map((cl) => (
              <li key={cl.id} class="row">
                <PartyDot party={looks[cl.owner]} />
                <span class="grow">{t(cl.text)}</span>
                <span class="tag">{t(`clause.status.${cl.status}`)}</span>
                {!cl.visible && <span class="tag">{t('talks.secret')}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * M10 slice 7: the second chamber and the presidency (D-118), where the constitution has them.
 * The senate is shown by party, as one bar; the presidency by its party, its next run-off, and
 * whether it sits in cohabitation with you. Display only.
 */
export function UpperHouse({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const L = v.legislature;
  const up = L.upper;
  const pres = L.presidency;
  if (!up && !pres) return null;
  const looks = partyStyles(v);
  const seats = up
    ? Object.entries(up.seats)
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    : [];
  const govSeats = seats
    .filter(([p]) => v.parties.find((x) => x.id === p)?.inGovernment)
    .reduce((n, [, k]) => n + k, 0);
  const billTitle = (id: string): string => L.bills.find((b) => b.id === id)?.title ?? humanize(id);
  return (
    <div class="two-col">
      {up && (
        <section class="block" aria-label={t(`chamber.${up.chamber.replace('chamber:', '')}`)}>
          <h3>{t(`chamber.${up.chamber.replace('chamber:', '')}`)}</h3>
          <div class="seat-strip" role="img" aria-label={t('ui.upper.strip')}>
            {seats.map(([p, n]) => (
              <span
                key={p}
                class={partyProps(looks[p]).class}
                style={{ ...partyProps(looks[p]).style, flexGrow: n }}
                title={`${partyShort(v, p)} · ${n}`}
              />
            ))}
          </div>
          <ul class="legend-list">
            {seats.map(([p, n]) => (
              <li key={p}>
                <PartyDot party={looks[p]} /> {partyShort(v, p)} <strong class="mono">{n}</strong>
              </li>
            ))}
          </ul>
          <p class="count-line">
            {t('ui.upper.line')
              .replace('{gov}', String(govSeats))
              .replace('{size}', String(up.size))
              .replace('{need}', String(up.majority))}
          </p>
          {L.filibustered.length > 0 && (
            <>
              <h4>{t('ui.upper.filibuster')}</h4>
              <ul class="plain">
                {L.filibustered.map((b) => (
                  <li key={b}>{billTitle(b)}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {pres && (
        <section class="block" aria-label={t('ui.presidency')}>
          <h3>{t('ui.presidency')}</h3>
          <p>
            {pres.party ? (
              <>
                <PartyDot party={looks[pres.party]} />{' '}
                {v.parties.find((p) => p.id === pres.party)?.name ?? humanize(pres.party)}
              </>
            ) : (
              t('ui.presidency.none')
            )}
          </p>
          {pres.cohabitation && <p class="tag strong">{t('ui.presidency.cohabitation')}</p>}
          {pres.dissolveAt !== null && (
            <p class="note warn">
              {tn('ui.presidency.dissolve', Math.max(0, pres.dissolveAt - v.tick))}
            </p>
          )}
          <p class="note">
            {tn('ui.presidency.next', Math.max(0, pres.nextElectionTick - v.tick))}
          </p>
          {pres.lastRunoff && (
            <ul class="plain">
              {Object.entries(pres.lastRunoff.shares)
                .sort((a, b) => b[1] - a[1])
                .map(([p, share]) => (
                  <li key={p}>
                    {partyShort(v, p)} <strong class="mono">{share}%</strong>
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
