/**
 * The World room (M10 slice 7, D-122): the war room, the military, and the situation.
 *
 * - War room: the neighbours around you on one board (distance as the ring, border tension as
 *   the line, the escalation rung as its pattern), the diplomacy desk (an act, and for a treaty
 *   its template and an annex), summits played move by move, your treaties and pact duties, and
 *   what you saw the world do.
 * - Military: your branches, budget, doctrine, coup-proofing, the borders, operations, and the
 *   mission order form.
 * - Situation: the crises in motion (the street, a spill, impeachment) and stepping down.
 *
 * Reads the FoggedView, sends Commands. Nothing here judges a choice (section 1A): the forms send
 * what the player picks and the engine's answer is the one shown.
 */
import { useContext, useState } from 'preact/hooks';
import type { Command, FoggedView, MilitaryView, VerbId } from '@mandate/core';
import { UiCtx } from './context';
import { content, t, tn, type SessionSnapshot } from './session';
import { useAsText } from './settings';
import { NationsText } from './textview';
import { Empty, humanize, refFor, tf } from './ui';
import './warroom.css';

type Send = (c: Command) => void;
type World = FoggedView['world'];
type Nation = World['nations'][number];
type Summit = World['summits'][number];

/** Phases in which the queue takes verbs, and in which summit moves are played (public rules). */
const QUEUE_PHASES = ['Briefing', 'Agenda', 'Negotiation'];
const SUMMIT_PHASES = ['Negotiation'];
const RUNGS = ['none', 'showOfForce', 'skirmish', 'limitedWar', 'fullWar'] as const;

const nationName = (v: FoggedView, id: string | null): string =>
  id === null ? '' : (v.world.nations.find((n) => n.id === id)?.name ?? humanize(id));
const regionName = (v: FoggedView, id: string | null): string =>
  id === null ? '' : (v.nation.regions.find((r) => r.id === id)?.name ?? humanize(id));
/** Branch ids carry their kind (`branch:army`); the string keys do not (`branch.army`). */
const branchName = (id: string): string => {
  const bare = id.replace(/^branch:/, '');
  return tf(`branch.${bare}`, humanize(bare));
};
const actorName = (v: FoggedView, id: string | null): string =>
  id === null ? '' : (v.actors.find((a) => a.id === id)?.name ?? humanize(id));
const rungOf = (m: MilitaryView, nation: string): string =>
  m.borders.find((b) => b.nation === nation)?.escalation ?? 'none';
const fogged = (x: number | null): string => (x === null ? t('ui.war.unknown') : String(x));

function PhaseRule({ v, phases, rule }: { v: FoggedView; phases: string[]; rule: string }) {
  return phases.includes(v.phase) ? null : <p class="note">{t(rule)}</p>;
}

// ---------------------------------------------------------------------------------------------
// The war room
// ---------------------------------------------------------------------------------------------

/** Trust as a relation band (the number is always shown too: colour is never the only signal). */
const relation = (trust: number | null): string =>
  trust === null ? 'fog' : trust >= 60 ? 'warm' : trust >= 40 ? 'cool' : 'cold';

/**
 * The neighbours on one board (section 13, the war room): you in the middle, each nation on a
 * ring by distance, filled by its trust in you (a "?" where you cannot see it), joined to you by a
 * line as heavy as the border is tense and patterned by the rung of the ladder, with a pin for
 * the rumours about it or its leader (the pin's number is how far the loudest one has spread).
 */
