/**
 * The target drawer and the action tray (section 18, primary interaction pattern). Select a
 * target anywhere (a seat, a party, a person, a faction) and the drawer shows who they are, as
 * far as you know, and every action that can be aimed at them with its cost; queue from there.
 * The tray, always in the top bar, counts what is queued and what it will cost. Nothing is
 * ranked, recommended, or coloured as good or bad (section 1A).
 */
import { useContext } from 'preact/hooks';
import { useDialog } from './dialog';
import type { Command, FoggedView, OddsPreview, TargetRef, VerbId } from '@mandate/core';
import { UiCtx } from './context';
import { t, type SessionSnapshot } from './session';
import { Avatar, KnownPips, Mood } from './people';
import { Empty, humanize, officeName, refFor, targetKind, targetName, tf } from './ui';
import { PartyDot, PartyTag, partyStyles } from './party';
import { costText } from './verbs';
import { verbsForKind } from './wheel-geom';
import { AgendaToggle, ExpelButton } from './ledger';

function sameTarget(a: TargetRef, b: TargetRef): boolean {
  return a.kind === b.kind && String(a.id) === String(b.id);
}

function ActorFacts({ v, id }: { v: FoggedView; id: string }) {
  const ui = useContext(UiCtx);
  const a = v.actors.find((x) => x.id === id);
  if (!a) return null;
  const looks = partyStyles(v);
  const party = v.parties.find((p) => p.id === a.partyId);
  const faction = v.factions.find((f) => f.id === a.factionId);
  const traits = a.traits
    ? Object.entries(a.traits)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 5)
    : [];
  return (
    <>
      <dl class="kv">
        <dt>{t('ui.who.role')}</dt>
        <dd>{a.office ? officeName(a.office) : tf(`role.${a.role}`, humanize(a.role))}</dd>
        {party && (
          <>
            <dt>{t('coalition.party')}</dt>
            <dd>
              <button class="link" onClick={() => ui.select(refFor(v, 'party', party.id))}>
                <PartyDot party={looks[party.id]} /> {party.name}
              </button>
            </dd>
          </>
        )}
        {faction && (
          <>
            <dt>{t('ui.who.faction')}</dt>
            <dd>{tf(`faction.${faction.kind}`, faction.name)}</dd>
          </>
        )}
        {a.status !== 'active' && (
          <>
            <dt>{t('ui.who.status')}</dt>
            <dd>{tf(`status.actor.${a.status}`, humanize(a.status))}</dd>
          </>
        )}
        <dt>{t('ui.who.known')}</dt>
        <dd>
          <KnownPips level={a.observation} />
        </dd>
        {a.archetype && (
          <>
            <dt>{t('ui.who.type')}</dt>
            <dd>{tf(`archetype.${a.archetype}`, humanize(a.archetype))}</dd>
          </>
        )}
      </dl>
      {traits.length > 0 && (
        <div class="traits">
          <h4 class="sub">{t('ui.who.traits')}</h4>
          {traits.map(([k, n]) => (
            <div class="trait" key={k}>
              <span>{tf(`trait.${k}`, humanize(k))}</span>
              <div class="bar" aria-hidden="true">
                <span style={{ width: `${Math.max(0, Math.min(100, n))}%` }} />
              </div>
              <span class="mono">{Math.round(n)}</span>
            </div>
          ))}
        </div>
      )}
      {a.ideology && (
        <div class="traits">
          <h4 class="sub">{t('ui.who.leanings')}</h4>
          {(Object.entries(a.ideology) as [string, number][]).map(([axis, n]) => (
            <div class="axis" key={axis}>
              <span>{tf(`axis.${axis}`, humanize(axis))}</span>
              <div class="axis-track" aria-hidden="true">
                <span style={{ left: `${50 + Math.max(-50, Math.min(50, n / 2))}%` }} />
              </div>
              <span class="mono">{Math.round(n)}</span>
            </div>
          ))}
        </div>
      )}
      {a.observation < 2 && <p class="note">{t('ui.who.foggy')}</p>}
    </>
  );
}

