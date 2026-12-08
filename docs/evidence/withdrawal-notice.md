# Withdrawal notice — evidence

Harnesses: `scripts/noticeEvidence2.ts` (prevention scenario, rule ON in all
cells as real players run it) and `scripts/firedTellerEvidence.ts` (fired-teller
rerun). Scenario: the PR #89 prevention crisis — a healthy pace-built bank
(trust 80+, ~370 accounts, loan book in place) whose vault floor is dropped
below a busy day at day 45. The realistic responder acts in every cell:
checked every 30 game minutes during opening hours, borrowing when reserves
are short and rushing `capacity − vault` capped by reserves-after-fee.
Seeds 11/23, natural economy and forced slump, 30 days.

## Headline answers after the amendment

**Does the defended bank hold above the panic line now? Yes — emphatically,
and it is the guard that does it.** With the standing cash rule on in every
cell, the guarded rule never sweeps emergency cash out of the vault, and the
prevention scenario collapses to a non-event: **zero refusals in every cell,
minimum trust 86–100, day-30 trust 100 everywhere** — including the cells
with notice off. On main without the guard the same cells cascade to trust 0
with 61–83 refusals and ~280 of 372 accounts lost (the pre-amendment rows
below, which are exactly "notice off, rule without guard").

**The recalibrated threshold engages.** The 90th-percentile balance at the
trigger computes to the £2,000 floor in every seed (balances average ~£900;
the percentile rounds down to the £500 step and the floor binds). At £2,000,
10–22 withdrawals a month book instead of paying at the counter, and 10–21
collect successfully the next day — the mechanism operating end-to-end in a
live economy at scale. Its marginal effect on trust is invisible here only
because the guard already prevents every refusal; what the bookings do is
convert those withdrawals into planned next-day cash movements, which is what
frees the player from having to size the vault for same-day demand.

## Mandated comparison (rule ON in all cells)

30-day totals/minima. The "no guard" column reuses the pre-amendment runs —
identical scenario, responder, seeds, and crisis state; Part 1 was inert in
them (fully staffed bank) and notice was off, so neither amendment affects
the comparison.

| seed | economy | cell              | threshold | day-1 refused | total refused | bookings | collected | min trust | day-30 trust | accounts end | fees (£) | interest (£) |
| ---- | ------- | ----------------- | --------- | ------------- | ------------- | -------- | --------- | --------- | ------------ | ------------ | -------- | ------------ |
| 11   | natural | main, no guard    | —         | 0             | 66            | 0        | 0         | 0         | 18           | 88           | 16,680   | 5,653        |
| 11   | natural | guard, notice off | —         | 0             | 0             | 0        | 0         | 96        | 100          | 401          | 16,920   | 7,687        |
| 11   | natural | guard, notice on  | £2,000    | 0             | 0             | 12       | 10        | 96        | 100          | 415          | 16,920   | 7,687        |
| 11   | slump   | main, no guard    | —         | 0             | 61            | 0        | 0         | 0         | 0            | 75           | 16,680   | 6,001        |
| 11   | slump   | guard, notice off | —         | 0             | 0             | 0        | 0         | 86        | 100          | 413          | 16,920   | 7,687        |
| 11   | slump   | guard, notice on  | £2,000    | 0             | 0             | 18       | 16        | 86        | 100          | 393          | 16,920   | 7,687        |
| 23   | natural | main, no guard    | —         | 6             | 83            | 0        | 0         | 0         | 6            | 76           | 16,620   | 8,745        |
| 23   | natural | guard, notice off | —         | 0             | 0             | 0        | 0         | 100       | 100          | 425          | 17,040   | 721          |
| 23   | natural | guard, notice on  | £2,000    | 0             | 0             | 22       | 21        | 100       | 100          | 397          | 16,510   | 721          |
| 23   | slump   | main, no guard    | —         | 6             | 63            | 0        | 0         | 0         | 23           | 99           | 16,620   | 8,789        |
| 23   | slump   | guard, notice off | —         | 0             | 0             | 0        | 0         | 86        | 100          | 402          | 17,040   | 721          |
| 23   | slump   | guard, notice on  | £2,000    | 0             | 0             | 12       | 12        | 86        | 100          | 431          | 17,040   | 721          |

Notes on the numbers:

- Seed 23's day-one refusals disappear entirely now: the guard keeps the
  vault stocked to busy-day levels from the first morning, so even the first
  afternoon never runs dry. (Before the guard those six refusals always
  landed before any response was possible.)
