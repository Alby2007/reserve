# Brief M4a part 2: finish the banking rules

Continue branch `m4a-savings` from `57dcce2`. First read `AGENTS.md`.
`pnpm check` and `pnpm build` pass at that commit (182 tests).

This session is `packages/sim` only. The screen is a later brief; change
`packages/game` only as far as needed to keep checks passing.

To protect your context:

- First save this brief as `docs/briefs/m4a-part2.md` and commit it.
- Commit AND push after each section, and update a short "Status" list at the
  bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- If running short, stop at a pushed commit and say what is left.

## Already on the branch

Queue, panel and walking-cache fixes; £150,000 starting reserves; new ledger
accounts; reserve-first payments; scaffolding for interest, the vault limit,
accounts and saves. `SAVE_VERSION` is 7. The queue and walking-cache fixes
behaved correctly in review. The money code has the bugs in section 1.

All numbers are placeholders held in constants. Don't weaken or delete tests.

## 1. Fix what is wrong (a behaviour test for each)

- Clock: tick 0 is Day 1 08:00, so `tick % 1440` is not the time of day.
  Interest now posts at 08:00 and cash orders deliver at 16:00. Interest must
  post at 00:00 and orders deliver at 08:00; use `worldTimeAtTick`. Midnight
  interest counts towards the day that just ended.
- Interest: account balances drift from the deposits liability (£106.62 after 28
  days). Use exact integers: balance x rate in basis points, plus the account's
  stored remainder, divided by 280,000 (10,000 x 28 days). The ledger posting is
  the sum of what accounts were credited. Reserves do the same at 100 basis
  points with their own remainder. Remove the aggregate savings carry. A closing
  account loses its fraction of a penny.
- Vault limit: it must hold after every command and at the end of every step.
  Today a full vault ends some ticks up to £1,998.37 over, and removing a safe
  leaves it over until the next tick.
- Speed: the vault check re-derives every room on each tick with cash in the
  vault (30,000 ticks with 4 tellers: about 5 s, 1.8 s with the check off).
  Derive vault and account capacity once per layout change, per world object like
  the walking areas, never saved or hashed. Two worlds with the same layout
  revision must not share results.
- Replace the source-text searches in `tests/m4aFixes.test.ts` with tests of
  behaviour.

## 2. Cash

- Wages and building costs use reserves then vault cash, both count as
  affordable, and refunds go to reserves. This is written; test it.
- `cash.order` brings reserves into the vault at the next 08:00 after ordering.
  One pending order; a new one replaces it and 0 cancels. Reject more than
  reserves. On delivery move what reserves and free space allow; drop the rest.

## 3. Rate and accounts

- Commands for the savings rate (0% to 10% in 0.25% steps, starts at 2%) and a
  player account limit (none by default). The rival rate is fixed at 2%.
- Capacity is 100 per filing cabinet in valid offices. The maximum is the lowest
  of capacity, player limit and 2,000. Lowering it closes nothing.
- Opening an account needs room and a valid vault with capacity. Check again
  when service completes; if that fails, open nothing and count it lost.

## 4. Visits (replaces the flat 80 arrivals a day)

Keep opening hours, midday doubling, queues, patience and turned-away rules.
Daily figures are expected totals, spread across the day as arrivals are now.

- Applicants: 15 a day x (1 + (rate - 2%) / 2%), multiplier kept between 0.1 and 3. Applicants inside count towards the maximum. With no room or no vault, they
  don't appear; count each as lost. First deposit £100 to £2,000.
- Holders: each account has a 1 in 5 chance of a visit per day, never while its
  holder is already inside.
- Below 2%, a visiting holder closes instead, with 10% chance per point below.
- Otherwise they pay in with 55% chance at 2%, plus 10 points per point of rate,
  kept between 20% and 80%; if not, they withdraw. £20 to £500, never above the
  balance. A withdrawer with under £20 takes it all. A zero balance pays in.
- Intent and amount are set on arrival. Money moves only when service completes;
  giving up changes nothing.
- If vault cash cannot cover a withdrawal or closure, refuse all of it and count
  it.
- Record per day: accounts opened, closed and lost; paid in; withdrawn;
  withdrawals refused; interest paid and earned.

## 5. Saves, tests, docs

- No save migration. Reject missing or invalid new fields. Today a save with no
  accounts list, a negative rate or garbage accounts loads. Also reject balances
  not matching the ledger, a customer pointing at a missing account, two
  customers on one account, and vault cash over capacity.
- Tests for every rule above. Random commands mixed with ticks: ledger balanced,
  deposits match accounts, vault within capacity, nothing negative, saves
  succeed. Save and reload at every tick of a busy scenario matches an
  uninterrupted run. Replay verifies.
- A test that the starting money covers a one-counter hall, a vault and an
  office with at least £30,000 left.
- Update `ARCHITECTURE.md` and `DESIGN.md`.

## Out of scope

Screen work, loans, other account types, fees, confidence, bank runs, win or
fail, same-day cash.

## Done when

`pnpm check`, `pnpm build` and CI pass. 100,000 ticks with a furnished bank,
cash in the vault, 500 accounts and 4 tellers take under 20 s. Open a draft PR.
Do not mark it ready or merge it.

## Report back

PR link; what is done and not done; check results; timing; a 28-day run at 0%,
2% and 5% (accounts, deposits, visits, refusals, vault cash, reserves, your
money, and how you ordered cash); interface changes; decisions not covered here;
anything fragile.

## Status

- Brief saved.
- Section 1 clock, exact interest, vault-limit and capacity-cache fixes implemented;
  `pnpm check` passes with 189 tests.
- Section 2 cash payment and cash-order behaviour tested; `pnpm check` passes with
  195 tests.
- Section 3 savings-rate, account-limit and service-time opening checks implemented;
  `pnpm check` passes with 200 tests.
- Section 4 rate-driven applicant and holder visits implemented and tested; `pnpm check`
  passes with 212 tests.
- Section 5 strict savings save validation and invariant coverage added; tests pass
  locally with 216 tests. Documentation, final build, performance measurement and PR remain.
