# Brief M4b part 3: lending screen and a reusable stress test

Goal: let the player see and control lending, fix three review problems, and
add a long random test that runs with one command.

## Section 1: review fixes (open a draft PR after this)

- "Your money" must be reserves + vault cash + outstanding loans - savings
  deposits. Put the calculation in the sim and test it: approving a loan leaves
  it unchanged, interest raises it, a write-off lowers it.
- tests/m4bInvariants.test.ts, "save and reload at every tick": restored is
  rebuilt each tick, so comparing every third tick misses two ticks in three.
  Compare after step on every tick and fix the comment.
- Loading a save must reject two active loans, or two recorded applications,
  with the same id. Add tests.

## Section 2: lending screen

New "Lending" button beside Bank. Same panel rules as the others: one panel at
a time, inputs ignore game shortcuts, panel scrolls, header and panel usable at
600 px wide.

Controls, using the existing commands only:

- Loan rate: - and + in 0.25% steps, 1.00% to 20.00%. Show the rival rate and
  the effect on applicants (e.g. "applicants x1.20", from loanRateMultiplier).
- Strictness: Strict / Normal / Loose, each with a line saying which risks it
  accepts (low; low and medium; all).
- Minimum reserve: whole pounds input with a Set button. Show the current value
  and "Free to lend" = reserves - pending cash order - minimum, never shown
  below £0.

Figures:

- Money lent out, number of active loans, count by risk.
- All-time interest received and all-time write-offs, from the ledger accounts.
- Last 20 applications, newest first: day, amount, term, risk, rate, and
  "Approved", "Declined: too risky" or "Declined: not enough reserves".

Warnings:

- No loan officer or no usable loan desk: no loans will happen.
- Free to lend below £1,000 (the smallest loan): every application will be
  declined.

Elsewhere:

- Today panel: today / yesterday rows for approved, declined (risk), declined
  (reserves), amount lent, principal repaid, interest received, defaults,
  written off.
- Bank panel: show "Lent out" next to "Your money".
- Test the panel's logic (warnings, free to lend, labels) as pure functions,
  like bankingPanel.ts.

## Section 3: stress test

- Run with `pnpm stress`. NOT part of pnpm check, pnpm test or CI.
- Options: --seed (first seed), --seeds (how many), --ticks (per seed),
  --minutes (time limit). Defaults finish in about 10 minutes.
- Each seed starts from a working bank, then randomly builds and removes things
  (walls, doors, rooms, counters, desks, chairs, safes, cabinets), hires and
  fires both roles, changes savings rate and account limit, orders cash and
  changes all loan settings. Vary starting cash so some games run short (unpaid
  wages, reserve declines).
- Checks, every tick unless too costly:
  - ledger sums to zero; cash and reserves never negative
  - savings deposits = sum of accounts; loans account = sum of outstanding
  - vault cash within capacity
  - no approval breaks the minimum reserve (after pending cash order) or the
    strictness setting
  - no two people on the same chair; no two loan applicants waiting or seated
    on the same tile (ignore teller queue overflow, a known deferred problem)
  - nobody stuck on the plot after closing (same rule as the existing test)
  - at intervals and after commands, the save loads with the same hash; a
    reloaded copy run forward matches; the replay matches at the end
- On failure: print seed, tick, check name and the command to rerun that seed;
  exit non-zero.
- At the end print: seeds, ticks, loans approved and declined, customers
  served, saves checked, time taken, and the time for 100,000 ticks with 4
  tellers, 2 loan officers and active lending (print that setup and its loan
  count). Fail if no loans were approved or no customers served.
- If it finds a real bug, fix it with a regression test if small, otherwise
  report it. Never loosen a check just to pass.
- Document the command in the README or ARCHITECTURE.md.

Out of scope: player decisions on applications, early repayment, new loan
types, confidence, bank runs, win/fail.

Done when: pnpm check and pnpm build pass, CI is green, a default pnpm stress
run passes (or its findings are reported), docs updated, PR marked ready.

## Status

- [x] Brief saved and committed
- [ ] Section 1 review fixes + draft PR
- [ ] Section 2 lending screen
- [ ] Section 3 stress test
- [ ] Final verification and PR ready

- Section 2: done
- Section 3: in progress
