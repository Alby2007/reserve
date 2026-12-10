# Brief: show drawer cash beside the vault

Start from `main`. First read `AGENTS.md`.

To protect your context:

- First save this brief as `docs/briefs/drawer-cash-display.md` and commit it.
- Commit AND push after each section, and update the "Status" list at the bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- If running short, stop at a pushed commit and say what is left.

## Why

Teller drawers refill from the vault to about £5,500 each. The header shows vault cash only, so the vault looks drained when the cash is sitting in drawers. The only way to see drawer cash today is hovering or clicking a counter. The standing cash rule also watches the vault alone, so it can look like it is ordering cash for no reason. The player needs to see both figures side by side.

This is mainly a screen change. Rule behaviour stays as it is unless section 1 finds a real bug.

## 1. Check first, report before fixing

Answer each with a test that shows current behaviour. If one is a real bug, fix it in this PR with a regression test; if the fix is large, stop and report instead.

- **Net worth / your money.** Does `getYourMoneyBalance` (and the HUD net worth line) include drawer cash? If drawers are their own ledger accounts and are left out, net worth drops every morning when drawers fill. That is a bug: drawer cash must count.
- **Vault capacity.** Does drawer cash count towards safe capacity? Either answer is fine. Report which, so the screen can say it correctly.
- **Cash figures in warnings.** List every warning or forecast that means "cash we can pay out with" (bank-run warnings, large-withdrawal notice, "cash arriving tomorrow", crisis measures). Say for each whether it uses vault only or vault plus drawers. Do not change them yet; report.

## 2. Sim: one helper

- Add `getDrawerCashBalance(world, branch)` (sum of that branch's drawers) and `getCashOnHand(world, branch)` (vault plus drawers), next to `getVaultCashBalance`. Pure queries, nothing stored.
- No function may silently use the first branch.
- Tests: zero with no counters; matches the per-counter hover figures; moves correctly when a drawer refills from the vault (cash on hand unchanged by the refill).

## 3. Screen

- **Header:** `Vault £X / £cap · In drawers £Y`. Tooltip on the drawer figure lists each counter and its drawer cash, in counter order.
- **Bank panel:** add rows "In drawers" and "Cash on hand" (vault plus drawers) under vault cash.
- **Cash rule control:** label the watched figure "Vault (not counting drawers)" and show the current drawer total next to the threshold input, so the player sets it knowing what it counts. The rule itself does not change.
- **Warning "Drawers short":** shown when the vault cannot top all drawers back to target at the next refill. Wording in plain English, no exact formula on screen.
- React reads snapshot values only, as now. Add the snapshot fields in `GameController`.
- At 800 px wide the header must still wrap rather than cut off controls (the existing `hudLayout` test must pass).

## 4. Docs

- Update `docs/ARCHITECTURE.md` (header contents, Bank panel rows, new helpers) and the cash section of `docs/DESIGN.md`.

## Out of scope

Changing what the cash rule watches, changing drawer targets or refill timing, moving cash between branches, any balance change, any save change unless section 1 needs one. If a save change is needed, bump `SAVE_VERSION` with no migration, as usual.

## Done when

`pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, PR marked ready. Do not merge.

## Report back

PR link; answers to the three checks in section 1 and anything you fixed; a screenshot of the header and Bank panel with three staffed counters at midday; interface changes; decisions not covered here; anything fragile.

## Status

- [x] Brief saved and committed
- [x] Section 1 checks reported (and any fixes)
- [x] Section 2 helpers and tests
- [ ] Section 3 screen
- [ ] Section 4 docs
- [ ] Verification and PR ready
