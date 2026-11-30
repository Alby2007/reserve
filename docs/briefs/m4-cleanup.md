# Brief M4 clean-up: screen fixes and a better stress test

Goal: fix what the M4 review found. No new game features.
Branch: m4-cleanup from latest main.

## Section 1: screen (open a draft PR after this)
- Staff panel: "Hire loan officer" is cut off (content 389 px wide in a 238 px
  panel). Stack or wrap the hire buttons. No panel may scroll sideways at
  600 px or 1366 px wide.
- Lending panel: style the strictness options. One row each, equal button
  widths, description beside the button without wrapping underneath. Add space
  above "Recent applications".
- Today panel: group rows under headings Customers, Savings and Loans. Rename
  "Interest paid" to "Savings interest paid", "Interest earned" to "Reserve
  interest" and "Interest received" to "Loan interest".
- Room requirements list shows two bullets on neutral rows. Show one.

## Section 2: stress test (scripts/stress.ts)
- Banks die early and stay dead: seeds 1000, 1002, 1004 and 1005 serve nobody
  after day 4 at the latest. Replace the single kind of run with two:
  - chaos: random building, removal, rooms, staff and settings for 2 game
    days, then a fresh seed
  - long: 60 game days, changing only settings, staff and cash orders (always
    keep at least one working teller and loan officer), so loans get repaid
    and defaulted
- Add build.wall and build.floor to chaos changes.
- Speed: check save-and-load after each command and every 500 ticks, not
  every 10. Replace the forward-running reloaded copy only every 2,000 ticks,
  so each copy is followed that long, and compare it at each check. Target at
  least 500,000 ticks in the default 10 minute run.
- Add a repayment check: at each midnight, work out each loan's expected
  principal, interest or write-off inside the test (without calling sim
  lending functions) and compare with the loans and ledger movements.
- Timed run: build 4 teller counters so all 4 tellers work. Print how many
  staff have a workstation and fail if any does not.
- Summary: for each kind, print ticks, customers served per game day, and
  loans approved, repaid and defaulted.
- Fail if long runs have no repaid loan, no default, or average under 20
  customers served per game day.
- Keep --seed, --seeds and --minutes. The printed rerun command must
  reproduce a failing run.

## Out of scope
New game rules, M5 pressure work.

## Done when
pnpm check and pnpm build pass, CI is green, a default pnpm stress run passes
(or its findings are reported), docs updated, PR marked ready. Do not merge.

## Status
- Section 1: in progress
- Section 2: not started
