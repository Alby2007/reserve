# Reserve

Reserve is a 2D top-down bank management game inspired by Prison Architect. This repository
contains a deterministic simulation core, instant tile-based construction, a thin browser shell,
replay verification, tests, and CI.

## Requirements

- Node.js 24 or newer
- pnpm 11 or newer (the exact version is pinned in `package.json`)

## Quick start

```sh
pnpm install
pnpm check
pnpm build
```

Run the browser shell:

```sh
pnpm dev
```

Run the deterministic headless simulation:

```sh
pnpm sim --seed 42 --ticks 100000
```

Useful documentation lives in:

- `AGENTS.md` — rules and workflow for coding agents
- `docs/DESIGN.md` — game context and scope
- `docs/ARCHITECTURE.md` — simulation, ledger, command, and rendering architecture
