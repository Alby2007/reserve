# Return cooling-off: borrower personality, relationship and economy

Measured on the measurement harness, BEFORE (main, fixed 90-day cooling-off) vs AFTER
(this branch), over 4 banded-strict styles × 2 plots × 12 seeds × 168 days, horizons
112 and 168 computed from the same runs. All deltas are **paired per-seed** (the same
seed on both sides), reported as the median paired delta plus "N of 12 seeds improved",
because per-seed results swing by tens of thousands of pounds.

The change: after a repaid loan the cooling-off is
`round(90 × personality% × relationship% × economy%)` clamped to [21, 120] days —
personality 43% loyal / 59% ordinary,impatient / 78% bargain,worrier; relationship
100% / 90% / 80% for 1 / 2 / 3+ repaid loans; economy 85 / 100 / 115 / 140% for
strong / steady / soft / slump. Integer percent arithmetic, one rounding at the end.

## What the rule actually applies

6578 repayment events measured on the AFTER side (the midnight after each repayment,
so every figure carries the same +1 day detection lag; BEFORE shows 91 rather than 90
for the same reason):

| group              | mean days applied        |
| ------------------ | ------------------------ |
| overall            | 58.7 (BEFORE: 91.0 flat) |
| first repaid loan  | 58.9                     |
| second repaid loan | 48.9                     |
| loyal              | 42.0                     |
| ordinary           | 56.4                     |
| impatient          | 56.7                     |
| bargain            | 74.5                     |
| worrier            | 74.4                     |

Repeat borrowing rises clearly and consistently: the share of population-borrower
approvals going to borrowers with a previous repaid loan roughly triples in every
style, improving in 11 or 12 of 12 seeds everywhere:

| style                    | plot        | before | after |
| ------------------------ | ----------- | ------ | ----- |
| banded-strict-2t         | edge        | 2.2%   | 5.1%  |
| banded-strict-2t         | high-street | 1.7%   | 4.7%  |
| banded-strict-4t         | edge        | 0.4%   | 4.5%  |
| banded-strict-4t         | high-street | 1.3%   | 6.1%  |
| banded-strict-2t-skilled | edge        | 2.8%   | 6.9%  |
| banded-strict-2t-skilled | high-street | 1.6%   | 9.6%  |
| banded-strict-4t-skilled | edge        | 2.8%   | 8.1%  |
| banded-strict-4t-skilled | high-street | 2.1%   | 8.1%  |

## Headline conclusions

- **The mechanism works exactly as designed**: returning borrowers come back in ~57
  true days on average instead of 90, faster when loyal or proven (second return 48)
  and slower in slumps, and repeat business measurably rises.
- **Throughput rises modestly at 168 days, not at 112.** Approvals/day is flat at
  the 112-day horizon but up at 168 in most seeds for most styles (up to +0.06/day
  median, 7-12 of 12 seeds improving); active loans at the horizon rise by 3-7 in
  most configurations. The cooling-off stops being the only binding constraint, but
  the visit/interview pipeline caps the gain — this is not a breakthrough in
  throughput, and at 112 days it is barely visible at all.
- **Profit impact is mixed and small.** Some configurations improve meaningfully
  (2t-skilled edge +£48/day median at 168, 8/12 seeds) while others worsen slightly
  (2t edge −£18/day). Nothing reaches sustained break-even: almost no seed turns
  cumulative-positive before or after.
- **Credit quality is unchanged**: write-offs per pound lent is flat or slightly
  better nearly everywhere; write-offs per day and the give-up rate are flat.
- **Reserves never bind late** (decline rate ~0 both sides): faster returns do not
  outrun what the bank can fund.

## Grid tables

### Horizon 112 days

Paired per-seed medians, BEFORE → AFTER, with the median paired delta and count of seeds improved (of 12).

