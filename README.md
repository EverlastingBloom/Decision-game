# Mandate (working title)

A single-player, pixel-art political-decision CRPG. You lead a government you do not control:
read unreliable briefings, spend scarce Attention and Capital on verbs, bargain for coalitions,
and live with consequences that surface terms later. Fictional nations and people only.

- **Spec (source of truth):** [docs/DESIGN.md](docs/DESIGN.md)
- **Status:** [docs/STATUS.md](docs/STATUS.md) · **Decisions:** [docs/DECISIONS.md](docs/DECISIONS.md)
- **Current build plan:** [docs/M11-PLAN.md](docs/M11-PLAN.md) · **Release standards:** [docs/PRODUCTION.md](docs/PRODUCTION.md)

## Layout

```text
packages/
  core/      pure deterministic simulation (no DOM, no I/O, no wall clock, no Math.random)
  content/   YAML content + zod schemas + compiler/linter
  client/    Vite + Preact, SVG and DOM (reads FoggedView, sends Commands)
  cli/       headless runner: sim, soak, replay, content tools
  testkit/   fixtures, scenario builder, golden replays, bots
```

## Quick start

```bash
pnpm install
pnpm content:build
pnpm test
pnpm sim:run --seed 42 --cycles 20 --bot random   # --nation ardesh, lunmark or sarvenia (D-131); --pack fragile_republic or brinkmanship (D-132)
pnpm sim:balance --runs 40   # survival by tier and bot (docs/BALANCE.md)
pnpm sim:adapt                # how the world learns a habit, and answers it
pnpm dev
```

Requires Node 18.16+ (CI uses Node 20) and pnpm 9.

The game ships as a Windows desktop executable (Tauri, D-053). `pnpm dev` opens the client in a
browser for development only. To run or build the desktop game you also need Rust (via rustup)
and Visual Studio Build Tools 2022 with the "Desktop development with C++" workload (MSVC x64
tools and a Windows 10/11 SDK). Run these from PowerShell or cmd, not Git Bash (its `link` shadows
the MSVC linker):

```bash
pnpm desktop:dev    # the game in a desktop window, with hot reload
pnpm desktop:build  # release build, ~3 min the first time
```

The build writes `packages/client/src-tauri/target/release/mandate.exe` (portable, needs WebView2,
which Windows 11 ships with) and the installer
`packages/client/src-tauri/target/release/bundle/nsis/Mandate_0.1.0_x64-setup.exe`.
