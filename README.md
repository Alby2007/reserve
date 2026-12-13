# Reserve

Reserve is a 2D top-down bank-management game inspired by Prison Architect. The repository
contains a deterministic simulation core, a Vite/PixiJS/React browser shell, headless replay
verification, stress and measurement harnesses, tests, and CI.

Play is currently limited to Ashcombe and one visible branch. The simulation model is
branch-aware, but browser play displays and commands only `branch-1`.

## What is implemented

- A county-map new-game screen with five towns shown. Only Ashcombe can currently start; the
  player chooses one of its two permanent plots and whether the regulator is enabled. Both
  choices are fixed for that save.
- Immediate tile-based construction for foundations, paving, walls, doors and vault doors;
  object placement for counters, desks, chairs, safes and filing cabinets; room assignment;
  quoted placement ghosts; selective selling, demolition and bulldozing. Build previews warn
  when a layout change would stop a working teller counter or loan desk from working;
  non-working counters and desks carry amber markers, and non-working counters are counted in
  the header.
- Branch opening and trading rules: a valid banking hall, vault and records office, hired
  staff, teller shifts, loan-officer interviews, staff candidate slots, quality ratings,
  rarity and wages.
- Savings and current accounts with player-controlled rates, fees and service switches.
  Physical cash is tracked separately in central-bank reserves, vaults, teller drawers,
  carried cash and in-transit shipments. Cash operations include scheduled orders, collections,
  rush deliveries, standing vault-cash rules, withdrawal-notice thresholds and a crisis daily
  cash limit.
- Personal loans driven by a persistent borrower population: hidden creditworthiness and means,
  noisy loan-officer assessments, credit memory, per-band rates and caps, strictness, minimum
  reserves, repayment, default, write-off and delayed partial recovery.
- A living town: named people with personalities, moods, livelihoods and trust; day kinds and
  weather; a local economy cycle and livelihood shocks; Castlegate Building Society's price
  reviews, saver offers and part moves; joining, leaving, switching, a town log with reasons,
  and visible bank-run dynamics.
- Failure and pressure systems: the regulator's own-money cushion rules, insolvency warnings
  and administration, emergency central-bank borrowing secured on the loan book, calls and loan
  seizure. The regulator can be disabled for a free-run game; insolvency still applies.
- Versioned JSON saves, deterministic world hashes and command-log replay export/verification.

## Requirements

- Node.js 24 or newer
- pnpm 11 or newer (the exact version is pinned by the `packageManager` field in
  `package.json`)

## Quick start

```sh
pnpm install
pnpm check
pnpm build
```

Run the browser shell and open the local URL printed by Vite:

```sh
pnpm dev
```

Useful browser controls:

- Space pauses/resumes; `1`, `2` and `3` select 1x, 2x and 4x speed. Empty overnight periods
  fast-forward automatically while nobody is on the plot.
- WASD or arrow keys pan; the mouse wheel zooms. Mouse buttons never pan the camera.
- `R` rotates item facing or toggles door orientation when a placement tool is armed.
- Escape backs out one layer at a time. During a drag, Escape or right-click cancels before
  anything commits; a clean right-click otherwise deselects the active tool.

## Verification and ordinary development commands

| Command          | Purpose                                                             |
| ---------------- | ------------------------------------------------------------------- |
| `pnpm check`     | Typecheck, ESLint, Prettier check and the Vitest suite              |
| `pnpm typecheck` | Typecheck the sim, game, scripts and tests                          |
| `pnpm lint`      | Run ESLint and check Prettier formatting                            |
| `pnpm test`      | Run the Vitest suite                                                |
| `pnpm build`     | Build `@reserve/sim` and then the browser app                       |
| `pnpm format`    | Apply Prettier formatting                                           |
| `pnpm dev`       | Run the Vite browser shell with local-save and local-art middleware |

`pnpm check` must pass before a PR. CI additionally runs `pnpm build` on Node.js 24 after a
frozen-lockfile install.

## Headless simulation and replay

Run a seeded world without the browser:

```sh
pnpm sim --seed 42 --ticks 100000
```

Verify an exported replay file:

```sh
pnpm sim --replay path/to/replay.json
```

The browser's Export replay action writes the initial config, complete command log, final tick,
save version and expected world hash. The replay runner rebuilds the world from tick 0 and exits
nonzero if the hash differs. Replay files from other save versions are rejected. Both commands
build `@reserve/sim` first through the root script.

## Stress test

Run the long deterministic stress test (not part of `pnpm check` or CI):

```sh
pnpm stress
pnpm stress --seed 1 --seeds 3 --minutes 10
```

Defaults are seed 1, 12 seeds and a 10-minute stop-before-the-next-seed limit. Each seed runs:

1. a two-day chaos game starting from a working bank, with random building, item, room, staff
   and settings mutations; and