function WorldBoard({ v, onHover }: { v: FoggedView; onHover: (id: string | null) => void }) {
  const ui = useContext(UiCtx);
  const W = 520;
  const H = 300;
  const cx = W / 2;
  const cy = H / 2;
  const nations = v.world.nations;
  const maxD = Math.max(1, ...nations.map((n) => n.distance));
  return (
    <svg class="world-board" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t('ui.war.board')}>
      <circle cx={cx} cy={cy} r={60} class="wb-ring" />
      <circle cx={cx} cy={cy} r={120} class="wb-ring" />
      {nations.map((n, i) => {
        const a = (i / Math.max(1, nations.length)) * Math.PI * 2 - Math.PI / 2;
        const r = 60 + ((n.distance - 1) / Math.max(1, maxD - 1)) * 70 + (maxD === 1 ? 50 : 0);
        const x = cx + Math.cos(a) * r * 1.6;
        const y = cy + Math.sin(a) * r;
        const border = v.military.borders.find((b) => b.nation === n.id);
        const rung = border?.escalation ?? 'none';
        const tension = border?.tension ?? 0;
        const talk = v.rumors.filter((r) => r.subject === n.id || r.subject === n.leader);
        const spread = talk.reduce((m, r) => Math.max(m, r.spread), 0);
        return (
          <g key={n.id}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              class={`wb-line rung-${rung}`}
              style={{ strokeWidth: 1 + tension / 25 }}
            />
            <g
              class={`wb-node status-${n.status}`}
              tabindex={0}
              role="button"
              aria-label={t('ui.war.node')
                .replace('{name}', n.name)
                .replace('{trust}', fogged(n.trust))
                .replace('{rung}', t(`ui.war.rung.${rung}`))
                .replace('{rumours}', String(talk.length))}
              onMouseEnter={() => onHover(n.id)}
              onFocus={() => onHover(n.id)}
              onClick={() => ui.select(refFor(v, 'nation', n.id))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                e.stopPropagation(); // or the same press also ends the phase
                ui.select(refFor(v, 'nation', n.id));
              }}
            >
              <circle cx={x} cy={y} r={18} class={`rel-${relation(n.trust)}`} />
              <text x={x} y={y + 4} text-anchor="middle" class="wb-trust">
                {n.trust === null ? '?' : n.trust}
              </text>
              {talk.length > 0 && (
                <g class="wb-pin">
                  <path d={`M${x + 14} ${y - 26} l7 7 l-7 7 l-7 -7 z`} />
                  <text x={x + 14} y={y - 15} text-anchor="middle">
                    {spread}
                  </text>
                </g>
              )}
              <text x={x} y={y + 32} text-anchor="middle" class="wb-name">
                {n.name}
              </text>
              {rung !== 'none' && (
                <text x={x} y={y + 44} text-anchor="middle" class="wb-rung">
                  {t(`ui.war.rung.${rung}`)}
                </text>
              )}
            </g>
          </g>
        );
      })}
      <g class="wb-you">
        <circle cx={cx} cy={cy} r={22} />
        <text x={cx} y={cy + 4} text-anchor="middle">
          {v.nation.name}
        </text>
      </g>
    </svg>
  );
}

function NationCard({ v, n }: { v: FoggedView; n: Nation }) {
  const rung = rungOf(v.military, n.id);
  const border = v.military.borders.find((b) => b.nation === n.id);
  return (
    <section class="block nation-card" aria-label={n.name}>
      <h3>{n.name}</h3>
      <p class="note">
        {tf(`world.archetype.${n.archetype}`, humanize(n.archetype))} ·{' '}
        {t(`world.status.${n.status}`)} · {actorName(v, n.leader)}
      </p>
      <dl class="kv">
        <dt>{t('ui.war.trust')}</dt>
        <dd class="mono">{fogged(n.trust)}</dd>
        <dt>{t('ui.war.tension')}</dt>
        <dd class="mono">{fogged(n.tension)}</dd>
        <dt>{t('ui.war.border')}</dt>
        <dd class="mono">{border?.tension ?? 0}</dd>
        <dt>{t('ui.war.rung')}</dt>
        <dd>{t(`ui.war.rung.${rung}`)}</dd>
      </dl>
      <p class="tags">
        {n.embassy && <span class="tag">{t('ui.war.embassy')}</span>}
        {n.sanctionsYou && <span class="tag strong">{t('ui.war.sanctionsYou')}</span>}
        {n.youSanction && <span class="tag">{t('ui.war.youSanction')}</span>}
        {n.bloc && <span class="tag">{tf(`world.bloc.${n.bloc}`, humanize(n.bloc))}</span>}
      </p>
    </section>
  );
}

