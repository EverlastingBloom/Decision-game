/**
 * The key screens as text (section 18, D-148): the same views as the drawings, in tables. The
 * fog is the same too: what you do not know reads "unknown".
 */
import type { FoggedMetric, FoggedView, TargetRef } from '@mandate/core';
import type { ComponentChildren } from 'preact';
import { t, tn } from './session';
import { humanize, metricLabel, officeName, refFor, tf } from './ui';

const unknown = (): string => t('ui.text.unknown');
const whole = (x: number | null): string => (x === null ? unknown() : String(Math.round(x)));

/** "42.5 ± 2 %", or "unknown". */
export function metricText(m: FoggedMetric, unit = ''): string {
  if (m.shown === null) return unknown();
  const n = (x: number): string => String(Math.round(x * 10) / 10);
  return [n(m.shown), m.band > 0 ? `± ${n(m.band)}` : '', unit].filter(Boolean).join(' ');
}

/** A table with a caption; the first cell of a row names it. */
export function TextTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: { key: string; cells: ComponentChildren[] }[];
}) {
  return (
    <table class="grid-table text-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            {r.cells.map((c, i) =>
              i === 0 ? (
                <th key={i} scope="row">
                  {c}
                </th>
              ) : (
                <td key={i}>{c}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PartySeats({ v, onPick }: { v: FoggedView; onPick?: (tg: TargetRef) => void }) {
  const parties = [...v.parties].sort((a, b) => b.seats - a.seats);
  return (
    <TextTable
      caption={t('ui.text.seats')}
      head={[t('ui.text.party'), t('ui.text.side'), t('ui.seats')]}
      rows={parties.map((p) => ({
        key: p.id,
        cells: [
          <Pick
            key="p"
            name={p.name}
            onPick={onPick && (() => onPick(refFor(v, 'party', p.id)))}
          />,
          t(p.inGovernment ? 'ui.gov' : 'ui.opp'),
          p.seats,
        ],
      }))}
    />
  );
}

function Pick({ name, onPick }: { name: string; onPick?: (() => void) | undefined }) {
  return onPick ? (
    <button class="link" onClick={onPick}>
      {name}
    </button>
  ) : (
    <>{name}</>
  );
}

/** The Power Map and the gauges beside it. */
export function MapText({
  v,
  can,
  onPick,
}: {
  v: FoggedView;
  /** With an action in hand: may it aim at this target? Null with empty hands. */
  can: ((tg: TargetRef) => boolean) | null;
  onPick: (tg: TargetRef, at: Element) => void;
}) {
  const C = v.coalitionDetail;
  const pick = (kind: string, id: string, name: string) => {
    const tg = refFor(v, kind, id);
    return (
      <button
        key="p"
        class="link"
        disabled={can !== null && !can(tg)}
        onClick={(e) => onPick(tg, e.currentTarget)}
      >
        {name}
      </button>
    );
  };
  const untilElection = v.legislature.nextElectionTick - v.tick;
  return (
    <div class="map-text">
      <TextTable
        caption={t('ui.desk.glance')}
        head={[t('ui.text.figure'), t('ui.text.reading')]}
        rows={[
          ...Object.entries(v.nation.telemetry).map(([k, m]) => ({
            key: k,
            cells: [metricLabel(v, k), metricText(m, tf(`metric.${k}.unit`, ''))],
          })),
          {
            key: 'election',
            cells: [
              t('ui.desk.election'),
              untilElection > 0 ? tn('ui.inCycles', untilElection) : t('ui.vote.now'),
            ],
          },
        ]}
      />
      <TextTable
        caption={t('ui.map.zone.parties')}
        head={[
          t('ui.text.party'),
          t('ui.text.side'),
          t('ui.seats'),
          t('ui.map.power'),
          t('ui.map.cohesion'),
          t('ui.map.trust'),
        ]}
        rows={v.parties.map((p) => {
          const partner = C.partners.find((x) => x.party === p.id);
          return {
            key: p.id,
            cells: [
              pick('party', p.id, p.name),
              t(p.inGovernment ? 'ui.gov' : 'ui.opp'),
              p.seats,
              `${Math.round((C.power[p.id] ?? 0) * 100)}%`,
              whole(p.cohesion.shown),
              partner ? t(`trust.band.${partner.trustBand}`) : '–',
            ],
          };
        })}
      />
      <TextTable
        caption={t('ui.map.zone.factions')}
        head={[t('ui.text.faction'), t('ui.text.kind'), t('ui.map.tension')]}
        rows={v.factions.map((f) => ({
          key: f.id,
          cells: [
            pick('faction', f.id, f.name),
            tf(`faction.kind.${f.kind}`, humanize(f.kind)),
            metricText(f.tension),
          ],
        }))}
      />
      <TextTable
        caption={t('ui.text.people')}
        head={[t('ui.text.person'), t('ui.text.office'), t('ui.text.party'), t('ui.text.known')]}
        rows={v.actors
          .filter((a) => a.office !== null)
          .map((a) => ({
            key: a.id,
            cells: [
              pick(
                'actor',
                a.id,
                a.id === v.player.actorId ? `${a.name} (${t('ui.you')})` : a.name,
              ),
              a.office ? officeName(a.office) : '',
              v.parties.find((p) => p.id === a.partyId)?.name ?? '–',
              t(`ui.known.${Math.max(0, Math.min(4, a.observation))}`),
            ],
          }))}
      />
    </div>
  );
}

/** The neighbours of the War room. */
export function NationsText({ v, onPick }: { v: FoggedView; onPick: (tg: TargetRef) => void }) {
  return (
    <TextTable
      caption={t('ui.war.board')}
      head={[
        t('ui.text.nation'),
        t('ui.text.state'),
        t('ui.war.trust'),
        t('ui.war.border'),
        t('ui.war.rung'),
        t('ui.text.rumours'),
      ]}
      rows={v.world.nations.map((n) => {
        const border = v.military.borders.find((b) => b.nation === n.id);
        return {
          key: n.id,
          cells: [
            <Pick key="p" name={n.name} onPick={() => onPick(refFor(v, 'nation', n.id))} />,
            t(`world.status.${n.status}`),
            whole(n.trust),
            whole(border?.tension ?? 0),
            t(`ui.war.rung.${border?.escalation ?? 'none'}`),
            v.rumors.filter((r) => r.subject === n.id || r.subject === n.leader).length,
          ],
        };
      })}
    />
  );
}
