# Rules for agents working on Reserve

These rules are architectural constraints, not preferences. Keep changes small and explicit.

## Non-negotiable simulation rules

1. `packages/sim` never imports `packages/game`, PixiJS, React, or DOM APIs. Its TypeScript
   configuration excludes DOM types and ESLint rejects forbidden imports.
2. `packages/sim` never uses `Math.random`, `Date`, `performance`, or timers. Simulation
   randomness must come from the seeded PRNG state stored in the world.
3. World state is plain JSON-safe data only: no class instances, `Map`, `Set`, `undefined`,
   `NaN`, or `Infinity`.
4. UI code changes the world only by sending commands. Rendering is read-only.
5. Money is integer pence in the branded `Money` type. Every money movement goes through the
   double-entry ledger.
6. Commands that fail validation must not mutate the world and must return a rejection event
   with a reason.

## Commands

- `pnpm install` — install workspace dependencies.
- `pnpm check` — typecheck, lint, format-check, and run tests. This must pass before a PR.
- `pnpm build` — build the simulation package and browser app.
- `pnpm dev` — run the browser shell (the player's saves in `.saves/`).
- `pnpm dev:sandbox` — run the browser shell for tests and verification: saves go to
  `.saves-sandbox/` on fixed port 5174, never touching `.saves/`.
- `pnpm sim --seed 42 --ticks 100000` — run the headless simulation.
- `pnpm format` — apply Prettier formatting.

Use the pnpm version pinned in `package.json`; pnpm can provision it automatically from the
`packageManager` field.

## Local verification rules

- Every browser check, playtest or script that runs the game uses `pnpm dev:sandbox`, never
  `pnpm dev`.
- Never write to, rename or delete anything in `.saves/`. Copying a save out of `.saves/` into
  the sandbox to test loading it is fine.
- Never edit, reformat or delete an untracked file you didn't create in this piece of work. It
  is the player's.

## Folder layout

- `packages/sim` — deterministic, headless simulation core. Its public interface is
  `packages/sim/src/index.ts`.
- `packages/game` — Vite browser shell: PixiJS world canvas plus React HUD.
- `scripts` — repository-level executable scripts, currently the headless runner.
- `tests` — Vitest tests shared across the workspace.
- `docs` — design and architecture documentation.
- `.github/workflows` — continuous integration.

## Branch and PR conventions

- Do not work directly on `main` except for an intentionally minimal initial commit.
- Use short branches such as `m1-grid` or `fix-ledger-overflow`.
- One focused piece of work per PR. Do not merge your own PR unless the user explicitly asks.
- PR descriptions must include a summary, test plan, and justification for every new direct
  dependency.
- Do not commit secrets, local machine paths, or unrelated generated files. Lockfiles are
  committed.

### Standing rule: extraction per feature cycle

Architecture improves continuously or not at all. Every feature or bug-fix cycle
leaves module structure at least slightly better than it found it: when the work
touches tangled modules, extract one cohesive piece — a pure helper, a query, a small
module — rather than adding new coupling. Extractions are small, behaviour-identical
code motion inside the same PR or a companion one, never a big-bang rewrite. If a
cycle honestly could not improve structure, say so in the PR description rather than
extracting for the sake of it.

### Standing rule: docs-regression PR checklist

Every PR description answers, in one line each:

1. **Docs impact** — does this change anything `docs/DESIGN.md` or
   `docs/ARCHITECTURE.md` claims? If yes, the doc update is in this PR; if no, say
   "verified — no doc claims affected" (and mean it: check, don't assume).
2. **Debt impact** — does this create new architecture debt, or affect an entry in
   `docs/DEBT.md`? New debt is registered with trigger and exit in the same PR;
   progress on existing entries is noted so the register stays honest.

Sim interface changes additionally remain subject to the export inventory in
`packages/sim/export-inventory.txt`; module dependency changes remain subject to the
ratchet in `tests/simArchitecture.test.ts`. Both are CI-enforced, but the checklist
is where the reasoning is recorded.

## Interfaces and ownership

Do not change another package's public interface without saying so in the PR. For `sim`, the
public interface is the export surface of `packages/sim/src/index.ts`; command shapes, event
shapes, save format, timing constants, and hash semantics are especially sensitive.

`game` may consume the public `sim` interface, but must never reach into simulation internals.
Future simulation systems may use ledger primitives internally, but UI code must use commands.

## Style and verification

- TypeScript is strict. Prefer explicit result types over exceptions for expected command
  validation failures.
- Keep dependencies minimal and prefer exact versions. Explain new dependencies before adding
  them.
- Do not add placeholder systems for out-of-scope features.
- Add regression tests with every bug fix. Determinism tests must not use wall-clock or
  unseeded randomness.
- Every test comment that claims a property needs an assertion that would fail if the
  property were false.
- A conditional assertion (inside an `if`, or after an early `return`) needs an
  unconditional check that the case actually happened. Plain type narrowing straight
  after an `expect(...).toBeDefined()` is fine.
- A test's name may not claim more than its assertions prove.
- A new feature doesn't add another parity strip layer. If it needs a hash pin, call it
  a determinism snapshot.
