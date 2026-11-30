# Brief M4b part 1 fix: desk queues, chairs and loan figures

Work on the existing branch `m4b-desks` (PR #8), starting from 9e1d0d9.

## 1. Waiting places (`packages/sim`)

Today up to three applicants stack on one chair.

- A desk's waiting places are the front chair, then free office floor tiles in a
  straight line beyond it. The line stops at a wall, the room edge or any item,
  including another chair.
- One applicant per place, counting those still walking to it.
- A new applicant goes to the staffed desk with the shortest line that has a free
  place. If none has one, count them as turned away from loans.
- Applicants who lose their place (layout change, officer fired) take a free
  place at another staffed desk. If staffed desks exist but are full, they leave
  and count as gave up. If no desk is staffed, they wait as they do now, without
  two ending up on one tile.
- Desk hover also shows the number of places, for example "(2 places)".

## 2. Chairs and offices

- An applicant may only enter the front chair of the desk they are heading to,
  and may leave the chair they are on. They never walk through or wait on any
  other chair.
- A desk is usable only if its front chair can be reached from the street under
  that rule.
- Applicants may enter only offices that contain a usable loan desk.
- A layout change must never leave an applicant stuck.

## 3. Figures and wording

- Count applicants as turned away from loans when there is no usable loan desk.
- Add "Loans unserved at closing". Every arrived applicant ends the day as
  exactly one of interviewed, gave up or unserved at closing. Save it, validate
  it and show it in Today. Keep `SAVE_VERSION` 8, since version 8 is not merged.
- A loan officer's status reads "At desk" or "No desk".

## 4. Tests and docs

- Extend the random test: at least 28 in-game days, two desks, three officers,
  and random desk, chair, wall and door changes in the office.
- Check throughout: no two waiting or interviewed applicants share a tile; no
  applicant is on a chair these rules forbid; arrivals match the figures; saves
  load.
- Update `ARCHITECTURE.md` and `DESIGN.md`.

## Out of scope

Loan amounts, rates, approval, repayments, defaults and anything else new.

## Done when

`pnpm check`, `pnpm build` and CI pass, 100,000 ticks with 4 tellers and 2 loan
officers take under 20 s, and everything is pushed to PR #8. Do not merge.

## Status

- [x] Brief saved and committed
- [x] Section 1 waiting places complete
- [x] Section 2 chairs and offices complete
- [x] Section 3 figures and wording complete
- [x] Section 4 tests and docs complete
- [x] Final verification: check/build pass, perf 1.84 s; CI pending on push
