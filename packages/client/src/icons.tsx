/**
 * Procedural 8x8 pixel icons for the scene rail (section 18: placeholders first, no art files).
 * Each icon is a grid of characters: '#' is the mood colour, '+' the ink colour, '.' empty.
 */
const ICONS: Record<string, string[]> = {
  // M10 slice 7: the World room (a globe with a meridian).
  warroom: [
    '..####..',
    '.#+##+#.',
    '#+.##.+#',
    '########',
    '#+.##.+#',
    '#+.##.+#',
    '.#+##+#.',
    '..####..',
  ],
  desk: [
    '........',
    '.++.....',
    '.++..##.',
    '########',
    '#......#',
    '#......#',
    '#......#',
    '........',
  ],
  briefing: [
    '.######.',
    '.#++++#.',
    '.#....#.',
    '.#+++.#.',
    '.#....#.',
    '.#++++#.',
    '.######.',
    '........',
  ],
  parliament: [
    '...##...',
    '..####..',
    '.######.',
    '........',
    '.+.+.+..',
    '.+.+.+..',
    '########',
    '........',
  ],
  intel: [
    '..####..',
    '.#++++#.',
    '#+####+#',
    '#+#++#+#',
    '#+####+#',
    '.#++++#.',
    '..####..',
    '........',
  ],
  press: [
    '########',
    '#++++++#',
    '#......#',
    '#+++.++#',
    '#+++.++#',
    '#......#',
    '########',
    '........',
  ],
  notebook: [
    '.######.',
    '.#+++.#.',
    '.#....#.',
    '.#+++.#.',
    '.#..+.#.',
    '.#.+..#.',
    '.######.',
    '........',
  ],
  cabinet: [
    '.+.++.+.',
    '.+.++.+.',
    '........',
    '########',
    '#......#',
    '########',
    '.+.++.+.',
    '.+.++.+.',
  ],
  negotiation: [
    '........',
    '+......#',
    '++....##',
    '.++++##.',
    '..####..',
    '........',
    '.######.',
    '........',
  ],
  laws: [
    '..####..',
    '.#++++#.',
    '.#....#.',
    '.#+++.#.',
    '.#....#.',
    '.#+++.#.',
    '..####..',
    '........',
  ],
  actions: [
    '....##..',
    '...##...',
    '..##....',
    '.######.',
    '....##..',
    '...##...',
    '..#.....',
    '........',
  ],
};

/** Action-wheel category glyphs (D-088), same 8x8 grid. Pictures of the act, never a verdict. */
const CATEGORY_ICONS: Record<string, string[]> = {
  influence: [
    '.######.',
    '#++++++#',
    '#+....+#',
    '#++++++#',
    '.######.',
    '..##....',
    '.#......',
    '........',
  ],
  communication: [
    '......#.',
    '....###.',
    '##.####.',
    '#+#####.',
    '#+#####.',
    '##.####.',
    '....###.',
    '......#.',
  ],
  deception: [
    '........',
    '########',
    '#++##++#',
    '#..##..#',
    '########',
    '.######.',
    '..####..',
    '........',
  ],
  transaction: [
    '..####..',
    '.#++++#.',
    '#++##++#',
    '#+#++++#',
    '#++##++#',
    '#++++#+#',
    '.#+##+#.',
    '..####..',
  ],
  patronage: [
    '........',
    '#..#..#.',
    '##.#.##.',
    '#######.',
    '#+#+#+#.',
    '#######.',
    '........',
    '........',
  ],
  management: [
    '..##....',
    '.####...',
    '.#..###.',
    '.#++..#.',
    '.#....#.',
    '.#++..#.',
    '.######.',
    '........',
  ],
  accommodation: [
    '........',
    '.##..##.',
    '#++##++#',
    '#++++++#',
    '.#++++#.',
    '..#++#..',
    '...##...',
    '........',
  ],
  procedure: [
    '.######.',
    '.#++++#.',
    '..#++#..',
    '...##...',
    '..#..#..',
    '.#.++.#.',
    '.######.',
    '........',
  ],
  lawmaking: [
    '.######.',
    '#+....+#',
    '.#++++#.',
    '.#....#.',
    '.#+++.#.',
    '.#....#.',
    '#+....+#',
    '.######.',
  ],
  legal: [
    '...##...',
    '########',
    '.#....#.',
    '###..###',
    '+++..+++',
    '...##...',
    '..####..',
    '........',
  ],
  coercion: [
    '........',
    '.#.#.#..',
    '########',
    '#++++++#',
    '#++++++#',
    '.######.',
    '..####..',
    '........',
  ],
  force: [
    '########',
    '#++++++#',
    '#++##++#',
    '#+####+#',
    '.#+##+#.',
    '.#++++#.',
    '..#++#..',
    '...##...',
  ],
  information: [
    '.####...',
    '#++++#..',
    '#+..+#..',
    '#+..+#..',
    '#++++#..',
    '.#####..',
    '.....##.',
    '......##',
  ],
  probe: [
    '..####..',
    '.#++++#.',
    '.#+..+#.',
    '....+#..',
    '...+#...',
    '........',
    '...##...',
    '........',
  ],
  dossier: [
    '.###....',
    '########',
    '#++++++#',
    '#+....+#',
    '#++++++#',
    '#+....+#',
    '########',
    '........',
  ],
};

function cells(rows: string[]): { x: number; y: number; ink: boolean }[] {
  const out: { x: number; y: number; ink: boolean }[] = [];
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '#' || ch === '+') out.push({ x, y, ink: ch === '+' });
    }),
  );
  return out;
}

/**
 * A category glyph drawn inside an SVG (the wheel): a `<g>` of size `size`, centred on (x, y).
 * Unknown categories fall back to the probe glyph.
 */
export function CategoryGlyph({
  name,
  x,
  y,
  size,
}: {
  name: string;
  x: number;
  y: number;
  size: number;
}) {
  const rows = CATEGORY_ICONS[name] ?? CATEGORY_ICONS['probe'] ?? [];
  const k = size / 8;
  return (
    <g
      transform={`translate(${x - size / 2} ${y - size / 2}) scale(${k})`}
      shape-rendering="crispEdges"
      aria-hidden="true"
    >
      {cells(rows).map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width="1"
          height="1"
          class={c.ink ? 'glyph-ink' : 'glyph-mood'}
        />
      ))}
    </g>
  );
}

export function PixelIcon({ name }: { name: string }) {
  const rows = ICONS[name] ?? ICONS['desk'] ?? [];
  const cells: { x: number; y: number; ink: boolean }[] = [];
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '#' || ch === '+') cells.push({ x, y, ink: ch === '+' });
    }),
  );
  return (
    <svg class="ico" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width="1"
          height="1"
          fill={c.ink ? 'var(--ink)' : 'var(--mood)'}
        />
      ))}
    </svg>
  );
}
