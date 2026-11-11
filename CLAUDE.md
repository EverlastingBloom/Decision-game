# Mandate - CLAUDE.md

Source of truth: docs/DESIGN.md (the full spec). Read the relevant section before touching a system.
Game-direction notes (design graph of choices and consequences) live in David's Obsidian vault
(`Obsidian/Game`); the spec in this repo wins on any conflict.

## Commands

- pnpm install
- pnpm test # unit + property + integration (+ the 500-seed M1 gate, ~70 s)
- pnpm lint && pnpm typecheck
- pnpm content:build && pnpm content:lint
- pnpm sim:run --seed 42 --cycles 20 --bot random
- pnpm sim:soak --runs 500 --cycles 40
- pnpm replay:verify # golden replays in packages/testkit/replays
- pnpm determinism:golden # regenerate after any content change
- pnpm dev # client (http://localhost:5173)

## Hard rules

- packages/core is pure and deterministic: no Math.random, Date, I/O, DOM. Use named RNG streams.
- Client never imports WorldState; it reads FoggedView and sends Commands.
- All tunables live in content/ YAML, validated by zod. No magic numbers in logic.
- Every hidden modifier has a source + label. Every catastrophe has a tripwire (telegraph rule).
- Adaptive counters only act through: event weights, NPC action utility, check modifiers (all capped).
- FAFO (section 1A) outranks other guidance on how much to tell the player: no tutorials that explain discoverable mechanics, no good/bad labels on choices, every legal verb-target pair resolves.
- Log non-obvious decisions in docs/DECISIONS.md. Never remove // SPEC fields.
- Definition of Done: tests added, CI green, determinism preserved, READMEs updated.

## Environment notes

- Local Node is 18.16, so tooling is pinned to Node-18-compatible versions (Vite 5, Vitest 2, ESLint 9). CI runs Node 20.
- Windows + Git Bash: prefer the file tools over heredocs for YAML containing apostrophes, and never put backticks inside double-quoted `node -e` strings (bash substitutes them).
- Verify typecheck per package (`npx tsc --noEmit -p packages/<pkg>`); `pnpm -s typecheck | tail` hides failures.

## Current milestone

M3 - Parliament and Voting (gate passed 2026-11-11). Next: M4 - Verbs and Actors.