function PartyFacts({ v, id }: { v: FoggedView; id: string }) {
  const ui = useContext(UiCtx);
  const p = v.parties.find((x) => x.id === id);
  if (!p) return null;
  const leader = v.actors.find((a) => a.id === p.leader);
  const partner = v.coalitionDetail.partners.find((x) => x.party === id);
  return (
    <>
      <dl class="kv">
        <dt>{t('ui.seats')}</dt>
        <dd class="mono">{p.seats}</dd>
        <dt>{t('ui.who.side')}</dt>
        <dd>{p.inGovernment ? t('ui.gov') : t('ui.opp')}</dd>
        <dt>{t('coalition.power')}</dt>
        <dd class="mono">{Math.round((v.coalitionDetail.power[id] ?? 0) * 100)}%</dd>
        <dt>{t('ui.cohesion')}</dt>
        <dd class="mono">{p.cohesion.shown === null ? '?' : Math.round(p.cohesion.shown)}</dd>
        {leader && (
          <>
            <dt>{t('ui.leader')}</dt>
            <dd>
              <button class="link" onClick={() => ui.select(refFor(v, 'actor', leader.id))}>
                {leader.name}
              </button>
            </dd>
          </>
        )}
        {partner && (
          <>
            <dt>{t('ui.standing')}</dt>
            <dd>
              {t(`trust.band.${partner.trustBand}`)} · {t(`ladder.${partner.ladder}`)}
            </dd>
          </>
        )}
      </dl>
      <div class="redlines">
        <span class="note">{t('coalition.redLines')}:</span>{' '}
        {p.redLines.length === 0 ? (
          <span class="note">{t('ui.none')}</span>
        ) : (
          p.redLines.map((r, i) => (
            <span key={i} class={`chip ${r.kind === null ? 'hidden' : ''}`}>
              {r.kind === null ? t('ui.redline.hidden') : t(r.labelKey)}
            </span>
          ))
        )}
      </div>
      <div class="actions-row">
        <button onClick={() => ui.go('negotiation')}>{t('ui.who.talk')}</button>
      </div>
    </>
  );
}

function FactionFacts({ v, id }: { v: FoggedView; id: string }) {
  const f = v.factions.find((x) => x.id === id);
  if (!f) return null;
  return (
    <dl class="kv">
      <dt>{t('ui.who.kind')}</dt>
      <dd>{tf(`faction.kind.${f.kind}`, humanize(f.kind))}</dd>
      <dt>{t('ui.mood')}</dt>
      <dd>
        <Mood m={f.tension} />
      </dd>
    </dl>
  );
}

