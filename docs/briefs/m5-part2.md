# M5 part 2: per-branch vault cash

## Status

- [x] Brief recorded on `m5-part2`.
- [x] Section 1: single-branch cash behaviour fixture recorded before sim changes.
- [x] Checkpoint A: per-branch vault accounts, branch cash use, capacity and save validation implemented.
- [x] Section 2: per-branch vault cash and cash-order rules implemented.
- [x] Checkpoint B: branch cash orders, branch-scoped payments and affordability implemented.
- [ ] Section 3: saves, scripts and tests migrated.
- [ ] Section 4: multi-branch cash coverage added.
- [ ] Section 5: documentation and cleanup finished.
- [ ] Verification complete: both behaviour records, `pnpm check`, `pnpm build`, CI and default stress.
- [ ] PR marked ready.

## Brief

Goal: vault cash and cash orders belong to a branch. With one branch the game behaves exactly as before and nothing changes on screen.

### Section 1: record current cash behaviour, before changing any sim code

- Add a second behaviour fixture and test, built like the M5 part 1 one, for single-branch cash: cash orders placed, replaced and cancelled; deliveries cut short by reserves and by free vault space; a refused withdrawal; wages and construction paid partly or wholly from vault cash when reserves are short; a rejected build and an unpaid teller when both are short; excess cash returned after a safe or vault is removed.
- Record ledger balances, pending cash order, daily customer figures, staff status and command results, at least every 60 ticks and straight after every command.
- The test must assert that each case above actually happened.
- Open a draft PR. Never regenerate either behaviour fixture after this section.

### Section 2: rules

- Each branch has its own vault cash ledger account. The single `cash` account goes. Reserves stay bank-wide.
- Opening deposits and deposits go into the vault of the customer's branch. Withdrawals and closures are paid from it and refused if it is short, even if another branch has cash.
- Opening an account needs a usable vault in that branch, both at arrival and at completion. Account capacity stays a bank-wide sum.
- Vault capacity is per branch. Cash above it goes to reserves.
- `cash.order` takes an optional `branchId`, with the same rule as building commands. One pending order per branch; replacing or cancelling affects only that branch. The check against reserves at order time stays. Deliveries happen at 08:00 in branch list order, each limited by remaining reserves and that vault's free space.
- Wages and construction use reserves first, then that branch's vault only. Affordability is checked against the same two. Single-branch rejection messages stay as they are.
- `debug.spend` uses reserves first, then vaults in branch list order.
- Refunds go to reserves and loans use reserves only, as now. Free to lend subtracts all pending orders.
- No function may silently use the first branch.
- The screen shows branch-1's vault cash and order. Bank-wide totals stay totals.

### Section 3: saves, scripts, tests

- Bump `SAVE_VERSION` to 11. Validate exactly one vault cash account per branch and no extras, each within that branch's capacity, and a valid pending order per branch.
- In the M5 part 1 record helper, report the vault accounts under the old `cash` name. No fixture changes.
- `addTestBranch` creates the new branch's account.
- Update the sim runner and stress test. Stress checks every vault stays between zero and its capacity.

### Section 4: multi-branch tests

- A deposit reaches only its own vault. An empty vault refuses a withdrawal while another branch has cash.
- An order affects one branch. Two orders with reserves for only part are filled in list order.
- Omitted, unknown and invalid `branchId` on `cash.order` with two branches.
- Wages and building cannot use another branch's vault. Removing a safe moves only that branch's excess.
- Save, reload and step both copies forward: hashes match.

### Section 5: finish

- Update `docs/ARCHITECTURE.md` and the cash rules "as built" in `docs/DESIGN.md`. Format.
- Remove the leftover no-op `movementBranch` wrapper in `movement.ts`.

### Done when

- Both behaviour records pass against unchanged fixtures.
- `pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, PR marked ready.

Out of scope: vans on screen, moving cash between branches, opening a second branch in play, map, population, new products, any screen or balance change. Do not merge.