| style                    | plot         | metric             | before | after | median delta | improved |
| ------------------------ | ------------ | ------------------ | ------ | ----- | ------------ | -------- |
| banded-strict-2t         | edge-of-town | op profit/day      | -£166  | -£145 | +£2          | 8/12     |
| banded-strict-2t         | edge-of-town | approvals/day      | 0.74   | 0.76  | +0.00        | 6/12     |
| banded-strict-2t         | edge-of-town | active loans       | 35.00  | 33.50 | +0.50        | 6/12     |
| banded-strict-2t         | edge-of-town | write-offs/day     | £257   | £250  | £0           | 4/12     |
| banded-strict-2t         | edge-of-town | repeat share %     | 2.20   | 5.09  | +3.29        | 11/12    |
| banded-strict-2t         | edge-of-town | give-up rate %     | 20.32  | 20.70 | +0.13        | 4/12     |
| banded-strict-2t         | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |
| banded-strict-2t         | high-street  | op profit/day      | -£166  | -£88  | +£10         | 7/12     |
| banded-strict-2t         | high-street  | approvals/day      | 0.79   | 0.78  | -0.02        | 3/12     |
| banded-strict-2t         | high-street  | active loans       | 36.50  | 35.00 | -2.00        | 5/12     |
| banded-strict-2t         | high-street  | write-offs/day     | £277   | £173  | -£4          | 6/12     |
| banded-strict-2t         | high-street  | repeat share %     | 1.71   | 4.72  | +3.19        | 11/12    |
| banded-strict-2t         | high-street  | give-up rate %     | 24.70  | 24.93 | +0.28        | 5/12     |
| banded-strict-2t         | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |
| banded-strict-4t         | edge-of-town | op profit/day      | -£329  | -£330 | -£1          | 4/12     |
| banded-strict-4t         | edge-of-town | approvals/day      | 0.76   | 0.76  | +0.01        | 6/12     |
| banded-strict-4t         | edge-of-town | active loans       | 37.00  | 38.50 | +0.00        | 5/12     |
| banded-strict-4t         | edge-of-town | write-offs/day     | £291   | £305  | £0           | 1/12     |
| banded-strict-4t         | edge-of-town | repeat share %     | 0.42   | 4.48  | +3.27        | 12/12    |
| banded-strict-4t         | edge-of-town | give-up rate %     | 20.79  | 20.67 | -0.10        | 8/12     |
| banded-strict-4t         | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |
| banded-strict-4t         | high-street  | op profit/day      | -£312  | -£308 | +£3          | 8/12     |
| banded-strict-4t         | high-street  | approvals/day      | 0.81   | 0.81  | +0.01        | 6/12     |
| banded-strict-4t         | high-street  | active loans       | 37.00  | 40.00 | +1.50        | 7/12     |
| banded-strict-4t         | high-street  | write-offs/day     | £224   | £242  | £0           | 3/12     |
| banded-strict-4t         | high-street  | repeat share %     | 1.26   | 6.11  | +4.12        | 12/12    |
| banded-strict-4t         | high-street  | give-up rate %     | 24.80  | 24.75 | +0.14        | 5/12     |
| banded-strict-4t         | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 1/12     |
| banded-strict-2t-skilled | edge-of-town | op profit/day      | -£34   | -£55  | -£1          | 6/12     |
| banded-strict-2t-skilled | edge-of-town | approvals/day      | 0.69   | 0.67  | +0.01        | 6/12     |
| banded-strict-2t-skilled | edge-of-town | active loans       | 31.50  | 31.50 | +1.00        | 7/12     |
| banded-strict-2t-skilled | edge-of-town | write-offs/day     | £126   | £136  | £0           | 4/12     |
| banded-strict-2t-skilled | edge-of-town | repeat share %     | 2.78   | 6.90  | +4.82        | 11/12    |
| banded-strict-2t-skilled | edge-of-town | give-up rate %     | 20.73  | 20.91 | -0.11        | 9/12     |
| banded-strict-2t-skilled | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 2/12     |
| banded-strict-2t-skilled | high-street  | op profit/day      | -£104  | -£103 | -£2          | 5/12     |
| banded-strict-2t-skilled | high-street  | approvals/day      | 0.68   | 0.68  | +0.01        | 7/12     |
| banded-strict-2t-skilled | high-street  | active loans       | 31.00  | 30.50 | +1.00        | 7/12     |
| banded-strict-2t-skilled | high-street  | write-offs/day     | £154   | £153  | £0           | 2/12     |
| banded-strict-2t-skilled | high-street  | repeat share %     | 1.61   | 9.60  | +7.71        | 12/12    |
| banded-strict-2t-skilled | high-street  | give-up rate %     | 24.60  | 24.85 | +0.04        | 5/12     |
| banded-strict-2t-skilled | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 3/12     |
| banded-strict-4t-skilled | edge-of-town | op profit/day      | -£240  | -£218 | +£5          | 9/12     |
| banded-strict-4t-skilled | edge-of-town | approvals/day      | 0.63   | 0.66  | +0.02        | 9/12     |
| banded-strict-4t-skilled | edge-of-town | active loans       | 33.00  | 35.50 | +2.50        | 8/12     |
| banded-strict-4t-skilled | edge-of-town | write-offs/day     | £138   | £149  | £0           | 2/12     |
| banded-strict-4t-skilled | edge-of-town | repeat share %     | 2.80   | 8.05  | +5.16        | 11/12    |
| banded-strict-4t-skilled | edge-of-town | give-up rate %     | 20.57  | 20.64 | -0.10        | 6/12     |
| banded-strict-4t-skilled | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 3/12     |
| banded-strict-4t-skilled | high-street  | op profit/day      | -£264  | -£277 | -£9          | 4/12     |
| banded-strict-4t-skilled | high-street  | approvals/day      | 0.68   | 0.65  | -0.01        | 4/12     |
| banded-strict-4t-skilled | high-street  | active loans       | 31.50  | 33.00 | -2.00        | 4/12     |
| banded-strict-4t-skilled | high-street  | write-offs/day     | £120   | £148  | £0           | 1/12     |
| banded-strict-4t-skilled | high-street  | repeat share %     | 2.12   | 8.12  | +6.83        | 12/12    |
| banded-strict-4t-skilled | high-street  | give-up rate %     | 25.12  | 24.84 | -0.01        | 6/12     |
| banded-strict-4t-skilled | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |

