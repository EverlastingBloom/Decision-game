# Mandate - CLAUDE.md

Source of truth: docs/DESIGN.md (the full spec). Read the relevant section before touching a system.
Game-direction notes (design graph of choices and consequences) live in the user's Obsidian vault
(`%USERPROFILE%\OneDrive\Desktop\Obsidian\Game`); the spec in this repo wins on any conflict. The vault is user-edited: change notes one
at a time (append or replace in place), never regenerate or overwrite it, and add or link notes when a new
system or piece of content lands.
Ship-quality standards, the gap register, and the alpha/beta/RC gate checklists: `docs/PRODUCTION.md`.

Art, characters, logo, and 3D pixel art assets: the creative role and its rules are in `art/CLAUDE.md`.

## Commands

- pnpm install
- pnpm test # fast tier: unit + property + integration + smoke-size gates (~50 s, D-108)
- pnpm test:gates # gate tier: the same files with every milestone gate and statistical band at full size (~3 min); run before each commit
- pnpm vitest related <file> / pnpm vitest --changed # just the tests touching what you edited
- pnpm ci # typecheck, lint, content build+lint, gate tier, replay:verify
- pnpm lint && pnpm typecheck
- pnpm content:build && pnpm content:lint
- pnpm sim:run --seed 42 --cycles 20 --bot random
- pnpm sim:soak --runs 500 --cycles 40
- pnpm sim:balance --runs 40 # survival by tier and bot vs the section 17 targets (bots: competent, random, habitual[:style], oracle, passive; ~6 min on 8 workers, --jobs N, D-110)
- pnpm sim:adapt # habit bots: how fast each observer learns, which counters fire (section 16)
- pnpm replay:verify # golden replays in packages/testkit/replays
- pnpm determinism:golden # after a rules change under packages/content (any .yaml but strings/, D-135), then re-record both replays:
- pnpm replay:record --seed 1 --cycles 20 && pnpm replay:record --seed 2 --cycles 40
- pnpm dev # client in a browser, dev harness only (http://localhost:5173)
- pnpm desktop:dev # the game in a desktop window (needs Rust)
- pnpm desktop:build # release .exe + NSIS installer in packages/client/src-tauri/target/release

## Packages

- core: the pure, deterministic engine. Shape changes bump the state version and add a migration.
- content: YAML tunables, zod schemas, and UI strings (`strings/en.yaml`). Every `.yaml` edit changes the content hash (PNGs and `palette.json` don't).
- cli: the sim, replay and content scripts behind the pnpm commands.
- client: Preact UI drawn with SVG and DOM (`pixi.js` and `desk.ts` are unused leftovers), Tauri shell in src-tauri.
- testkit: shared test helpers, golden replays, and `loadContent`, which honours `MANDATE_CONTENT_ROOT`.

## Working alongside other sessions

- The Design (client) and art sessions edit this checkout too. Stage your own files by path, never `git add -A`.
- D-numbers are shared: read the last one in docs/DECISIONS.md right before writing a new one.
- If another session has uncommitted edits under packages/content, run goldens, replays and tests against a scratch copy of HEAD's content with `MANDATE_CONTENT_ROOT=<copy>`.

## Hard rules

- packages/core is pure and deterministic: no Math.random, Date, I/O, DOM. Use named RNG streams.
- Client never imports WorldState; it reads FoggedView and sends Commands.
- All tunables live in content/ YAML, validated by zod. No magic numbers in logic.
- Every hidden modifier has a source + label. Every catastrophe has a tripwire (telegraph rule).
- Adaptive counters only act through: event weights, NPC action utility, check modifiers (all capped).
- FAFO (section 1A) outranks other guidance on how much to tell the player: no tutorials that explain discoverable mechanics, no good/bad labels on choices, every legal verb-target pair resolves.
- Log non-obvious decisions in docs/DECISIONS.md. Never remove // SPEC fields.
- Definition of Done: tests added (a regression test for every bug fix), CI green, determinism preserved, player-facing text through `t()`, a release build (`pnpm desktop:build`) checked for client work, and the touched package READMEs and `docs/PRODUCTION.md` gap rows updated in the same commit.

## Platform

- The shipped game is a Windows desktop .exe (Tauri over WebView2), not a website (D-053). `pnpm dev` in a browser is only the dev harness. The shell is in `packages/client/src-tauri` (D-054).
- Client code must not assume a web host: saves go through `StorageAdapter`, never `localStorage`; no URL routing or tab behavior.
- The .exe builds and runs (D-086). It should feel like a game, not a web page (D-088): targets open the action wheel on a left click, native scrollbars stay hidden (`scrollbars.ts` draws the game's own), and no browser menus, selection, or shortcuts. Check UI changes in the .exe (`pnpm desktop:dev`) or in Edge (Playwright `channel: 'msedge'`, same engine as WebView2), not only the dev browser.
- The action wheel sends empty params, so a new param-driven verb needs a content default.
- Dev-only tools stay behind `import.meta.env.DEV`. Dev build keys: F9 opens the Dossier Inspector, F10 ends the run.

## Ship-quality rules

Gap register, gate checklists and the S1-S4 severity table: `docs/PRODUCTION.md`.

- Saves: a shape change bumps `STATE_VERSION` with a migration and an old-fixture test. A save from other rules loads with a notice (D-135); never remove a content id a save can hold, mark it `deprecated: true` (`ids.lock.json`). Never rename or reshape a `StorageAdapter` key without a versioned key and a read path for the old one (`mandate.settings` is the one unversioned key).
- S1 bugs (crash, save loss, determinism break, soft-lock) come before feature work.
- Text: no literals in components, no sentences built by concatenation (use parameters), no clipping at 200% UI scale.
- New screens: keyboard reachable, `reduceMotion` respected, colour never the only signal.
- No network calls anywhere; no new Tauri capability (today: `core:default`, `core:window:allow-close`) without a D-entry. `csp: null` is a release blocker, so add no inline scripts or remote URLs.
- Scope is frozen at alpha (end of M10): sections 23 (Expansion Roadmap) and 24 (Backlog) wait for after M12 unless the user moves an item in with a D-number.

## Environment notes

- Local Node is 18.16, so tooling is pinned to Node-18-compatible versions (Vite 5, Vitest 2, ESLint 9). CI runs Node 20.
- Windows + Git Bash: prefer the file tools over heredocs for YAML containing apostrophes, and never put backticks inside double-quoted `node -e` strings (bash substitutes them).
- Run `pnpm desktop:*` from PowerShell or cmd, not Git Bash: Git Bash's `/usr/bin/link` shadows MSVC `link.exe`. Rust lives in `%USERPROFILE%\.cargo\bin`.
- Verify typecheck per package (`npx tsc --noEmit -p packages/<pkg>`); `pnpm -s typecheck | tail` hides failures.

## Current milestone

M11 - Content, Balance, Art, Audio, Polish (plan D-124). Slices 1 to 5 are done; the detailed plan for 6 to 8 is `docs/M11-PLAN.md`: read your sub-slice there before you start it. M10's alpha checklist waits only for the user's release-.exe playtest. Slice progress lives in docs/STATUS.md.
