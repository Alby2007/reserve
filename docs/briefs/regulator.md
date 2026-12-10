# Brief: the regulator, the first way to lose

Start from `main`. First read `AGENTS.md`.

Both this and `drawer-cash-display` change the header. If that PR is still open, wait for it to merge or say so before section 4.

To protect your context:

- First save this brief as `docs/briefs/regulator.md` and commit it.
- Commit AND push after each section, and update the "Status" list at the bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- If running short, stop at a pushed commit and say what is left.

## Why

There is no way to lose. In a playtest on 10 December the bank reached day 38 with its own money at about -£8,600 and about £200,000 out on loan, and nothing happened. `docs/DESIGN.md` already proposes two ways to fail, a bank run (fast) and the regulator (slow), each with a warning, time to act and a way out. This brief builds the regulator only.

## The rule

**Cushion** is your own money compared with what you have lent: `getYourMoneyBalance` divided by total outstanding loans. It is a bank-wide figure, not per branch.

Do not use net worth. It counts the building and equipment at full book value, so a bank that holds less than it owes savers can still look rich.

| State        | When                                                             | What happens          |
| ------------ | ---------------------------------------------------------------- | --------------------- |
| Healthy      | cushion 8% or more                                               | nothing               |
| Thin         | below 8%                                                         | a warning, no penalty |
| Under notice | below 5%, or own money below zero                                | 14 days to repair it  |
| Closed       | the notice runs out and the bank is still below 5% or below zero | game over             |

- Checked once a day at midnight, after all other midnight processing (including loan recoveries).
- Nothing is checked until the bank has taken its first deposit. After that it is checked even if deposits fall back to zero.
- With nothing lent there is no ratio: healthy if own money is zero or more, under notice if below zero.
- A notice lifts after 3 midnights in a row at 5% or more with own money not below zero. The deadline keeps counting until then, so one good day does not buy a fresh 14 days.
- If the bank is clear at the deadline midnight it is not closed, even without 3 clear days. The notice stays until it has them, and closes at any later midnight that fails.
- Falling below zero never closes the bank on the spot.
- The regulator does not freeze lending. Lending less is the player's choice. The existing freeze while the central bank is owed stays as it is.
- 8%, 5%, 14 and 3 are named constants. They are starting values.
- No new random draws.

## 1. Check first, report before building

Answer each with a test that shows current behaviour. If one is a real bug, fix it in this PR with a regression test; if the fix is large, stop and report instead.

- **Own money holds still when cash moves.** Does `getYourMoneyBalance` stay the same through a cash order from booking to arrival, a rush delivery, a collection and its midnight credit, a drawer refill and selling a counter? Any dip at midnight would trigger a false notice.
- **What does move it.** List what raises and lowers it (interest earned and paid, fees, wages, write-offs, recoveries, item purchases and sales, building, bulldozing). Say whether any interest is owed but not yet counted.
- **Ways out.** For a bank under notice, confirm the player can stop new lending, cut staff, sell items, change the savings rate and change the current account fee. Report anything that is blocked.

## 2. Sim

- New module `packages/sim/src/regulator.ts`. World state holds the current state, the deadline day and the count of clear midnights, as plain JSON.
- One query returns everything the screen needs: state, days left, own money, amount lent, how much more own money would clear the minimum, and how much less lending would do the same (none if own money is below zero).
- Events, each sent once on the change: warned, notice served, notice lifted, bank closed.
- Once closed, every command is rejected with the reason "The regulator has closed this bank." and `step` changes nothing except the tick.
- Emergency borrowing must not improve the cushion. Test it.
- Bump `SAVE_VERSION` with no migration, as usual. Update the export inventory and the dependency ratchet.
- Tests: both sides of 8% and 5%; nothing before the first deposit; the zero-loans case; notice lifts after 3 clear days; one good day does not reset the deadline; closes at the deadline; clear on the deadline day survives; closed bank rejects commands and its balances stay put; save and load in the middle of a notice keeps the deadline.
- The headless runner and `pnpm stress` must cope with a bank being closed and report it.

## 3. Measure, don't tune

Using the existing headless scripts (`pnpm economy`, `pnpm pace`, `scripts/paceBank.ts`), run several seeds of at least 56 days for:

- a careful bank (modest building, low-risk lending, healthy cash);
- a greedy bank (large building, loose lending);
- a bank that never lends.

Report for each the cushion over time, how often it is warned, noticed and closed, and the day it first happens. Then take banks that get a notice, make them stop lending and cut costs, and report how many recover within 14 days.

What we expect: the careful bank and the bank that never lends are not closed, the greedy one sometimes is, and a noticed bank that acts early usually survives. If the numbers say otherwise, report it and suggest values. Do not change the constants or any other balance figure.

## 4. Screen

Plain English, no formulas or percentages. Money amounts are fine.

- **Bank panel:** a "Regulator" section with "Own money", "Lent out" and a one-word rating (Healthy, Thin, Under notice). When Thin or Under notice, say how to clear it, for example "Needs £3,200 more of your own money, or £64,000 less out on loan."
- **Header:** nothing extra while healthy. "Thin cushion" as a warning. Under notice, "Regulator notice: 9 days left", and clicking it opens the Bank panel.
- **Notice served:** pause the game and show a short card saying what happened, how long there is and what can help (stop lending, cut staff, sell what you don't need, earn more from rates and fees). Don't promise that any one of them is enough.
- **Closed:** pause the game and show an end screen with the day, own money and amount lent, with buttons to choose a save or go back to the map.
- **Saves:** no autosave or manual save once closed, so earlier saves are still there to go back to.
- React reads snapshot values only. Add the snapshot fields in `GameController`.
- At 800 px wide the header must still wrap rather than cut off controls (`hudLayout` test must pass).

## 5. Docs

- `docs/DESIGN.md`: move the regulator out of "Proposed, may change", describe the rule, and correct the line saying losing is out of scope. Bank runs stay proposed.
- `docs/ARCHITECTURE.md`: the module, world state, events, closed behaviour and new screen parts.

## Out of scope

Bank runs, licence levels, winning, the money retune, any change to the cash rule or to lending decisions, ways to put new capital into the bank, a warning before a purchase that would thin the cushion.

## Done when

`pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, PR marked ready. Do not merge.

## Report back

PR link; answers to the three checks in section 1 and anything you fixed; the section 3 numbers; screenshots of the notice card, the Bank panel under notice and the end screen; interface changes; decisions not covered here; anything fragile.

## Status

- [x] Brief saved and committed
- [x] Section 1 checks reported (and any fixes)
- [x] Section 2 sim and tests
- [x] Section 3 measurements
- [x] Section 4 screen
- [x] Section 5 docs
- [ ] Verification and PR ready