Write-offs per pound lent (median across seeds):

- banded-strict-2t edge-of-town: 0.043 → 0.043
- banded-strict-2t high-street: 0.043 → 0.027
- banded-strict-4t edge-of-town: 0.045 → 0.047
- banded-strict-4t high-street: 0.032 → 0.034
- banded-strict-2t-skilled edge-of-town: 0.018 → 0.021
- banded-strict-2t-skilled high-street: 0.027 → 0.024
- banded-strict-4t-skilled edge-of-town: 0.024 → 0.025
- banded-strict-4t-skilled high-street: 0.021 → 0.025

Cumulative operating profit first positive (all styles pooled, 96 paired runs): never in 93 before vs 93 after. Positive days before [60, 82, 91]; after [60, 82, 89].

### Horizon 168 days

Paired per-seed medians, BEFORE → AFTER, with the median paired delta and count of seeds improved (of 12).

| style                    | plot         | metric             | before | after | median delta | improved |
| ------------------------ | ------------ | ------------------ | ------ | ----- | ------------ | -------- |
| banded-strict-2t         | edge-of-town | op profit/day      | -£187  | -£177 | -£18         | 5/12     |
| banded-strict-2t         | edge-of-town | approvals/day      | 0.67   | 0.74  | +0.06        | 7/12     |
| banded-strict-2t         | edge-of-town | active loans       | 31.00  | 33.50 | +6.00        | 8/12     |
| banded-strict-2t         | edge-of-town | write-offs/day     | £257   | £267  | +£34         | 4/12     |
| banded-strict-2t         | edge-of-town | repeat share %     | 2.20   | 5.09  | +3.29        | 11/12    |
| banded-strict-2t         | edge-of-town | give-up rate %     | 21.48  | 21.86 | +0.23        | 3/12     |
| banded-strict-2t         | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 1/12     |
| banded-strict-2t         | high-street  | op profit/day      | -£162  | -£121 | -£23         | 5/12     |
| banded-strict-2t         | high-street  | approvals/day      | 0.70   | 0.72  | +0.00        | 6/12     |
| banded-strict-2t         | high-street  | active loans       | 30.00  | 34.00 | +3.00        | 9/12     |
| banded-strict-2t         | high-street  | write-offs/day     | £254   | £221  | -£7          | 7/12     |
| banded-strict-2t         | high-street  | repeat share %     | 1.71   | 4.72  | +3.19        | 11/12    |
| banded-strict-2t         | high-street  | give-up rate %     | 25.70  | 25.98 | +0.19        | 4/12     |
| banded-strict-2t         | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |
| banded-strict-4t         | edge-of-town | op profit/day      | -£341  | -£317 | +£23         | 6/12     |
| banded-strict-4t         | edge-of-town | approvals/day      | 0.70   | 0.74  | +0.03        | 10/12    |
| banded-strict-4t         | edge-of-town | active loans       | 28.50  | 35.00 | +5.50        | 8/12     |
| banded-strict-4t         | edge-of-town | write-offs/day     | £276   | £288  | -£2          | 6/12     |
| banded-strict-4t         | edge-of-town | repeat share %     | 0.42   | 4.48  | +3.27        | 12/12    |
| banded-strict-4t         | edge-of-town | give-up rate %     | 21.80  | 21.79 | +0.08        | 5/12     |
| banded-strict-4t         | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 1/12     |
| banded-strict-4t         | high-street  | op profit/day      | -£357  | -£290 | +£43         | 8/12     |
| banded-strict-4t         | high-street  | approvals/day      | 0.73   | 0.78  | +0.02        | 10/12    |
| banded-strict-4t         | high-street  | active loans       | 31.50  | 35.00 | +4.00        | 9/12     |
| banded-strict-4t         | high-street  | write-offs/day     | £276   | £226  | -£39         | 8/12     |
| banded-strict-4t         | high-street  | repeat share %     | 1.26   | 6.11  | +4.12        | 12/12    |
| banded-strict-4t         | high-street  | give-up rate %     | 25.80  | 26.06 | +0.11        | 5/12     |
| banded-strict-4t         | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |
| banded-strict-2t-skilled | edge-of-town | op profit/day      | -£82   | -£46  | +£48         | 8/12     |
| banded-strict-2t-skilled | edge-of-town | approvals/day      | 0.60   | 0.62  | +0.01        | 9/12     |
| banded-strict-2t-skilled | edge-of-town | active loans       | 22.50  | 28.50 | +4.50        | 12/12    |
| banded-strict-2t-skilled | edge-of-town | write-offs/day     | £162   | £113  | -£53         | 8/12     |
| banded-strict-2t-skilled | edge-of-town | repeat share %     | 2.78   | 6.90  | +4.82        | 11/12    |
| banded-strict-2t-skilled | edge-of-town | give-up rate %     | 21.89  | 21.79 | -0.17        | 7/12     |
| banded-strict-2t-skilled | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 3/12     |
| banded-strict-2t-skilled | high-street  | op profit/day      | -£132  | -£93  | +£25         | 10/12    |
| banded-strict-2t-skilled | high-street  | approvals/day      | 0.59   | 0.64  | +0.04        | 12/12    |
| banded-strict-2t-skilled | high-street  | active loans       | 24.00  | 33.50 | +7.50        | 10/12    |
| banded-strict-2t-skilled | high-street  | write-offs/day     | £193   | £186  | -£3          | 6/12     |
| banded-strict-2t-skilled | high-street  | repeat share %     | 1.61   | 9.60  | +7.71        | 12/12    |
| banded-strict-2t-skilled | high-street  | give-up rate %     | 25.85  | 25.91 | -0.10        | 8/12     |
| banded-strict-2t-skilled | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 4/12     |
| banded-strict-4t-skilled | edge-of-town | op profit/day      | -£239  | -£224 | -£1          | 6/12     |
| banded-strict-4t-skilled | edge-of-town | approvals/day      | 0.62   | 0.61  | -0.00        | 5/12     |
| banded-strict-4t-skilled | edge-of-town | active loans       | 28.00  | 28.50 | +0.50        | 6/12     |
| banded-strict-4t-skilled | edge-of-town | write-offs/day     | £134   | £150  | +£16         | 4/12     |
| banded-strict-4t-skilled | edge-of-town | repeat share %     | 2.80   | 8.05  | +5.16        | 11/12    |
| banded-strict-4t-skilled | edge-of-town | give-up rate %     | 21.72  | 21.88 | +0.07        | 6/12     |
| banded-strict-4t-skilled | edge-of-town | reserves-decline % | 0.00   | 0.00  | +0.00        | 3/12     |
| banded-strict-4t-skilled | high-street  | op profit/day      | -£301  | -£284 | +£32         | 8/12     |
| banded-strict-4t-skilled | high-street  | approvals/day      | 0.60   | 0.62  | +0.04        | 8/12     |
| banded-strict-4t-skilled | high-street  | active loans       | 23.00  | 30.00 | +6.00        | 10/12    |
| banded-strict-4t-skilled | high-street  | write-offs/day     | £179   | £184  | +£35         | 5/12     |
| banded-strict-4t-skilled | high-street  | repeat share %     | 2.12   | 8.12  | +6.83        | 12/12    |
| banded-strict-4t-skilled | high-street  | give-up rate %     | 25.96  | 26.17 | +0.28        | 4/12     |
| banded-strict-4t-skilled | high-street  | reserves-decline % | 0.00   | 0.00  | +0.00        | 0/12     |

