# Brief: flip loan-desk seating — officer on the facing side, applicants behind

## Context

Owner decision from live play: the loan desk's seating assignment is backwards for
how offices naturally get built. Currently (`workstations.ts`): the desk's facing
direction defines `front` (the tile it faces toward) and `rear` (behind); the
**officer takes the rear chair**, the **applicant takes the front chair**, and the
waiting line extends from the front chair deeper in the facing direction. The owner
wants the assignment inverted: the officer should sit on the facing side and
applicants behind the desk, so the officer sits deeper in the office and applicants
stay nearer the entrance side.

## Signed change

Invert the seating/queueing semantics of the loan desk:

- **Officer: the front chair** (the tile the desk faces toward).
- **Applicant being interviewed: the rear chair** (behind the desk).
- **Waiting line**: extends from the rear chair continuing in that direction
  (opposite the facing) through free office floor tiles — mirroring the current
  geometry but inverted.
- Everything structural stays symmetric: both chairs still required, one-applicant-
  per-place rules unchanged, interview mechanics unchanged, capacity derivation
  unchanged in kind — only which side is which flips.

## Ripple audit — implementer must find every consumer

The front/rear distinction participates in more than seating. Audit and flip each
consistently, listing every touchpoint in the PR:

- workstation derivation (`workstations.ts` — front/rear/chair assignment, line
  tile enumeration)
- reachability measurements for usability (front-chair reachability currently
  measured for applicants — becomes rear)
- interview seating positions during service
- any art/render positioning keyed off front/rear (people positions in the renderer)
- hover/inspect text mentioning arrangement
- tests pinning the old arrangement — update deliberately, never silently

## The migration question — must be addressed head-on

Existing saves and existing player banks have desks placed under the old semantics.
After the flip, those desks behave inverted — officers and applicants swap sides,
lines re-form in the opposite direction. This is a semantic inversion, not an
additive change, so absent-means-default does not apply. The implementer must:

- state plainly in the PR what happens to a mid-game save loaded across the change
  (officer teleports? reseats next tick? line re-derives?);
- assess whether SAVE_VERSION should bump or whether the re-derivation is benign
  (it may well be — workstations derive rather than persist — investigate and
  justify either way);
- the owner accepts behavioral inversion in existing banks as a dev-phase game —
  but the PR must say exactly what a player will observe.

## Tests required

- Derivation pins inverted: officer chair on facing side, applicant/line behind.
- End-to-end: interview happens with participants on the correct tiles; line forms
  in the inverted direction; one-per-place enforcement unchanged.
- Regression suite green; determinism hashes will legitimately shift for any pinned
  world exercising loan desks — explain precisely which and why, no blanket re-pinning
  without per-pin justification.

## Verification

- Browser evidence: an office laid out like the owner's (desk facing the office
  entrance side) showing the officer seated deeper in the office and applicants
  queueing on the entrance side — before/after not needed, just the correct end state.
- Confirm mirrored geometry: a desk facing each of the four directions derives
  correctly (rotation symmetry pin).