export function TargetDrawer({
  snap,
  target,
  send,
  onClose,
}: {
  snap: SessionSnapshot;
  target: TargetRef;
  send: (c: Command) => void;
  onClose: () => void;
}) {
  const v = snap.view;
  const ref = useDialog<HTMLElement>({
    onClose,
    gameKeys: true,
    subject: `${target.kind}:${String(target.id)}`,
  });
  const targetable = v.verbs.targets.some((x) => sameTarget(x, target));
  const verbs = verbsForKind(v.verbs.catalog, target.kind);
  const cats = [...new Set(verbs.map((c) => c.category))];
  const queued = v.verbs.queued.filter((q) => sameTarget(q.target, target));
  const name = targetName(v, target);
  const id = String(target.id);
  const looks = partyStyles(v);
  const actor = target.kind === 'actor' ? v.actors.find((a) => a.id === id) : undefined;
  return (
    <aside class="drawer" role="dialog" aria-label={name} ref={ref}>
      <header class="drawer-head">
        {actor ? (
          <Avatar
            name={actor.name}
            level={actor.observation}
            archetype={actor.archetype}
            colour={actor.partyId ? looks[actor.partyId]?.colour : undefined}
          />
        ) : target.kind === 'party' ? (
          <PartyTag big party={looks[id]}>
            {v.parties.find((p) => p.id === id)?.short ?? '?'}
          </PartyTag>
        ) : null}
        <div class="grow">
          <h3 class="plain-h">{name}</h3>
          <p class="note">{targetKind(v, target)}</p>
        </div>
        <button
          class="close"
          onClick={onClose}
          data-first-focus
          aria-label={t('ui.close')}
          title={`${t('ui.close')} (Esc)`}
        >
          ✕
        </button>
      </header>
      <div class="drawer-body">
        {target.kind === 'actor' && <ActorFacts v={v} id={id} />}
        {target.kind === 'party' && <PartyFacts v={v} id={id} />}
        {target.kind === 'faction' && <FactionFacts v={v} id={id} />}
        {/* D-123: the agenda focus and expelling a member of your party. */}
        <AgendaToggle v={v} target={target} send={send} />
        {target.kind === 'actor' && <ExpelButton v={v} id={id} send={send} />}

        {queued.length > 0 && (
          <p class="queued-note">
            {t('ui.drawer.queued')}:{' '}
            {queued
              .map((q) => v.verbs.catalog.find((c) => c.id === q.verb)?.label ?? q.verb)
              .join(', ')}
          </p>
        )}

        <h4 class="sub">{t('ui.drawer.actions').replace('{name}', name)}</h4>
        {!targetable || verbs.length === 0 ? (
          <Empty>{t('ui.drawer.noActions')}</Empty>
        ) : (
          cats.map((cat) => (
            <div key={cat} class="drawer-group">
              <p class="group-label">{tf(`category.${cat}`, humanize(cat))}</p>
              {verbs
                .filter((c) => c.category === cat)
                .map((c) => (
                  <div class="verb-row" key={c.id}>
                    <div class="grow">
                      <strong>{c.label}</strong>
                      <span class="note">
                        {' '}
                        · {costText(c)}
                        {c.irreversible ? ` · ${t('verb.irreversible')}` : ''}
                        {v.reputation.outOfCharacter.includes(`${c.id}:${target.kind}`) && (
                          <span class="ooc" title={t('ui.ooc.hint')}>
                            {' '}
                            · {t('ui.ooc')}
                          </span>
                        )}
                      </span>
                      {targetable && <OddsChip verb={c.id} target={target} />}
                    </div>
                    <button
                      disabled={v.phase === 'GameOver'}
                      aria-label={t('ui.drawer.queueThis').replace('{verb}', c.label)}
                      onClick={() =>
                        send({
                          t: 'ApplyVerb',
                          verb: c.id as VerbId,
                          actor: { kind: 'player' },
                          target,
                          params: {},
                        })
                      }
                    >
                      {t('ui.drawer.queue')}
                    </button>
                  </div>
                ))}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

/**
 * Fogged odds for one verb on this target (section 5): a word for a stranger, a band or a point
 * as you learn more, exact only when you know them completely. The "why" lines show "?" for
 * what you cannot see.
 */
function OddsChip({ verb, target }: { verb: string; target: TargetRef }) {
  const ui = useContext(UiCtx);
  const p = ui.odds(verb, target);
  if (!p) return null;
  const o = p.odds;
  const text = oddsLabel(p);
  const why = p.modifiers
    .map((m) => `${m.label}: ${m.value === null ? '?' : (m.value > 0 ? '+' : '') + m.value}`)
    .join('\n');
  return (
    <span class={`odds odds-${o.kind}`} title={why || undefined}>
      {t('ui.odds')} {text}
    </span>
  );
}

/** Fogged odds as text: a word, a band, an approximate or an exact figure. */
export function oddsLabel(p: OddsPreview): string {
  const o = p.odds;
  return o.kind === 'word'
    ? t(o.wordKey)
    : o.kind === 'band'
      ? `${o.lo}–${o.hi}%`
      : o.kind === 'point'
        ? `~${o.value}%`
        : `${o.value}%`;
}

/** What is queued for Resolution and what it adds up to, always in view. */
export function ActionTray({ snap }: { snap: SessionSnapshot }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const q = v.verbs.queued;
  let attention = 0;
  let capital = 0;
  for (const item of q) {
    const def = v.verbs.catalog.find((c) => c.id === item.verb);
    attention += def?.cost.attention ?? 0;
    capital += def?.cost.capital ?? 0;
  }
  return (
    <button
      class="tray"
      onClick={() => ui.go('actions')}
      title={t('ui.tray.hint')}
      aria-label={`${t('ui.tray')}: ${q.length}`}
    >
      <span class="tray-count mono">{q.length}</span>
      <span class="tray-text">
        <span class="lbl">{t('ui.tray')}</span>
        <span class="tray-cost">
          {q.length === 0
            ? t('ui.tray.empty')
            : `${attention} ${t('ui.attention')} · ${capital} ${t('ui.capital')}`}
        </span>
      </span>
    </button>
  );
}
