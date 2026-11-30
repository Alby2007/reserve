# Brief M4a part 3: fixes and the banking screen

Continue branch `m4a-savings` from `562dd94`. First read `AGENTS.md`.

To protect your context:

- First save this brief as `docs/briefs/m4a-part3.md` and commit it.
- Commit AND push after each section, and update a short "Status" list at the
  bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- Speed and 28-day figures were measured in review. Don't redo them.
- If running short, stop at a pushed commit and say what is left.

## 1. Fix first (a behaviour test for each)

- Closing an account breaks saving until that customer leaves the plot (83
  failed saves in 12 days at 0%). A served customer must not keep a link to a
  closed account. Test saving on every tick through a closure.
- Loading silently fills in a missing visit type, transaction type, transaction
  amount and daily money figures, and accepts a negative amount. Reject all of
  these. An unserved applicant is opening, with no account. An unserved holder is
  paying in, withdrawing or closing, with an existing account.
- `pnpm check` fails: line 436 of `tests/m4aBanking.test.ts` has a corrupted
  pound sign. Save files as UTF-8.

Then open a draft PR so CI runs.

## 2. Screen (`packages/game`)

Change the sim only to export what the screen needs. The screen changes the world
only through commands: `cash.order`, `savings.set-rate`,
`savings.set-account-limit`.

- Header: reserves, and vault cash out of capacity. These replace the single cash
  total and the capacity-only vault figure. Use the cached
  `getVaultCashCapacity`.
- Bank panel:
  - savings rate in 0.25% steps, and the rival rate
  - accounts open, player limit (or none) and filing-cabinet capacity
  - savers' deposits
  - "your money": reserves + vault cash - deposits
  - cash order in whole pounds, cancel, and the pending order with its 08:00
    arrival
- Today panel, today and yesterday: accounts opened, closed and lost; paid in;
  withdrawn; withdrawals refused; interest paid and earned.
- Clear warnings for: a withdrawal refused today; no usable vault; no room for
  new accounts (say whether it needs a filing cabinet in a valid office, or the
  limit is reached).
- Hovering a customer shows what they came to do and the amount.
- Staff, Today and Bank never cover header buttons or each other from 600 px wide
  up. If they can't fit side by side, opening one closes another. Staff and Today
  overlap at 600 px now.

## 3. Docs

Update `ARCHITECTURE.md` (it still describes save version 6) and `DESIGN.md` with
the banking rules as built.

## 4. Evidence

In the browser: build a hall, vault and office, open for business, change the
rate, run short of vault cash, order more and see it arrive. To empty the vault,
use a low rate, remove its safes and place them again. Save screenshots in
`docs/evidence/m4a/` and an exported replay that verifies.

## Out of scope

Loans, other account types, fees, confidence, bank runs, win or fail, same-day
cash, balance changes.

## Done when

`pnpm check`, `pnpm build` and CI pass, and the evidence is in. Mark the PR
ready. Do not merge.

## Report back

PR link; what is done and not done; check results; screenshots taken; interface
changes; decisions not covered here; anything fragile.

## Status

- [x] Brief saved and committed
- [x] Section 1 fixes complete
- [x] Draft PR opened
- [ ] Section 2 banking screen complete
- [ ] Section 3 documentation complete
- [ ] Section 4 evidence complete
- [ ] Final checks pass and PR marked ready