Write-offs per pound lent (median across seeds):

- banded-strict-2t edge-of-town: 0.047 → 0.046
- banded-strict-2t high-street: 0.045 → 0.038
- banded-strict-4t edge-of-town: 0.047 → 0.045
- banded-strict-4t high-street: 0.049 → 0.037
- banded-strict-2t-skilled edge-of-town: 0.029 → 0.020
- banded-strict-2t-skilled high-street: 0.033 → 0.030
- banded-strict-4t-skilled edge-of-town: 0.023 → 0.028
- banded-strict-4t-skilled high-street: 0.035 → 0.031

Cumulative operating profit first positive (all styles pooled, 96 paired runs): never in 91 before vs 92 after. Positive days before [60, 82, 91, 114, 127]; after [60, 82, 89, 146].

## Approvals per day against pool size

Pool size bucketed across all runs, days 15-168 (approvals/day, then active loans):

| pool size | before      | after       |
| --------- | ----------- | ----------- |
| 300-349   | 0.70 / 29.5 | 0.70 / 29.8 |
| 350-399   | 0.55 / 30.3 | 0.62 / 32.2 |

At pools of 350+ the AFTER runs convert the larger pool into noticeably more
approvals (0.62 vs 0.55 per day) — the cooling-off was part of what capped larger
pools — though still below the smaller-pool rate, because a bigger pool dilutes
per-borrower visit frequency. The cooling-off constraint is partially, not fully,
relieved.

