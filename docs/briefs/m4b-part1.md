# Brief M4b part 1: loan desks and loan officers

Branch `m4b-desks` from `main`. If `main` does not include PR #7, stop and say
so. First read `AGENTS.md`, `docs/DESIGN.md` and `docs/ARCHITECTURE.md`.

To protect your context:

- First save this brief as `docs/briefs/m4b-part1.md` and commit it.
- Commit AND push after each section, and update a short "Status" list at the
  bottom of that file.
- Don't open replay or evidence files. Run single test files while working.
- No screenshots or evidence files are needed; review does the browser testing.
- If running short, stop at a pushed commit and say what is left.

All numbers are placeholders held in constants.

## 1. Fixes (a regression test for each)

- Game shortcuts must ignore keys typed into inputs. Today typing 12000 in the
  cash box while paused unpauses at 2x, space toggles pause and arrow keys move
  the camera.
- Only one of Staff, Today and Bank is open at a time, docked on the right and
  ending above the toolbar. While one is open the room panel stays on the left,
  fully visible. At 600 px wide the Bank panel covers two toolbar buttons now.
- With all filing cabinets full, the warning must say to add another, not that a
  filing cabinet is needed.
- "No limit" clears the account limit box.

Then open a draft PR so CI runs.

## 2. Loan desks (`packages/sim`)

- A usable loan desk is a desk in a valid office with a chair behind it and a
  chair in front, relative to its facing (front as for teller counters). Both
  chairs are reachable, and the front one is reachable by customers from the
  street.
- Loan applicants may walk into an office to reach a usable loan desk. Other
  customers still may not.
- Office validity is otherwise unchanged. Hovering an office desk says whether it
  works as a loan desk and, if not, why.

## 3. Loan officers

- `staff.hire` accepts `loan-officer`, wage £120 a day. Shift, pay, walking,
  assignment, firing and layout changes behave as for tellers, using loan desks.

## 4. Loan applicants

- A new loan visit, 4 expected a day, with the same arrival hours and midday
  doubling as other visits.
- They need a staffed loan desk; otherwise count them as turned away from loans.
- They queue for loan desks the way others queue for counters, in separate
  queues. Patience 30 to 60 minutes.
- The interview takes 20 to 40 minutes in the front chair, then they leave. No
  money moves.
- Record per day: loan applicants arrived, interviewed, gave up, turned away.
  Keep these separate from the existing customer figures.

## 5. Screen

- Staff panel: hire teller or loan officer, each with wage and status.
- Loan officers and applicants have their own colours. Hover says they are a loan
  officer, or applying for a loan.
- Today panel shows the loan figures.

## 6. Saves, tests, docs

- `SAVE_VERSION` 8, no migration. Reject missing or invalid new fields.
- Random commands mixed with ticks: saves succeed, one person per chair and desk,
  nobody stuck. Save and reload at every tick of a busy scenario matches an
  uninterrupted run. Replay verifies.
- Update `ARCHITECTURE.md` and `DESIGN.md`.

## Out of scope

Loan amounts, loan rates, approval, repayments, defaults, other account types,
confidence, bank runs, win or fail.

## Done when

`pnpm check`, `pnpm build` and CI pass, and 100,000 ticks with tellers and loan
officers take under 20 s. Mark the PR ready. Do not merge.

## Report back

PR link; what is done and not done; check results; timing; interface changes;
decisions not covered here; anything fragile.

## Status

- [x] Brief saved and committed
- [x] Section 1 fixes complete
- [x] Draft PR opened
- [x] Section 2 loan desks complete
- [x] Section 3 loan officers complete
- [x] Section 4 loan applicants complete
- [x] Section 5 screen complete
- [ ] Section 6 saves, tests, docs complete
- [ ] Final checks pass and PR marked ready
