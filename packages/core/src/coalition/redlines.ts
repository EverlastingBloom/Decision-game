/**
 * Party red lines at world generation (section 9). Authored policy red lines come from the
 * nation template; partner red lines ("will not govern with X") are drawn for pairs of parties
 * far apart in ideology. Either kind may start hidden: the player sees "?" until probed.
 * All draws use the 'coalition' stream in sorted order, so world generation stays stable.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { RngStream } from '../rng';
import type { PartyId } from '../state/ids';
import type { Party, RedLine } from '../state/types';
import { ideologyDistance } from '../politics/elections';

interface PoolEntry {
  short: string;
  redLines?: { id: string; target: string }[];
}

export function seedRedLines(
  parties: Record<PartyId, Party>,
  pool: readonly PoolEntry[],
  content: ContentBundle,
  r: RngStream,
): void {
  const def = content.coalition.redLines;
  const ids = (Object.keys(parties) as PartyId[]).sort();
  const byShort = new Map(pool.map((e) => [e.short, e]));
  for (const id of ids) {
    const party = parties[id];
    if (!party) continue;
    const lines: RedLine[] = [];
    for (const rl of byShort.get(party.short)?.redLines ?? []) {
      lines.push({
        id: rl.id,
        labelKey: `redline.${rl.id}`,
        kind: 'policy',
        target: rl.target,
        hidden: r.next() < def.hiddenChance,
      });
    }
    for (const other of ids) {
      const o = parties[other];
      if (other === id || !o) continue;
      if (ideologyDistance(party.ideology, o.ideology) < def.partnerDistance) continue;
      if (r.next() >= def.partnerChance) continue;
      lines.push({
        id: `partner_${other.replace(/^party:/, '')}`,
        labelKey: 'redline.partner',
        kind: 'partner',
        target: other,
        hidden: r.next() < def.hiddenChance,
      });
    }
    party.redLines = lines;
  }
}
