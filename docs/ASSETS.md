# Assets and Licenses

Only original or permissively licensed assets, fonts, and audio. Record every external asset here.

| Asset                          | Path                                                      | Source                                   | License     | Notes                                                                                                        |
| ------------------------------ | --------------------------------------------------------- | ---------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| Placeholder desk scene         | `packages/client/src/desk.ts`                             | Procedural (original)                    | Project     | Flat-color shapes; replaced via the asset manifest in M11                                                    |
| Pixel UI font (titles, labels) | `@fontsource/silkscreen` (bundled by Vite)                | Jason Kottke, via Fontsource             | SIL OFL 1.1 | Title, scene names, scene rail (D-074, D-075)                                                                |
| Number font                    | `@fontsource/ibm-plex-mono` (bundled by Vite)             | IBM, via Fontsource                      | SIL OFL 1.1 | Figures, seat counts, tabular numbers (D-075)                                                                |
| Newspaper font                 | `@fontsource/ibm-plex-serif` (bundled by Vite)            | IBM, via Fontsource                      | SIL OFL 1.1 | The papers, headlines, advisor quotes (D-075)                                                                |
| Reading font (body text)       | `@fontsource/ibm-plex-sans` (bundled by Vite)             | IBM, via Fontsource                      | SIL OFL 1.1 | Prose, tables, options (D-074)                                                                               |
| Scene rail icons               | `packages/client/src/icons.tsx`                           | Procedural 8x8 grids (original)          | Project     | Drawn as SVG rects in the scene's mood colour                                                                |
| Logo, wordmark and app icons   | `art/src/logo/final/`, `packages/client/src-tauri/icons/` | Original (`art/scripts/logo-ballot.cjs`) | Project     | 3D pixel ballot box; icons drawn natively at 16, 24 and 32 px (D-091)                                        |
| Global palette                 | `packages/content/art/palette.json`                       | Original (`art/scripts/palette.cjs`)     | Project     | 32 colours, 8 scene subsets, colourblind-checked (D-095)                                                     |
| Character busts                | `art/src/busts/`                                          | Original (`art/scripts/busts.cjs`)       | Project     | 12 archetypes, 64x64, seeded, "lit" style (D-095); in the game via `packages/client/src/portrait.ts` (D-096) |
| Music and sound effects        | `packages/client/src/audio/synth.ts`                      | Procedural (original)                    | Project     | Made at run time from oscillators and noise; no recordings (D-150)                                           |

Fonts ship inside the client bundle (no network fetch at runtime), so the desktop .exe works offline. No third-party art or audio is bundled yet.
