# Brief: product-level reconciliation invariant

## Context — a lucky escape, made permanent

A commissioned reconciliation of a long-running save found a product-level ledger
rotation: current-deposits carried a zombie liability with zero accounts while
savings liability was exactly that amount too low — penny-perfect, invisible to
aggregate double-entry invariants because total debits still equalled total credits.
Investigation (replay of the 977-day command log through current main, recorded in
session evidence) shows the bug does NOT reproduce on current code — reconciliation
is exact to the penny for both products; the offending build was pre-refactor.
There is nothing to fix. There is everything to keep dead.

## Required change — small and precise

Add product-level reconciliation to the invariant test suite:

- **The invariant**: at every checked point, for each deposit product, the ledger
  liability account balance equals the negative of the sum of per-account balances
  for that product. Exact integer equality — not tolerance.
- Wire it wherever the existing invariant harness checks ledger consistency (the
  busy-scenario/invariant test family — investigate the right seam and follow it;
  ideally it runs continuously inside existing invariant scenarios rather than as a
  one-shot end-state check, since a rotation introduced and later self-correcting
  would otherwise pass).
- Include closure-heavy scenarios: accounts closing mid-scenario, both products,
  since closure is where the original rotation lived.

## Scope discipline

- Test-only milestone. No sim logic changes expected — if any inconsistency is
  discovered while wiring the invariant, STOP: that is a live bug, report it, do not
  fix it in this milestone.
- No changes to the aggregate double-entry checks — this is additive.

## Verification

- Demonstrate the invariant has teeth: deliberately introduce a product-mis keyed
  posting in a scratch commit, show the invariant fails, revert. Evidence in the PR.
- Full `pnpm check` green.