/** The diplomacy desk: an act on a nation (and, for a treaty, its template and an annex). */
function DiplomacyDesk({ v, send }: { v: FoggedView; send: Send }) {
  const D = content.diplomacy;
  const [nation, setNation] = useState(v.world.nations[0]?.id ?? '');
  const [act, setAct] = useState(D.defaultAct);
  const [treaty, setTreaty] = useState(D.treaties[0]?.id ?? '');
  const [annex, setAnnex] = useState('');
  const isTreaty = act === 'propose_treaty';
  const queue = (): void => {
    if (!nation) return;
    send({
      t: 'ApplyVerb',
      verb: 'diplomacy' as VerbId,
      actor: { kind: 'player' },
      target: refFor(v, 'nation', nation),
      params: {
        act,
        ...(isTreaty ? { treaty } : {}),
        ...(isTreaty && annex ? { annex } : {}),
      },
    });
  };
  return (
    <section class="block" aria-label={t('ui.war.desk')}>
      <h3>{t('ui.war.desk')}</h3>
      <label class="field">
        <span>{t('ui.war.with')}</span>
        <select value={nation} onChange={(e) => setNation(e.currentTarget.value)}>
          {v.world.nations.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span>{t('ui.war.act')}</span>
        <select value={act} onChange={(e) => setAct(e.currentTarget.value)}>
          {D.acts.map((a) => (
            <option key={a.id} value={a.id}>
              {t(a.labelKey)}
            </option>
          ))}
        </select>
      </label>
      {isTreaty && (
        <>
          <label class="field">
            <span>{t('ui.war.treaty')}</span>
            <select value={treaty} onChange={(e) => setTreaty(e.currentTarget.value)}>
              {D.treaties.map((x) => (
                <option key={x.id} value={x.id}>
                  {t(x.labelKey)}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>{t('ui.war.annex')}</span>
            <select value={annex} onChange={(e) => setAnnex(e.currentTarget.value)}>
              <option value="">{t('ui.war.annex.none')}</option>
              {D.annexes.map((x) => (
                <option key={x.id} value={x.id}>
                  {t(x.labelKey)}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <PhaseRule v={v} phases={QUEUE_PHASES} rule="ui.war.queueRule" />
      <div class="confirm-bar">
        <p>
          <strong>{t(D.acts.find((a) => a.id === act)?.labelKey ?? '')}</strong> →{' '}
          <strong>{nationName(v, nation)}</strong>
        </p>
        <button class="primary" onClick={queue} disabled={!nation}>
          {t('ui.war.queue')}
        </button>
      </div>
    </section>
  );
}

/** One summit, played move by move (their ideals and limits stay hidden). */
function SummitTable({ v, s, send }: { v: FoggedView; s: Summit; send: Send }) {
  const [pos, setPos] = useState<Record<string, number>>(() =>
    Object.fromEntries(s.issues.map((i) => [i.id, i.position])),
  );
  const open = s.status === 'open';
  const move = (m: Extract<Command, { t: 'SummitMove' }>['move']): void =>
    send({ t: 'SummitMove', summit: s.id, move: m });
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  return (
    <article class={`summit${s.crisis ? ' crisis' : ''}`}>
      <header>
        <h4>
          {nationName(v, s.nation)}
          {s.crisis && <span class="tag strong">{t('ui.war.crisis')}</span>}
        </h4>
        <span class="tag">
          {open
            ? t('ui.war.round')
                .replace('{n}', String(s.round))
                .replace('{max}', String(s.maxRounds))
            : tf(`ui.war.summit.${s.status}`, humanize(s.status))}
        </span>
      </header>
      <p class="note">
        {t('ui.war.leverage')} <strong class="mono">{s.leverage}</strong>
      </p>
      <table class="issues">
        <thead>
          <tr>
            <th scope="col">{t('ui.war.col.issue')}</th>
            <th scope="col">{t('ui.war.col.table')}</th>
            <th scope="col">{t('ui.war.col.counter')}</th>
            {open && <th scope="col">{t('ui.war.col.yours')}</th>}
            {open && <th scope="col" />}
          </tr>
        </thead>
        <tbody>
          {s.issues.map((i) => (
            <tr key={i.id}>
              <th scope="row">{t(`summit.issue.${i.id}`)}</th>
              <td class="mono">{pct(i.position)}</td>
              <td class="mono">{i.counter === null ? '–' : pct(i.counter)}</td>
              {open && (
                <td>
                  {i.binary ? (
                    <select
                      value={String(pos[i.id] ?? 0)}
                      onChange={(e) => setPos({ ...pos, [i.id]: Number(e.currentTarget.value) })}
                    >
                      <option value="0">{t('ui.war.no')}</option>
                      <option value="1">{t('ui.war.yes')}</option>
                    </select>
                  ) : (
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={pos[i.id] ?? i.position}
                      aria-label={t(`summit.issue.${i.id}`)}
                      onInput={(e) => setPos({ ...pos, [i.id]: Number(e.currentTarget.value) })}
                    />
                  )}
                </td>
              )}
              {open && (
                <td class="issue-moves">
                  <button
                    onClick={() =>
                      move({ t: 'Offer', issue: i.id, position: pos[i.id] ?? i.position })
                    }
                  >
                    {t('ui.war.move.offer')}
                  </button>
                  <button onClick={() => move({ t: 'Concede', issue: i.id })}>
                    {t('ui.war.move.concede')}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {open && (
        <>
          <PhaseRule v={v} phases={SUMMIT_PHASES} rule="ui.war.summitRule" />
          <div class="summit-moves">
            <button
              onClick={() =>
                move({
                  t: 'Package',
                  items: s.issues.map((i) => ({ issue: i.id, position: pos[i.id] ?? i.position })),
                })
              }
            >
              {t('ui.war.move.package')}
            </button>
            {s.threats && (
              <button onClick={() => move({ t: 'Threat' })}>{t('ui.war.move.threat')}</button>
            )}
            <button onClick={() => move({ t: 'Bluff' })}>{t('ui.war.move.bluff')}</button>
            {s.issues.some((i) => i.counter !== null) && (
              <button onClick={() => move({ t: 'Accept' })}>{t('ui.war.move.accept')}</button>
            )}
            <button onClick={() => move({ t: 'WalkAway' })}>{t('ui.war.move.walk')}</button>
          </div>
        </>
      )}
      {s.log.length > 0 && (
        <ol class="summit-log">
          {s.log.slice(-6).map((l, k) => (
            <li key={k}>
              {t('ui.war.round')
                .replace('{n}', String(l.round))
                .replace('{max}', String(s.maxRounds))}{' '}
              · {l.by === 'player' ? t('ui.war.you') : nationName(v, s.nation)} ·{' '}
              {tf(`ui.war.move.${l.move.toLowerCase()}`, humanize(l.move))}
              {l.issue ? ` · ${t(`summit.issue.${l.issue}`)}` : ''}
              {l.outcome ? ` · ${tf(`ui.war.answer.${l.outcome}`, humanize(l.outcome))}` : ''}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function Treaties({ v }: { v: FoggedView }) {
  const W = v.world;
  return (
    <section class="block" aria-label={t('ui.war.treaties')}>
      <h3>{t('ui.war.treaties')}</h3>
      {W.treaties.length === 0 ? (
        <Empty>{t('ui.war.treaties.none')}</Empty>
      ) : (
        <ul class="plain">
          {W.treaties.map((x) => (
            <li key={x.id}>
              <strong>{tf(`treaty.${x.template}`, humanize(x.template))}</strong> ·{' '}
              {x.parties
                .map((p) => (p === 'player' ? t('ui.war.you') : nationName(v, p)))
                .join(', ')}{' '}
              · {tf(`ui.war.treaty.${x.status}`, humanize(x.status))}
              {x.annex && ` · ${tf(`treaty.annex.${x.annex}`, humanize(x.annex))}`}
              {x.vote && (
                <span class="note">
                  {' '}
                  ({x.vote.yes}–{x.vote.no})
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {W.obligations.length > 0 && (
        <>
          <h4>{t('ui.war.obligations')}</h4>
          <ul class="plain">
            {W.obligations.map((o, k) => (
              <li key={k}>
                {t('ui.war.obligation')
                  .replace('{aggressor}', nationName(v, o.aggressor))
                  .replace(
                    '{victim}',
                    o.victim === 'player' ? t('ui.war.you') : nationName(v, o.victim),
                  )}{' '}
                ·{' '}
                {o.status === 'open'
                  ? tn('ui.war.due', Math.max(0, o.dueTick - v.tick))
                  : tf(`ui.war.obligation.${o.status}`, humanize(o.status))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function WorldNews({ v }: { v: FoggedView }) {
  const W = v.world;
  const recent = [...W.recent].reverse().slice(0, 8);
  return (
    <section class="block" aria-label={t('ui.war.news')}>
      <h3>{t('ui.war.news')}</h3>
      <p class="note">
        {t('ui.war.demand')
          .replace('{demand}', String(W.globalDemand))
          .replace('{drag}', String(W.demandDrag))}
      </p>
      {recent.length === 0 ? (
        <Empty>{t('ui.war.news.none')}</Empty>
      ) : (
        <ul class="plain">
          {recent.map((r, k) => (
            <li key={k}>
              <span class="mono">{r.tick}</span> · {nationName(v, r.nation)} ·{' '}
              {tf(`world.action.${r.action}`, humanize(r.action))}
              {r.target &&
                ` → ${r.target === 'player' ? t('ui.war.you') : nationName(v, r.target) || humanize(r.target)}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function WarRoomScene({ snap, send }: { snap: SessionSnapshot; send: Send }) {
  const v = snap.view;
  const ui = useContext(UiCtx);
  const asText = useAsText();
  const [hover, setHover] = useState<string | null>(null);
  const shown = v.world.nations.find((n) => n.id === hover) ?? null;
  // Open tables first, then the rest, newest first.
  const summits = [...v.world.summits].sort(
    (a, b) => Number(b.status === 'open') - Number(a.status === 'open'),
  );
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.warroom')}</h2>
        <p>{t('ui.war.hint')}</p>
      </div>
      <div class="two-col wide-left">
        <section class="block" aria-label={t('ui.war.board')}>
          {asText ? (
            <NationsText v={v} onPick={(tg) => ui.select(tg)} />
          ) : (
            <WorldBoard v={v} onHover={setHover} />
          )}
          {!asText && <p class="note">{t('ui.war.boardHint')}</p>}
        </section>
        {shown ? <NationCard v={v} n={shown} /> : <DiplomacyDesk v={v} send={send} />}
      </div>
      {shown && <DiplomacyDesk v={v} send={send} />}
      <section class="block" aria-label={t('ui.war.summits')}>
        <h3>{t('ui.war.summits')}</h3>
        {summits.length === 0 ? (
          <Empty>{t('ui.war.summits.none')}</Empty>
        ) : (
          summits.map((s) => <SummitTable key={s.id} v={v} s={s} send={send} />)
        )}
      </section>
      <div class="two-col">
        <Treaties v={v} />
        <WorldNews v={v} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// The military
// ---------------------------------------------------------------------------------------------

function Gauge({ label, value }: { label: string; value: number }) {
  return (
    <div class="gauge-row">
      <span>{label}</span>
      <div class="bar" role="img" aria-label={`${label} ${value}`}>
        <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <span class="mono">{Math.round(value)}</span>
    </div>
  );
}

/** The mission order form: a target, a mission that fits it, a branch, and a commander. */
function MissionOrders({ v, send }: { v: FoggedView; send: Send }) {
  const M = content.military.missions;
  const regions = v.verbs.targets.filter((x) => x.kind === 'region').map((x) => String(x.id));
  const targets = [
    ...v.world.nations.map((n) => ({ kind: 'nation' as const, id: n.id, label: n.name })),
    ...regions.map((r) => ({ kind: 'region' as const, id: r, label: regionName(v, r) })),
  ];
  const [target, setTarget] = useState(targets[0] ? `${targets[0].kind}|${targets[0].id}` : '');
  const [kind, id] = target.split('|') as ['nation' | 'region', string];
  const fits = M.filter((m) => (m.targets as readonly string[]).includes(kind));
  const [mission, setMission] = useState('');
  const def = fits.find((m) => m.id === mission) ?? fits[0];
  const [branch, setBranch] = useState('');
  const [commander, setCommander] = useState('');
  const queue = (): void => {
    if (!def || !id) return;
    send({
      t: 'ApplyVerb',
      verb: 'mission' as VerbId,
      actor: { kind: 'player' },
      target: refFor(v, kind, id),
      params: {
        mission: def.id,
        ...(branch && def.branches.includes(branch) ? { branch } : {}),
        ...(commander ? { commander } : {}),
      },
    });
  };
  return (
    <section class="block" aria-label={t('ui.mil.orders')}>
      <h3>{t('ui.mil.orders')}</h3>
      <label class="field">
        <span>{t('ui.mil.target')}</span>
        <select value={target} onChange={(e) => setTarget(e.currentTarget.value)}>
          {targets.map((x) => (
            <option key={`${x.kind}|${x.id}`} value={`${x.kind}|${x.id}`}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span>{t('ui.mil.mission')}</span>
        <select value={def?.id ?? ''} onChange={(e) => setMission(e.currentTarget.value)}>
          {fits.map((m) => (
            <option key={m.id} value={m.id}>
              {tf(`mission.${m.id}`, humanize(m.id))}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span>{t('ui.mil.branch')}</span>
        <select value={branch} onChange={(e) => setBranch(e.currentTarget.value)}>
          <option value="">{t('ui.mil.branch.default')}</option>
          {(def?.branches ?? []).map((b) => (
            <option key={b} value={b}>
              {branchName(b)}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span>{t('ui.mil.commander')}</span>
        <select value={commander} onChange={(e) => setCommander(e.currentTarget.value)}>
          <option value="">{t('ui.mil.commander.default')}</option>
          {v.military.commanders.map((a) => (
            <option key={a} value={a}>
              {actorName(v, a)}
            </option>
          ))}
        </select>
      </label>
      <PhaseRule v={v} phases={QUEUE_PHASES} rule="ui.war.queueRule" />
      <div class="confirm-bar">
        <p>
          <strong>{def ? tf(`mission.${def.id}`, humanize(def.id)) : '–'}</strong> →{' '}
          <strong>{targets.find((x) => `${x.kind}|${x.id}` === target)?.label ?? '…'}</strong>
        </p>
        <button class="primary" onClick={queue} disabled={!def || !id}>
          {t('ui.war.queue')}
        </button>
      </div>
    </section>
  );
}

export function MilitaryScene({ snap, send }: { snap: SessionSnapshot; send: Send }) {
  const v = snap.view;
  const m = v.military;
  const cp = m.coupProofing;
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.military')}</h2>
        <p>{t('ui.mil.hint')}</p>
      </div>
      <div class="two-col">
        <section class="block" aria-label={t('ui.mil.forces')}>
          <h3>{t('ui.mil.forces')}</h3>
          {m.branches.map((b) => (
            <article class="branch" key={b.id}>
              <h4>
                {branchName(b.id)} <span class="note mono">{b.size.toLocaleString('en')}</span>
                {b.stationedRegion && (
                  <span class="note"> · {regionName(v, b.stationedRegion)}</span>
                )}
              </h4>
              <Gauge label={t('ui.mil.quality')} value={b.quality} />
              <Gauge label={t('ui.mil.readiness')} value={b.readiness} />
              <Gauge label={t('ui.mil.equipment')} value={b.equipment} />
              <Gauge label={t('ui.mil.morale')} value={b.morale} />
            </article>
          ))}
          <dl class="kv">
            <dt>{t('ui.mil.budget')}</dt>
            <dd class="mono">{m.budgetShare}%</dd>
            <dt>{t('ui.mil.doctrine')}</dt>
            <dd>{tf(`doctrine.${m.doctrine}`, humanize(m.doctrine))}</dd>
            <dt>{t('ui.mil.conscription')}</dt>
            <dd>{tf(`conscription.${m.conscription}`, humanize(m.conscription))}</dd>
          </dl>
          {m.onOrder.length > 0 && (
            <>
              <h4>{t('ui.mil.onOrder')}</h4>
              <ul class="plain">
                {m.onOrder.map((o, k) => (
                  <li key={k}>
                    {tf(`procure.${o.item}`, humanize(o.item))} · {branchName(o.branch)} ·{' '}
                    {tn('ui.war.due', Math.max(0, o.dueTick - v.tick))}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <div class="stack">
          <section class="block" aria-label={t('ui.mil.borders')}>
            <h3>{t('ui.mil.borders')}</h3>
            <ul class="plain borders">
              {m.borders.map((b) => (
                <li key={b.nation}>
                  <span>{nationName(v, b.nation)}</span>
                  <div class="bar" role="img" aria-label={`${t('ui.war.border')} ${b.tension}`}>
                    <span style={{ width: `${b.tension}%` }} />
                  </div>
                  <span class={`rung-chip rung-${b.escalation}`}>
                    {t(`ui.war.rung.${b.escalation}`)}
                  </span>
                  {b.warCycles > 0 && <span class="note"> {tn('ui.mil.atWar', b.warCycles)}</span>}
                </li>
              ))}
            </ul>
            <p class="note">{t('ui.mil.casualties').replace('{n}', String(m.recentCasualties))}</p>
            <p class="note rung-key">
              {RUNGS.map((r) => (
                <span key={r} class={`rung-chip rung-${r}`}>
                  {t(`ui.war.rung.${r}`)}
                </span>
              ))}
            </p>
          </section>
          <MissionOrders v={v} send={send} />
        </div>
      </div>
      <div class="two-col">
        <section class="block" aria-label={t('ui.mil.operations')}>
          <h3>{t('ui.mil.operations')}</h3>
          {m.operations.length === 0 ? (
            <Empty>{t('ui.mil.operations.none')}</Empty>
          ) : (
            <ul class="plain">
              {m.operations.map((o) => (
                <li key={o.id}>
                  <span class="mono">{o.sinceTick}</span> ·{' '}
                  {tf(`mission.${o.mission}`, humanize(o.mission))} →{' '}
                  {o.nation ? nationName(v, o.nation) : regionName(v, o.region)} ·{' '}
                  {branchName(o.branch)}
                  {o.commander && ` · ${actorName(v, o.commander)}`}
                  {o.objective &&
                    ` · ${tf(`ui.mil.objective.${o.objective}`, humanize(o.objective))}`}
                  {o.casualties > 0 &&
                    ` · ${t('ui.mil.losses').replace('{n}', String(o.casualties))}`}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section class="block" aria-label={t('ui.mil.coupProofing')}>
          <h3>{t('ui.mil.coupProofing')}</h3>
          <Gauge label={t('ui.mil.cp.counterbalance')} value={cp.counterbalance} />
          <Gauge label={t('ui.mil.cp.commissars')} value={cp.commissars} />
          <Gauge label={t('ui.mil.cp.rotation')} value={cp.rotation} />
          <Gauge label={t('ui.mil.cp.patronage')} value={cp.patronage} />
          <Gauge label={t('ui.mil.cp.counterintel')} value={cp.counterintel} />
          <p class="note">{t('ui.mil.cp.scars').replace('{n}', String(cp.purgeScars))}</p>
        </section>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// The situation: crises in motion, and stepping down
// ---------------------------------------------------------------------------------------------

function Range({ label, range, of }: { label: string; range: [number, number]; of: number }) {
  const [lo, hi] = range;
  const w = (x: number): string => `${(Math.max(0, Math.min(of, x)) / Math.max(1, of)) * 100}%`;
  return (
    <div class="gauge-row">
      <span>{label}</span>
      <div class="bar range" role="img" aria-label={`${label} ${lo}–${hi}`}>
        <span style={{ marginLeft: w(lo), width: `calc(${w(hi)} - ${w(lo)})` }} />
      </div>
      <span class="mono">
        {lo}–{hi}
      </span>
    </div>
  );
}

export function SituationScene({ snap, send }: { snap: SessionSnapshot; send: Send }) {
  const v = snap.view;
  const { uprising, spill } = v.crises;
  const impeach = v.legislature.motions.filter((m) => m.kind.startsWith('impeachment'));
  const [confirm, setConfirm] = useState(false);
  const quiet = !uprising && !spill && impeach.length === 0;
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.situation')}</h2>
        <p>{t('ui.sit.hint')}</p>
      </div>
      {quiet && <Empty>{t('ui.sit.quiet')}</Empty>}
      <div class="two-col">
        {uprising && (
          <section class="block" aria-label={t('ui.sit.street')}>
            <h3>{t('ui.sit.street')}</h3>
            <p class="tag">{tf(`ui.sit.state.${uprising.state}`, humanize(uprising.state))}</p>
            <Gauge label={t('ui.sit.crowds')} value={uprising.mobilization} />
            <Gauge label={t('ui.sit.strike')} value={uprising.paralysis * 100} />
            {uprising.marks.length > 0 && (
              <ul class="plain">
                {uprising.marks.map((k) => (
                  <li key={k}>{tf(`ui.sit.mark.${k}`, humanize(k))}</li>
                ))}
              </ul>
            )}
          </section>
        )}
        {spill && (
          <section class="block" aria-label={t('ui.sit.spill')}>
            <h3>{t('ui.sit.spill')}</h3>
            <p>
              {t('ui.sit.challenger')} <strong>{actorName(v, spill.challenger)}</strong> ·{' '}
              <span class="tag">{tf(`ui.sit.state.${spill.state}`, humanize(spill.state))}</span>
            </p>
            <Range label={t('ui.sit.for')} range={spill.pledgesFor} of={spill.caucus} />
            <Range label={t('ui.sit.against')} range={spill.pledgesAgainst} of={spill.caucus} />
            <p class="note">{t('ui.sit.caucus').replace('{n}', String(spill.caucus))}</p>
          </section>
        )}
        {impeach.length > 0 && (
          <section class="block" aria-label={t('ui.sit.impeachment')}>
            <h3>{t('ui.sit.impeachment')}</h3>
            <ul class="plain">
              {impeach.map((m) => (
                <li key={m.id}>
                  {t(`motion.${m.kind}`)} ·{' '}
                  {m.voteTick <= v.tick ? t('ui.vote.now') : tn('ui.vote.in', m.voteTick - v.tick)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <section class="block resign" aria-label={t('ui.sit.resign')}>
        <h3>{t('ui.sit.resign')}</h3>
        <p class="note">{t('ui.sit.resign.hint')}</p>
        {confirm ? (
          <div class="confirm-bar">
            <p>{t('ui.sit.resign.confirm')}</p>
            <button class="primary" onClick={() => send({ t: 'Resign' })}>
              {t('ui.sit.resign.yes')}
            </button>
            <button onClick={() => setConfirm(false)}>{t('ui.sit.resign.no')}</button>
          </div>
        ) : (
          <button onClick={() => setConfirm(true)} disabled={v.phase === 'GameOver'}>
            {t('ui.sit.resign')}
          </button>
        )}
      </section>
    </>
  );
}
