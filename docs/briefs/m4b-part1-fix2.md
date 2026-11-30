# Brief M4b part 1 fix 2: shared seats and saving

Work on the existing branch `m4b-desks` (PR #8), starting from 11f8200.

## 1. One seat, one workstation (`packages/sim`)

Today desks can share a chair, and so can teller counters.

- A chair serves at most one workstation, whether as a teller chair, officer
  chair or applicant's front chair. Among counters and desks that would otherwise
  work, the one placed first keeps the chair. The other is not usable.
- A floor tile belongs to at most one desk's waiting line. Lines are claimed in
  placement order and stop before a claimed tile.
- Hovering a blocked desk or counter says its chair is already in use. Desk hover
  shows the correct number of places.
- Staff and applicants at a workstation that stops being usable are reassigned
  as they are now.

## 2. Saving

- A save made after any tick or any command must load.
- Known failures: with a loan interview under way, (a) fire that officer while
  another desk is free, or (b) remove the desk. Saving straight after the command
  fails to load with "customer is outside allowed customer floor".
- Applicants who are walking or leaving may be on a chair. Loading must still
  reject a waiting or interviewed applicant on a chair other than their desk's
  front chair.

## 3. Tests and docs

- Extend the random test: several desks placed close together so chairs and lines
  collide, random item removal and officer firing, at least 5 seeds.
- Check after every tick and command: no two seated staff or settled applicants
  share a tile, counting both together; the save loads.
- Assert that interviews actually happen, so the test cannot pass on an unusable
  office.
- Update `ARCHITECTURE.md` and `DESIGN.md`.

## Out of scope

Teller queue behaviour, loan money rules and anything else new.

## Done when

`pnpm check`, `pnpm build` and CI pass, and everything is pushed to PR #8. Do not
merge.

## Status

- [x] Brief saved and committed
- [x] Section 1 one seat one workstation complete
- [x] Section 2 saving fixes complete
- [x] Section 3 tests and docs complete
- [ ] Final verification: check/build/CI pass
