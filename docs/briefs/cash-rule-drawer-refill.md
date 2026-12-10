# Brief: stop the cash rule emptying the vault

**Do not start until the `drawer-cash-display` PR has merged.** Then start from the updated `main`. First read `AGENTS.md`.

That work adds `getDrawerCashBalance`, `getCashOnHand`, drawer figures on screen, a "Drawers short" warning and new labels on the cash rule control. Build on them, don't duplicate them. It deliberately leaves the rule's behaviour alone; this brief changes it. If it has already changed the rule, stop and report.

To protect your context:

- First save this brief as `docs/briefs/cash-rule-drawer-refill.md` and commit it.
- Commit AND push after each section, and update the "Status" list at the bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- If running short, stop at a pushed commit and say what is left.

## Why

In a playtest on 10 December with three counters and a rule of £8,000 to £20,000, the vault was £0 on days 34, 35, 38 and 40. No withdrawals were refused on those days, but an empty vault leaves nothing to fetch for a large one.

What we believe happens (checked by reading the code at `c01fc18`, confirm with a test):

1. At 17:00 tellers empty their drawers into the vault.
2. At 08:00 `applyCashPolicy` (`packages/sim/src/cashShipments.ts`) sees all that cash, finds it over the maximum and collects down to the midpoint, £14,000.
3. From 08:30 each teller refills to the middle of their band, £5,500 by default, so three need £16,500. The vault ends at £0 and one drawer is short.

The rule does not know the drawers are about to take their cash.

## 1. Reproduce first

A failing test with three staffed counters, default drawer bands, a rule of £8,000 to £20,000 and about £29,500 in the vault at 08:00. Run on past the refills and assert the vault is not empty. If the cause turns out to be different from the above, stop and report.

## 2. The fix

The player's band means **what stays in the vault once the drawers are filled**.

- Let R be the cash tellers will draw from the vault this morning. Use the same conditions and sizing as the real refill (only drawers below their minimum, topped to mid-band, only counters that will be staffed), through one shared pure helper so the two cannot drift apart. The "Drawers short" warning must size refills with the same helper.
- Move the whole band up by R: collect only when the vault is above maximum plus R, order when it is below minimum plus R, and aim for midpoint plus R.
- Leave the busy-day floor as it is. It is compared with the vault before refills, which is right, because drawer cash can pay withdrawals too.
- Bookings due are treated as they are now.
- Per branch. No function may silently use the first branch.
- With no staffed counters R is zero and behaviour is exactly as today. The existing tests in `tests/cashPolicy.test.ts` should pass unchanged; if one has to change, say why.

For the case in section 1 (no withdrawal history, no bookings):

| Vault at 08:00 | Rule does                | Vault after refills |
| -------------- | ------------------------ | ------------------- |
| £29,500        | nothing, no fee          | £13,000             |
| £60,000        | collects down to £30,500 | £14,000             |
| £10,000        | orders up to £30,500     | £14,000             |

Test all three, plus: one counter unstaffed; a drawer that did not empty overnight; a fired teller; a booking due.

## 3. Say why an order fell short

`gameController.ts` words every shortfall as "reserves could only cover", including when there is no safe or the vault is full. With R added, a full vault becomes easier to hit.

- The order event says whether reserves or vault space limited it.
- Messages: reserves short, as now; "the vault can't hold that much" when space is the limit; "there is no safe" when capacity is zero.
- A regression test for each.

## 4. Screen wording

- Update the cash rule labels added by `drawer-cash-display` to say: "Cash to keep in the vault after drawers are filled." Keep the drawer total shown beside the inputs.
- Rule messages give the vault target as the figure after filling, and mention the drawer cash when R is above zero.
- Plain English, no formulas. React reads snapshot values only.
- The `hudLayout` test must still pass.

## 5. Measure

Using `pnpm cashrule` (extend it if it has no tellers refilling), compare `main` with your branch over several seeds with one, two and three counters: mornings the vault hits zero, shipments, transit fees, refused withdrawals and average idle vault cash. Report the table. Do not change any balance figure.

## 6. Docs

Update the standing cash rule text in `docs/DESIGN.md` and `docs/ARCHITECTURE.md`, and update the export inventory and dependency ratchet if needed.

## Out of scope

Drawer targets and refill timing, shift times, manual orders and collections, rush deliveries, the "Cash tomorrow" forecast, the busy-day warning. No save change should be needed; if one is, bump `SAVE_VERSION` with no migration, as usual.

## Done when

`pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, PR marked ready. Do not merge.

## Report back

PR link; whether the cause matched; the section 5 table; interface changes (including event fields); decisions not covered here; anything fragile, especially any warning or forecast that now reads wrong.

## Status

- [x] Brief saved and committed
- [x] Section 1 failing test
- [x] Section 2 fix and tests
- [x] Section 3 shortfall reasons
- [x] Section 4 wording
- [x] Section 5 measurements
- [x] Section 6 docs
- [ ] Verification and PR ready
