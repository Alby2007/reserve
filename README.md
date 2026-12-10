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

Manual saves and autosaves are files in the gitignored `.saves/` folder and need the dev server (`pnpm dev`).

Run the deterministic headless simulation:

```sh
pnpm sim --seed 42 --ticks 100000
```

Run the stress test (not part of `pnpm check` or CI). Each seed starts from a
working bank, applies random building, item, staff and settings mutations, and
checks ledger, money, seating, save/load and replay invariants every tick:

```sh
pnpm stress                          # about 10 minutes with defaults
pnpm stress --seed 1 --seeds 3 --minutes 10
```

Each seed runs two kinds of game: a 2-day chaos run with random building,
removal, room, staff and settings mutations, and a 60-day long run that changes
only settings, staff and cash orders so loans reach repayment and default.

Useful documentation lives in:

- `AGENTS.md` — rules and workflow for coding agents
- `docs/DESIGN.md` — game context and scope
- `docs/ARCHITECTURE.md` — simulation, ledger, command, and rendering architecture
