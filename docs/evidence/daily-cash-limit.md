# Evidence: the daily cash limit as a crisis measure

Harness: `scripts/dailyLimitEvidence.ts`, run against a sim rebuilt with the
build config (`tsc -p tsconfig.build.json`, dist deleted first — the PR #90
stale-dist lesson). Two scenario strengths, seeds 11 and 23, 30 days, three
cells each: (1) no limit; (2) limit turned on at the first refused withdrawal
at £500; (3) the same, turned off once trust has been above 50 for three
consecutive days.

## The scenario

A genuine liquidity crisis, exactly as specified: a heavily lent bank — 60
days of loose lending against grown deposits (about £350k of deposits against
£68k of reserves at the trigger on seed 11) — in a forced slump, with trust
pushed below 30 at the start (set directly to 12 in the harness, documented
here), the standing cash rule on with the busy-day guard, notice on at the
suggested threshold (£2,000 — the floor binds, as in the withdrawal-notice
evidence), and the realistic responder including emergency borrowing and rush
delivery. The vault floor is dropped to £1,000–£2,000 at the start so the
crisis begins immediately.

## The answer, plainly

**I could not construct a scenario where the bank fails without the limit —
and that is itself the answer.**

In every cell of every seed, at both scenario strengths, the defended bank
suffers **zero refused withdrawals**. Since the limit in cells 2 and 3 is
triggered by the first refusal, **it never even turns on**: all three cells
are row-for-row identical. There is nothing to compare day by day, because
there is no difference to report.

The stress was real, not theatrical:

- Seed 11, hardened scenario: trust falls from 12 to a **minimum of 5**;
  deposits drain from £350k to £135k at the trough; emergency borrowing peaks
  at **£121,716 owed against a £147,069 limit** — four-fifths of everything
  the central bank will lend. Reserves bottom at £16,949. Even so: not one
  refusal, and the bank then recovers — trust climbs back through the 30s and
  40s to 54 by day 30, deposits and accounts growing again.
- Seed 23: same shape — minimum trust 16, peak borrowing £114,850 of £144,154,
  zero refusals, recovery to 55.
- The milder first pass (trust pushed to 25, 45 days of lending) never even
  came close: minimum reserves £38,902, zero refusals.

The notice system does heavy work throughout: 29–33 bookings a month in the
hardened scenario — at trust this low, large withdrawals are constant, and
booking them smooths the vault drain into next-day collections the responder
can fund. The busy-day guard keeps the rush-delivered cash in the vault
instead of sweeping it back out, exactly as the withdrawal-notice evidence
showed. Together with emergency borrowing and rush delivery, the defense
holds even when the town is panicking and the bank has lent almost everything
it can.

## What this means for the feature

The daily limit is a tool for a crisis this evidence cannot produce: one
where the drain outruns rush delivery plus the full borrowing capacity of the
loan book. Within the economy as parameterised today, that scenario does not
arise for a bank that uses the defenses available to it — which is consistent
with the design intent that the limit is a genuine emergency measure with a
real price, not part of the standard response. If a future balance change
makes heavy runs outrun the borrowing cap, the harness above is the place to
demonstrate it.

## Trigger rows (hardened scenario, seed 11, no-limit cell)

| Day | Refused | Limited | Booked | Trust | Deposits | Accounts | Joiners lost | Reserves | Borrowing owed |
| --: | ------: | ------: | -----: | ----: | -------: | -------: | -----------: | -------: | -------------: |
|  62 |       0 |       0 |      1 |    16 |    £354k |      376 |            4 |  £78,660 |             £0 |
|  66 |       0 |       0 |      3 |    17 |    £238k |      241 |            1 |  £43,380 |        £99,934 |
|  71 |       0 |       0 |      1 |    34 |    £135k |      152 |            0 |  £29,837 |       £119,367 |
|  76 |       0 |       0 |      0 |    39 |    £164k |      197 |            4 |  £52,115 |       £120,807 |
|  81 |       0 |       0 |      0 |    44 |    £200k |      234 |            2 | £114,000 |       £121,716 |
|  86 |       0 |       0 |      0 |    49 |    £239k |      276 |            1 | £174,386 |       £121,716 |
|  91 |       0 |       0 |      1 |    54 |    £272k |      300 |            1 | £221,796 |       £121,716 |

The accounts-lost column is organic churn plus the no-opening failure path
only when the limit is on — here the limit never engaged, so these are ordinary
closed-bank/mood losses. The recovery is visible in the table: trust climbing,
depositors returning, borrowing plateauing as the drain ends.
