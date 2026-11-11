# Mandate (working title)

A single-player, pixel-art political-decision CRPG. You lead a government you do not control:
read unreliable briefings, spend scarce Attention and Capital on verbs, bargain for coalitions,
and live with consequences that surface terms later. Fictional nations and people only.

- **Spec (source of truth):** [docs/DESIGN.md](docs/DESIGN.md)
- **Status:** [docs/STATUS.md](docs/STATUS.md) · **Decisions:** [docs/DECISIONS.md](docs/DECISIONS.md)

## Layout

```text
packages/
  core/      pure deterministic simulation (no DOM, no I/O, no wall clock, no Math.random)
  content/   YAML content + zod schemas + compiler/linter
  client/    Vite + PixiJS + Preact (reads FoggedView, sends Commands)
  cli/       headless runner: sim, soak, replay, content tools
  testkit/   fixtures, scenario builder, golden replays, bots
```

## Quick start

```bash
pnpm install
pnpm content:build
pnpm test
pnpm sim:run --seed 42 --cycles 20 --bot random
pnpm dev
```

Requires Node 18.16+ (CI uses Node 20) and pnpm 9.
