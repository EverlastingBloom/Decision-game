/**
 * Procedural 8x8 pixel icons for the scene rail (section 18: placeholders first, no art files).
 * Each icon is a grid of characters: '#' is the mood colour, '+' the ink colour, '.' empty.
 */
const ICONS: Record<string, string[]> = {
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