2. a 60-day long game that keeps the building intact and changes only settings, staff and cash
   orders, so loans reach repayment and default.

The harness checks ledger, money, account, vault, town and people invariants during every tick,
including chair-sharing and loan-queue tile-sharing rules; independently checks loan approval
and midnight repayment rules; periodically round-trips saves and steps restored copies forward
in lockstep; and finally replays the whole command log. It also reports a fixed 100,000-tick
timing run.

## Measurement and evidence harnesses

These root commands are analysis/evidence tools rather than ordinary checks. They can be long or
parallel-intensive and are not part of CI. Each builds `@reserve/sim` before running.

| Command                 | Purpose                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| `pnpm pace`             | Measure customer/account pace over fixed seeds, plots and service mixes |
| `pnpm economy`          | Compare deterministic economic play styles and sensitivity variants     |
| `pnpm loanbook`         | Measure loan demand, unit economics, defaults, recoveries and policies  |
| `pnpm staffstats`       | Emit a JSON staff-rating value sweep                                    |
| `pnpm cashrule`         | Produce paired evidence for the standing vault-cash rule                |
| `pnpm cashrule:drawers` | Measure how drawer refill demand interacts with the cash rule           |

Useful options are documented in the scripts themselves; for example:

```sh
pnpm economy --seeds 3 --sensitivity-seeds 1 --workers 4 --horizon 56
pnpm economy --replay path/to/exported-replay.json
pnpm loanbook --smoke
pnpm staffstats --seeds 2 --workers 4
```

`pnpm economy --replay` analyses an exported game replay and reports daily economics and hash
agreement; it is separate from the dedicated `pnpm sim --replay` hash verifier.

Other one-off evidence scripts live in `scripts/` alongside their shared harness code. When
running one directly with `node scripts/<name>.ts`, build the sim first with
`pnpm --filter @reserve/sim build` (`pnpm build` also works).

## Saves

Manual saves and autosaves are JSON files in the gitignored `.saves/` directory. They are
available only through the dev server (`pnpm dev`), because a Vite middleware provides the local
save API. In a mounted game the shell autosaves on a five-minute real-time schedule; the three
newest autosaves are kept, while manual saves are not pruned. Loaded games start paused with
the saved non-zero speed as their resume speed.

Saves are versioned exactly. Files written by an older save version remain listed and can be
deleted, but they are not migrated or loadable.

## Optional local art

For personal use, the dev server can read an exact allow-list of files from the owner's local
Prison Architect data folder at `.artifacts/prison-architect-assets/main/data`, plus the
gitignored `.artifacts/people-picks.json`. Nothing is copied into `public/` or `dist/`, and no
art is committed. Open `/?art` while `pnpm dev` is running to preview and choose local art.
Missing or malformed art falls back to the normal flat-colour rendering with a console warning.

## Repository layout

- `packages/sim` — deterministic, headless simulation core. Its public interface is
  `packages/sim/src/index.ts`; `packages/sim/export-inventory.txt` pins that export surface.
- `packages/game` — Vite browser shell: PixiJS world canvas plus React HUD and screens.
- `scripts` — headless runner, stress test and economy/evidence harnesses.
- `tests` — Vitest tests shared across the workspace, including determinism and architecture
  ratchets.
- `docs` — design, architecture, debt register, feature briefs and measurement evidence.
- `.github/workflows` — continuous integration.

## Architecture in brief

The authoritative details are in `docs/ARCHITECTURE.md`; the enforced rules are:

- `packages/sim` never imports the game package, React, PixiJS or DOM APIs, and never uses
  wall-clock time, timers or `Math.random`. Simulation randomness comes from seeded PRNG state
  in the world.
- World state is plain JSON-safe data. One tick is one in-game minute; base 1x speed is five
  ticks per second, with pause, 1x, 2x and 4x selectable in the browser.
- UI actions change the world only through commands, while time advances through `step`.
  Rendering is read-only, and rejected commands leave the world unchanged.
- Money is integer pence in the branded `Money` type, and money movement goes through the
  double-entry ledger.
- `tests/simArchitecture.test.ts` pins the sim export surface and ratchets module cycles and
  deep imports into simulation internals.

## Documentation map

- `AGENTS.md` — architectural constraints, branch/PR rules and verification workflow
- `docs/DESIGN.md` — game context, current rules as built and planned direction
- `docs/ARCHITECTURE.md` — detailed simulation, ledger, command, save/replay and rendering
  architecture
- `docs/DEBT.md` — verified architecture/engineering debt register
- `docs/briefs/` — feature and bug-fix briefs
- `docs/evidence/` — measurement output, screenshots and replay evidence
- `docs/playtest-notes-2026-12-12.md` and `docs/lean-bank-findings.md` — dated playtest and
  economy findings
