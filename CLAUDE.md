# Mandate - CLAUDE.md

Source of truth: docs/DESIGN.md (the full spec). Read the relevant section before touching a system.
Game-direction notes (design graph of choices and consequences) live in David's Obsidian vault
(`Obsidian/Game`); the spec in this repo wins on any conflict.

Art, characters, logo, and 3D pixel art assets: the creative role and its rules are in `art/CLAUDE.md`.

## Commands

- pnpm install
- pnpm test # fast tier: unit + property + integration + smoke-size gates (~50 s, D-108)
- pnpm test:gates # gate tier: the same files with every milestone gate and statistical band at full size (~3 min); run before each commit
- vitest related <file> / vitest --changed # just the tests touching what you edited
- pnpm lint && pnpm typecheck
- pnpm content:build && pnpm content:lint
- pnpm sim:run --seed 42 --cycles 20 --bot random
- pnpm sim:soak --runs 500 --cycles 40
- pnpm sim:balance --runs 40 # survival by tier and bot vs the section 17 targets (bots: competent, random, habitual[:style], oracle, passive; ~6 min on 8 workers, --jobs N, D-110)
- pnpm sim:adapt # habit bots: how fast each observer learns, which counters fire (section 16)
- pnpm replay:verify # golden replays in packages/testkit/replays
- pnpm determinism:golden # regenerate after any content change
- pnpm dev # client in a browser, dev harness only (http://localhost:5173)
- pnpm desktop:dev # the game in a desktop window (needs Rust)
- pnpm desktop:build # release .exe + NSIS installer in packages/client/src-tauri/target/release

## Hard rules

- packages/core is pure and deterministic: no Math.random, Date, I/O, DOM. Use named RNG streams.
- Client never imports WorldState; it reads FoggedView and sends Commands.
- All tunables live in content/ YAML, validated by zod. No magic numbers in logic.
- Every hidden modifier has a source + label. Every catastrophe has a tripwire (telegraph rule).
- Adaptive counters only act through: event weights, NPC action utility, check modifiers (all capped).
- FAFO (section 1A) outranks other guidance on how much to tell the player: no tutorials that explain discoverable mechanics, no good/bad labels on choices, every legal verb-target pair resolves.
- Log non-obvious decisions in docs/DECISIONS.md. Never remove // SPEC fields.
- Definition of Done: tests added, CI green, determinism preserved, READMEs updated.

## Platform

- The shipped game is a Windows desktop .exe (Tauri over WebView2), not a website (D-053). `pnpm dev` in a browser is only the dev harness. The shell is in `packages/client/src-tauri` (D-054).
- Client code must not assume a web host: saves go through `StorageAdapter`, never `localStorage`; no URL routing or tab behavior.
- The .exe builds and runs (D-086). It should feel like a game, not a web page (D-088): targets open the action wheel on a left click, native scrollbars stay hidden (`scrollbars.ts` draws the game's own), and no browser menus, selection, or shortcuts. Check UI changes in the .exe (`pnpm desktop:dev`) or in Edge (Playwright `channel: 'msedge'`, same engine as WebView2), not only the dev browser.

## Environment notes

- Local Node is 18.16, so tooling is pinned to Node-18-compatible versions (Vite 5, Vitest 2, ESLint 9). CI runs Node 20.
- Windows + Git Bash: prefer the file tools over heredocs for YAML containing apostrophes, and never put backticks inside double-quoted `node -e` strings (bash substitutes them).
- Run `pnpm desktop:*` from PowerShell or cmd, not Git Bash: Git Bash's `/usr/bin/link` shadows MSVC `link.exe`. Rust lives in `%USERPROFILE%\.cargo\bin`.
- Verify typecheck per package (`npx tsc --noEmit -p packages/<pkg>`); `pnpm -s typecheck | tail` hides failures.

## Current milestone

M10 - Military and Foreign Policy (plan D-104; M9 done 2026-11-14, D-103).