- Fees are _higher_ with the guard, not lower — the defended bank keeps
  ordering and rushing cash it actually uses, instead of cascading into a
  fee-less death spiral. Interest is lower where borrowing stops being
  needed (seed 23) and higher where the bank stays liquid enough to keep
  borrowing and repaying (seed 11). Both are the shape of a bank that
  survives.
- Account counts diverge a little between notice-off and notice-on despite
  identical refusal counts: bookings change the order randomness is consumed
  downstream of the crisis, and leaver lotteries are chaotic. There is no
  systematic direction.

## Day-by-day shape (seed 11, natural economy)

### seed 11 natural, notice-off (threshold None)

| day | refused | booked | collected | trust | accounts | reserves | owed    |
| --- | ------- | ------ | --------- | ----- | -------- | -------- | ------- |
| 67  | 0       | 0      | 0         | 96    | 382      | 2611277  | 1960000 |
| 68  | 0       | 0      | 0         | 97    | 379      | 10236883 | 9210000 |
| 69  | 0       | 0      | 0         | 98    | 378      | 11515924 | 9210000 |
| 70  | 0       | 0      | 0         | 99    | 374      | 12176808 | 9210000 |
| 71  | 0       | 0      | 0         | 100   | 373      | 13119107 | 9210000 |
| 72  | 0       | 0      | 0         | 100   | 373      | 14145836 | 9210000 |
| 73  | 0       | 0      | 0         | 100   | 373      | 14351126 | 9210000 |
| 74  | 0       | 0      | 0         | 100   | 378      | 16180586 | 9210000 |
| 75  | 0       | 0      | 0         | 100   | 382      | 16999202 | 9210000 |
| 76  | 0       | 0      | 0         | 100   | 381      | 17965035 | 9210000 |
| 77  | 0       | 0      | 0         | 100   | 383      | 18544033 | 9210000 |
| 78  | 0       | 0      | 0         | 100   | 384      | 19838148 | 9210000 |

### seed 11 natural, notice-on (threshold 200000)

| day | refused | booked | collected | trust | accounts | reserves | owed    |
| --- | ------- | ------ | --------- | ----- | -------- | -------- | ------- |
| 67  | 0       | 0      | 0         | 96    | 382      | 2611277  | 1960000 |
| 68  | 0       | 0      | 0         | 97    | 379      | 10236883 | 9210000 |
| 69  | 0       | 0      | 0         | 98    | 378      | 11515924 | 9210000 |
| 70  | 0       | 0      | 0         | 99    | 374      | 12176808 | 9210000 |
| 71  | 0       | 1      | 0         | 100   | 374      | 13358924 | 9210000 |
| 72  | 0       | 0      | 0         | 100   | 375      | 14152946 | 9210000 |
| 73  | 0       | 0      | 1         | 100   | 376      | 15679504 | 9210000 |
| 74  | 0       | 1      | 0         | 100   | 373      | 16714986 | 9210000 |
| 75  | 0       | 1      | 1         | 100   | 374      | 17160894 | 9210000 |
| 76  | 0       | 0      | 1         | 100   | 378      | 18377142 | 9210000 |
| 77  | 0       | 0      | 0         | 100   | 385      | 20037588 | 9210000 |
| 78  | 0       | 4      | 0         | 100   | 389      | 20804018 | 9210000 |

## Fired-teller rerun after the Part 1 revert

PR #87 scenario, both tellers fired at day 45, no response, 30 days:

| seed | total refused | total turned away | day-30 trust | accounts end |
| ---- | ------------- | ----------------- | ------------ | ------------ |
| 11   | 8,724         | 9,180             | 0            | 362          |
| 23   | 8,522         | 8,947             | 0            | 358          |

Matches main's behaviour exactly (the PR #87/#88 rows: ~8.7–9k refusals,
trust 0). Unstaffed-counter withdrawal failures count as refused **and**
turned away again, so firing every teller mid-run traps no one for free:
shut doors are refusing to pay, and trust collapses exactly as it did on
main.

## Caveats

- The £2,000 floor binding in every cell means this evidence does not test
  the percentile computation at scale — it is pinned by unit tests instead.
  In this economy the floor _is_ the suggestion, which is the correct outcome
  for balances this small.
- The "main, no guard" rows are reused from the pre-amendment harness rather
  than rerun; the scenario is deterministic and neither amendment touched any
  code path those runs exercise (fully staffed bank, notice off).
- The responder acts at 30-minute grain and is a best-case manual player.
- Slump rows force the condition at the branch point.
