# Architecture and engineering debt register

This register is the honest list of what the codebase owes. Every entry is verified
against code — not memory, not intention — and carries a **trigger** (what makes the
debt expensive or visible) and an **exit** (the verifiable condition that closes it).
Entries are removed only when their exit condition is met and pinned.

The dependency-direction ratchet in `tests/simArchitecture.test.ts` enforces that the
module-cycle entries can only shrink: fixing one without updating the baseline fails CI.

## D1. Cash-module dependency cycle (value) — banking ↔ staff ↔ tellerCash

**Verified**: `banking.ts` imports `ensureAssetAccount` from `tellerCash.ts`;
`tellerCash.ts` imports `getBranchVaultCashCapacity` from `banking.ts` and
`getUsableCounters` from `staff.ts`; `staff.ts` imports the cash-trip machinery from
`tellerCash.ts` and `paymentEntries` from `banking.ts`. Baselined in
`tests/fixtures/simArchitectureBaseline.json`.

**Trigger**: the cycle is a runtime initialisation hazard — during the empty-vault
milestone, importing a cash-balance helper into `opening.ts` produced
`getVaultCashBalance is not a function` at runtime because module evaluation order is
undefined inside the cycle. Worse, the cycle is one edge away from consuming the
package: injecting a single `ledger → staff` import in a guardrail experiment pulled
**ten modules** into one strongly-connected component
(`banking ↔ events ↔ grid ↔ ledger ↔ movement ↔ pavement ↔ roomRequirements ↔ rooms ↔ staff ↔ tellerCash ↔ world`).
Every new cross-import risks that collapse.

**Exit**: no value cycle remains among the three modules — the ratchet baseline
ratchets to removal. Expected shape per the extraction briefs: cash-account primitives
live below both banking and cash-trip orchestration; counter/chair derivation is
queried through a single owner.

## D2. Tile-type ownership cycle (type-only) — grid ↔ world

**Verified**: `grid.ts` imports `type Tile` from `world.ts`; `world.ts` imports
`type TilePosition` from `grid.ts`. Erased at compile time — coupling, not a runtime
hazard — but the ownership of tile types is undefined.

**Trigger**: any change to tile structure requires reasoning about two modules at
once, and the type-only cycle invites future value imports that would silently join
the cycle.

**Exit**: tile types live in exactly one module (or a shared types module); the
baseline ratchets to removal.

## D3. Active-branch assumption — `branches[0]` everywhere

**Verified**: 68 direct `branches[0]` uses across sim, game, and scripts — including
`gameController.ts` deriving all HUD state from the first branch. The world model
supports multiple branches (m5 multi-branch exists), but the UI and large parts of
the simulation treat branch zero as _the_ branch.

**Trigger**: any real multi-branch play — a second plot, a second operating branch —
cannot be represented in the UI, and sim logic that silently scopes to branch zero
produces wrong economics rather than visible errors.

**Exit**: an explicit active-branch seam exists (one owner of "which branch is
active") and direct indexing is confined to genuinely branch-zero semantics. The
seam's design — events, replay, switching UI — is deliberately deferred until
multi-branch play is real; this entry tracks the assumption, not a premature solution.

## D4. Timeout-boundary tests — m4bInvariants busy-scenario reload, m3aFixes replacement scan

**Verified**: `tests/m4bInvariants.test.ts` "save and reload at every tick of a busy
scenario matches an uninterrupted run" inherently costs ~9.5s of its 10s budget;
`tests/m3aFixes.test.ts` "contains no replacement characters in source files" scans
the entire source tree. Both flake red under parallel CI load (observed across the
teller-cash-logistics, room-label-visibility, and empty-vault milestones) and pass
solo. They have never failed for a real regression.

**Trigger**: every full-suite run is a coin flip on machine load; engineers learn to
dismiss red suites, which is exactly how real regressions will one day be ignored.
The cost is attention integrity, not seconds.

**Exit**: the tests are _understood_ — why the busy-scenario reload costs what it
costs, whether the scan can be incremental — before any timeout change, per the
standing rule: never weaken invariants for speed. If the cost is inherent, explicit
timeout budgets are set with the reasoning recorded here.

## Seeding provenance

Seeded in the architecture-guardrails milestone from direct verification against the
codebase (import statements, grep counts, test names, and one controlled injection
experiment). D1's runtime-hazard evidence is reproduced in the milestone's PR
description. Future entries arrive through the docs-regression PR checklist and the
extraction-per-feature-cycle rule in `AGENTS.md`.
