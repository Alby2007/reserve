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

## D5. Insolvency misses shut-door withdrawal failures — CLOSED in the resident-money milestone

**Verified**: a withdrawal or closure that cannot even reach a staffed counter —
the doors are shut, or nobody is left to serve — increments `withdrawalsRefused`
for trust purposes in `customers.ts` but never calls `noteMissedWithdrawal`,
whereas the same demand presented at a staffed counter with insufficient total
cash does (`banking.ts`). A bank can therefore sit almost cashless with continuing
closure demand and still count "clear" midnights once its unpaid staff have quit,
because no wage can go unpaid and no counter refusal can occur. Surfaced in the
Castlegate-lends cycle: the bank-run chain scenario's deadline race slipped one
night and the hollowed-out bank escaped administration entirely — the chain only
completes when the refusal burn-out loses to the warning deadline, a race with
zero slack. The scenario now pins its loan-market inputs so the calibrated
sequence is constant, but the underlying semantic is untested either way:
`insolvency.test.ts` pins shut doors only with adequate cash.

**Trigger**: any bank-run or insolvency work that relies on administration as the
end state of a cash collapse; any tuning that shifts wave timing by even a day.

**Exit**: shut-door withdrawal failures with insufficient total cash are treated
as missed withdrawals (or the design consciously documents the counter-only rule),
with a regression test for the shut-door-plus-empty-vault case either way.

**Resolution (resident-money milestone)**: the zombie-bank loophole the entry
evidenced is closed. A withdrawal or closure visit that fails before reaching a
staffed counter now counts as a missed withdrawal under exactly the total-cash
standard the counter applies — so a bank whose unpaid staff have all walked out
keeps relapsing instead of turning insolvency-immune. The regression test in
`insolvency.test.ts` exercises the no-staffed-workstation path with an empty bank
and was red-verified against the revert. The design consciously keeps door and
logistics failures out of the solvency signal — a shut door is not a refusal to
pay — and `docs/ARCHITECTURE.md` now states the rule both ways. Surfaced again by
this cycle's own measurement: the bank-run chain's doomed bank escaped
administration exactly as the entry predicted.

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
