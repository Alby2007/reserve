# Brief: loan-office reachability feedback — the lying checklist

## Evidence

Real player replay (`reserve-replay-tick-37651.json`, verified genuine): every loan
applicant spawned, walked the pavement, stopped off-plot with an empty path and no
target (customer-936 pinned mid-bug: `walking-in` at (-1,12), `pathLen: 0`, null
targets), burned patience, and left. Zero loan interviews ever happened despite a
valid office, a usable loan desk, and a seated loan officer.

Root cause, confirmed experimentally by the owner: the only route from the bank
entrance to the office passed through an **unzoned enclosed corridor**. The movement
system's deliberate rule (`movement.ts`, carefully commented): enclosed indoor floor
with no public zoning is not public circulation space — banking-hall tiles are
public, office tiles are enterable by loan applicants only when the office holds a
usable desk, unzoned enclosed tiles are staff-only. Staff pathed fine; loan
applicants computed no-route. The owner rezoned the corridor and the system
immediately worked.

## Signed ruling

**The access rule stays.** Unzoned enclosed floor remains staff-only circulation —
this is correct game design (public circulation must be zoned; layout problems are
the gameplay). This brief fixes ONLY the discoverability failure. Do not relax the
rule, do not make unzoned floor publicly walkable, even partially.

## The defect: every signal said "working"

While applicants silently failed, the game showed: green office-valid checklist,
usable loan desk, seated officer. Nothing anywhere indicated the true problem. Two
distinct silences, both in scope:

### 1. The reachability check tests the wrong access class

The office validity requirements include "at least one of each required item is
reachable from outside" — which evidently passed while loan applicants could not
physically arrive. Investigate how that reachability is computed (it appears to use
staff-style or access-agnostic pathing). The reachability that matters for a loan
office is **loan-applicant reachability through public circulation** — the same
access rules the movement system applies (`customerTileWalkable` with
`loan-applicant` access and the office's own enterable keys).

Required: the validity/usability signals a player sees must agree with the physical
reality customers experience. If loan applicants cannot reach the office, the office
(or the desk's usability derivation) must say so, with the real reason — not generic
"unreachable" but something the player can act on, along the lines of "customers
cannot reach this office through public circulation — enclose and zone a public
route". Exact wording is implementer's choice but must identify circulation/zoning
as the problem.

Investigate and report where else this mismatch exists: does the banking-hall
teller-counter usability correctly account for customer access? Does anything else
validate against staff access while customers experience a stricter rule? Report
each finding in the PR body; fix only loan-relevant cases in this milestone unless a
counter case is clearly the same bug (disclose either way).

Caution: the derivation must not become circular or order-dependent in a way that
lies transiently — e.g. the office's own enterable keys depend on desk usability
which would depend on reachability. Think through the dependency direction and
explain the chosen design in the PR. It may be correct to compute reachability
treating the office's tiles as enterable unconditionally (the applicant is allowed
in once the desk exists) while applying the public-circulation rule to everything
between the entrance and the office door.

### 2. Route-failed applicants are invisible

Applicants who cannot route loiter off-plot and leave with no accounting anywhere.
The customer data model already carries route-failure fields (`routeFailedLayoutRevision`,
`routeFailedTargetX/Y`, `queueRouteFailedSinceTick`) — investigate what accounting or
feedback already exists for route failure (figures? events?) and surface it honestly:
at minimum the failure must be visible somewhere a player can find it — e.g. a figure
in the Today panel, a rejection-style event, or inspect-hover text on the loitering
customer saying why they cannot proceed. Implementer recommends the lightest honest
option consistent with existing feedback machinery; do not invent a notification
system.

## Tests required

Regression-first:

1. **The corridor scenario**: bank with a valid office reachable only through
   unzoned enclosed corridor — pin that the visibility signal (checklist requirement
   or usability explanation) reports unreachable-by-customers, while staff seating
   still works. Rezone the corridor tiles as banking-hall → the signal clears and
   applicants path. This mirrors the owner's exact experiment.
2. **Applicant accounting**: route-failed loan applicants are accounted wherever the
   chosen surfacing puts them.
3. No regression to ordinary reachable offices — existing loan tests pass unchanged.
4. Full `pnpm check` green; determinism-sensitive evidence as needed if sim behavior
   changes affect hashes (they may — new figures or events change the world; if so,
   SAVE_VERSION/serialization implications must be assessed and disclosed, absent-means-
   default preferred).

## Explicitly out of scope

- No change to the access rule (signed ruling above).
- No relaxation of what counts as public circulation.
- No new notification/alert system.
- No changes to loan economics, interviews, or queue behavior.
- Fixing non-loan reachability mismatches beyond disclosure (unless clearly the same
  bug — see above).

## Verification expectations (for the PR)

- Fails-before evidence on the corridor-scenario test.
- Browser evidence: reproduce the owner's layout (or a reduced version), show the
  office checklist/usability reporting the real problem, then the rezone fixing it —
  before/after screenshots.
- Honest report of any transient/consistency edge cases discovered (e.g. mid-edit
  states where the corridor is half-zoned).
