# Assets and Licenses

Only original or permissively licensed assets, fonts, and audio. Record every external asset here.

| Asset                          | Path                                          | Source                          | License     | Notes                                                     |
| ------------------------------ | --------------------------------------------- | ------------------------------- | ----------- | --------------------------------------------------------- |
| Placeholder desk scene         | `packages/client/src/desk.ts`                 | Procedural (original)           | Project     | Flat-color shapes; replaced via the asset manifest in M11 |
| Pixel UI font (titles, labels) | `@fontsource/silkscreen` (bundled by Vite)    | Jason Kottke, via Fontsource    | SIL OFL 1.1 | Headings, buttons, scene rail (D-074)                     |
| Terminal font (numbers)        | `@fontsource/vt323` (bundled by Vite)         | Peter Hull, via Fontsource      | SIL OFL 1.1 | Telemetry values, ticks, chips (D-074)                    |
| Reading font (body text)       | `@fontsource/ibm-plex-sans` (bundled by Vite) | IBM, via Fontsource             | SIL OFL 1.1 | Prose, tables, options (D-074)                            |
| Scene rail icons               | `packages/client/src/icons.tsx`               | Procedural 8x8 grids (original) | Project     | Drawn as SVG rects in the scene's mood colour             |

Fonts ship inside the client bundle (no network fetch at runtime), so the desktop .exe works offline. No third-party art or audio is bundled yet.