## The long-slump seed

Seed 125 has a 58-day slump starting on day 40. Measured on banded-strict-2t-skilled,
edge-of-town:

- **Cooling-off in the slump window: 75.4 days mean vs 53.7 outside it** (AFTER;
  both figures carry the +1 day detection lag). BEFORE is flat 91 regardless. The
  economy factor does exactly what it was designed to do: in a slump, repaid
  borrowers stay away roughly 20 days longer, so demand ebbs precisely when the
  town is least able to borrow — and returns faster when the economy recovers.
- Approvals/day in the slump window was 0.68 AFTER vs 0.73 BEFORE (outside the
  slump 0.55 vs 0.39) — the windows are too short and confounded by pipeline
  lag to read profit or throughput conclusions into; the reliable slump effect
  is the cooling-off length itself.
- Repeat share of approvals still rose (3.4% before → 5.0% after) and the pool
  kept growing through the slump at the reduced slump rate in both versions.

## Methodology notes

- The harness is `scripts/returnCoolingOffEvidence.ts`, run identically on both
  sides; it reads only public sim state. Horizon 112/168 summaries come from the
  same 168-day runs.
- Cooling-off detection carries a +1 day lag (measured the midnight after the
  repayment), confirmed by BEFORE reading 91.0 where the true fixed value is 90.
  True AFTER means are therefore about a day shorter than printed; the before/after
  comparison is unaffected because the lag is identical on both sides.
- Give-up rate counts deposit and loan-applicant give-ups over all served customers.
