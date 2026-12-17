/**
 * M11 slice 4 (D-127): section 19's content inventory. Every type holds its MVP floor, except the
 * gaps named here; a gap that closes must leave this list, so the record stays honest. The v1
 * targets are the M11 gate; `pnpm content:lint` prints how far each type is from them.
 */
import { describe, expect, it } from 'vitest';
import { compileContent, contentInventory, CONTENT_ROOT } from '@mandate/content/loader';

/** Below the MVP floor today, with the slice that closes each. */
const BELOW_MVP: Record<string, string> = {
  'Bill templates': 'M11 slice 4b: pre-made bills on the draft screen (section 9)',
};

describe('content inventory (section 19)', () => {
  const r = compileContent(process.env['MANDATE_CONTENT_ROOT'] ?? CONTENT_ROOT);
  const rows = contentInventory(r.data!);

  it('every type that is content holds its MVP floor, or is a named gap', () => {
    expect(r.errors).toEqual([]);
    for (const row of rows) {
      if (row.have === null) continue;
      if (row.type in BELOW_MVP) expect(row.have, row.type).toBeLessThan(row.mvp);
      else expect(row.have, row.type).toBeGreaterThanOrEqual(row.mvp);
    }
  });

  it('archetypes and synergies reach v1', () => {
    const at = (type: string) => rows.find((x) => x.type === type)!;
    expect(at('Personality archetypes').have).toBeGreaterThanOrEqual(
      at('Personality archetypes').v1,
    );
    expect(at('Synergy rules').have).toBeGreaterThanOrEqual(at('Synergy rules').v1);
  });
});
