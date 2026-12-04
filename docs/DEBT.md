# Architecture and engineering debt register

This register is the honest list of what the codebase owes. Every entry is verified
against code — not memory, not intention — and carries a **trigger** (what makes the
debt expensive or visible) and an **exit** (the verifiable condition that closes it).
Entries are removed only when their exit condition is met and pinned.

The dependency-direction ratchet in `tests/simArchitecture.test.ts` enforces that the
module-cycle entries can only shrink: fixing one without updating the baseline fails CI.

**Closed**: D1 (cash-module value cycle) and D3 (active-branch assumption) met their
exit conditions and are pinned — D1 by the dependency-direction ratchet, D3 by the
active-branch ratchet in `tests/fixtures/activeBranchBaseline.json`: `getActiveBranch`
in `world.ts` is the single owner of "which branch is active", and the three surviving
direct uses are genuinely positional (the seam body, the test-template copy, sole-branch
command disambiguation). The deferred design work — events, replay, switching UI — was
never part of the entry; it arrives with multi-branch play itself.

**Closed**: D4 (timeout-boundary tests) met its exit condition: the tests are understood,
and the answer was structural waste rather than inherent cost. The busy-scenario reload test
solo-costs 4.2s, not the ~9.5s the entry recorded — the 10s breaches were parallel-contention
inflation, not budget pressure. Within that cost, 58% was hashing, and 77% of the hashing was
the BigInt-per-character FNV loop: replaced with exact number arithmetic producing bit-identical
hashes (verified against the recorded determinism evidence: seed 1 `1fb143eb732ff9a4` et al.),
cutting the solo cost to ~2.3s. The replacement-character scan walked all of `node_modules`
— 956 of 1,191 files, 76% of bytes — none of them project source; skipping it and `dist` cut
the scan from ~1.3s to ~50ms while scanning every real source file. No timeout budgets were
raised: no budget change was needed once the waste was gone. The stepped-restored-world cost
anomaly seen in profiling was a measurement artifact of fresh cold object graphs — production
save-loading is unaffected (verified: round-tripped worlds step at the same cost as originals
once warm).

## D2. Tile-type ownership cycle (type-only) — grid ↔ world

**Verified**: `grid.ts` imports `type Tile` from `world.ts`; `world.ts` imports
`type TilePosition` from `grid.ts`. Erased at compile time — coupling, not a runtime
hazard — but the ownership of tile types is undefined.

**Trigger**: any change to tile structure requires reasoning about two modules at
once, and the type-only cycle invites future value imports that would silently join
the cycle.

**Exit**: tile types live in exactly one module (or a shared types module); the
baseline ratchets to removal.

## Closed entries

- **D1 (cash-module value cycle banking ↔ staff ↔ tellerCash)** — closed in the
  break-cash-module-cycle milestone: cash-account primitives reunited in `world.ts`
  beside their existing family, and the workstation derivation extracted to
  `workstations.ts`. The ratchet baseline ratcheted the win; the pin is permanent.

## Seeding provenance

Seeded in the architecture-guardrails milestone from direct verification against the
codebase (import statements, grep counts, test names, and one controlled injection
experiment). D1's runtime-hazard evidence is reproduced in the milestone's PR
description. Future entries arrive through the docs-regression PR checklist and the
extraction-per-feature-cycle rule in `AGENTS.md`.
