# Brief M4b part 2: lending money rules

Branch `m4b-lending` from `main`. First read `AGENTS.md`, `docs/DESIGN.md` and
`docs/ARCHITECTURE.md`.

All numbers are placeholders held in constants. All money is integer pence.

## 1. Faster tests

The full suite takes about 3 minutes in CI, and an older save test hit its 10 s
timeout once locally. Make the slowest tests cheaper, for example by checking
saves every few ticks but still after every command. Keep every scenario and
check type. The suite should take under half as long, and no test should need
more than half its timeout. Then open a draft PR so CI runs.

## 2. Settings

- `loans.set-rate {rateBps}`: 100 to 2000 in steps of 25, starts at 700. The
  rival's loan rate is 700.
- `loans.set-strictness {strictness}`: `strict`, `normal` or `loose`, starts at
  `normal`.
- `loans.set-minimum-reserve {amount}`: whole pounds, 0 or more, starts at
  £10,000.
- Expected loan applicants per day are 4 times a multiplier: 1, less 0.10 per
  percentage point above the rival rate, plus 0.20 per point below, kept
  between 0.1 and 2.

## 3. Decisions

- When an interview finishes, draw from the seeded generator: amount (£1,000 to
  £15,000 in whole hundreds), term (28, 56 or 84 days) and risk (low 45%,
  medium 30%, high 25%).
- Strict approves low only, normal low and medium, loose all.
- Also decline if central bank reserves, minus any pending cash order, minus
  the loan would be below the minimum reserve. Risk is checked first.
- An approved loan moves money from reserves to a new `loans` asset account, at
  the current rate, fixed for that loan. Never lend vault cash.
- Record every application: day, amount, term, risk, rate, result and reason.
  Keep the latest 200. A later milestone lets the player decide some of these,
  so keep the decision in one function.

## 4. Repayments and defaults

- At approval, draw whether the loan defaults and on which day of its term.
  Chance over the whole term: low 2%, medium 8%, high 60%.
- At each midnight after approval, each loan pays into reserves: interest on
  the outstanding balance at annual rate / 28 days (same method and remainder
  handling as savings), plus an equal share of the amount, with the last day
  taking the remainder.
- On its default day there is no payment and the outstanding balance is written
  off.
- Repaid and written-off loans leave the active list.
- Add ledger accounts for loan interest income and loan losses.

## 5. Figures, saves, tests and docs

- Daily figures for today and yesterday: approved, declined for risk, declined
  for reserves, amount lent, principal repaid, interest received, defaults and
  amount written off.
- Export active loans, total outstanding and recent applications.
- `SAVE_VERSION` 9, no migration. Validate every new field.
- Tests: ledger balanced; `loans` equals the sum outstanding; reserves never
  negative; no approval breaks the minimum reserve; save and reload during busy
  lending matches an uninterrupted run; replay verifies with the new commands.
- Test 10,000 seeded loan applications run to completion at 7%, without walking
  customers: strict and normal make money overall (interest minus write-offs)
  and loose loses money.
- Update `ARCHITECTURE.md` and `DESIGN.md`.

## Out of scope

Screen, player decisions on applications, early repayment, other loan types,
confidence, bank runs, win or fail.

## Done when

`pnpm check`, `pnpm build` and CI pass, and 100,000 ticks with 4 tellers, 2
loan officers and active lending take under 20 s. Mark the PR ready. Do not
merge.

## Status

- [x] Brief saved and committed
- [x] Section 1 faster tests + draft PR
- [x] Section 2 settings
- [x] Section 3 decisions
- [x] Section 4 repayments and defaults
- [x] Section 5 figures, saves, tests, docs
- [ ] Final verification and PR ready
