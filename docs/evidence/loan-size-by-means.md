# Loan size by means and per-band caps evidence

Harness: `scripts/loanSizeEvidence.ts` (same script for BEFORE and AFTER). Styles `banded-strict-2t` (2 tellers) and `banded-strict-4t` (4 tellers), both strict lending, 200bps saver rate, band rates 700/800/1,000bps — the low/medium/high triple the risk-priced and adaptive styles start from in `risk-based-pricing.md` — otherwise the cautious style. 12 seeds (1-12) x both plots x 56 days per configuration. BEFORE is the harness-only commit (flat £1,000-£15,000 asks, no caps); AFTER adds means-scaled asks and caps. Cap runs cap the named band at £3,000.

Calibration of the ask constants (LOAN_ASK_BASE_MAX_PENCE £5,200, LOAN_ASK_MEANS_SPAN_PENCE £21,350 — pence values 520,000/2,135,000): measured mean ask over fresh 300-borrower pools at a steady economy, seeds 1-5: **low £10,193 (+1.9% vs the £10,000 target), medium £7,843 (-2.0% vs £8,000), high £5,607 (+1.9% vs £5,500)** — all within the required 5%. Ordering strong > steady > soft > slump holds for every band.

## What the BEFORE/AFTER comparison shows

- Asks now separate cleanly by creditworthiness as designed: low-truth borrowers ask about £10,200-10,500, medium about £7,300-7,700, high about £5,300-5,600, versus a flat ~£8,000 for everyone before.
- Strict strictness means only low-assessed applicants are ever approved, so the medium and high bands show zero lending in every run, before and after. The per-band tables below are therefore mostly a low-band story.
- Low-band volume rose in three of four style/plot combinations (median up to +£63k lent, e.g. £314,550 to £364,200 for 2t edge-of-town), because low-creditworthiness borrowers — most of the approved low-assessed pool — now ask for more. It was roughly flat for 4t edge-of-town.
- Write-offs move both ways across seeds with no consistent direction (edge-of-town medians up £2.8k for 2t, down £2.5k for 4t; high-street medians down slightly). Day-56 lending is early in loan terms, so write-offs are censored and noisy.
- Operating profit per day over days 15-56 stays negative everywhere and the cumulative figure never turns positive in any seed, before or after. The change is mixed and inside seed noise: better on high-street for 2t (-£223.59 to -£180.03), worse on edge-of-town for 2t (-£266.67 to -£286.69) and high-street for 4t (-£260.95 to -£324.24), flat for 4t edge-of-town. **Honestly: this PR does not make strict banded lending profitable; it mostly increases low-band volume at roughly the same unit economics.**
- Customer give-up rates are unchanged (14.1-14.6% edge, 17.6-17.7% high-street), as expected — nothing in the customer path changed.
- Active loans at day 56 are flat (30-34 across configurations), because bigger asks do not change approval counts, only principal.

## Caps

- The instructed comparison — high band capped at £3,000 vs no cap — is **vacuous under strict strictness**: high-assessed applicants are never approved, so high-band lending is zero in every run and the cap changes nothing (rows are identical). It does verify that a non-binding cap is exactly inert.
- As a supplementary binding test I also capped the **low** band at £3,000. There the cap works as designed: low-band amount lent falls about two-thirds (e.g. £364,200 to £126,800 on 2t edge-of-town), while active loan counts barely move (smaller principals, same approvals). The profit effect is mixed and small — better where write-offs dominated (edge-of-town 2t -£286.69 to -£191.10 per day), worse where the interest was paying (high-street 2t -£180.03 to -£258.78) — consistent with low-band unit economics hovering around zero, so cutting volume mostly trades interest for avoided write-offs one-for-one.

## Tables

## BEFORE vs AFTER comparison (median across 12 seeds)

| style            | plot         | metric                            | BEFORE      | AFTER       |
| ---------------- | ------------ | --------------------------------- | ----------- | ----------- |
| banded-strict-2t | edge-of-town | active loans day 56               | 31          | 34          |
| banded-strict-2t | edge-of-town | operating profit/day 15-56        | -£266.67    | -£286.69    |
| banded-strict-2t | edge-of-town | give-up rate                      | 14.3%       | 14.1%       |
| banded-strict-2t | edge-of-town | low band amount lent              | £314,550.00 | £364,200.00 |
| banded-strict-2t | edge-of-town | low band written off              | £12,479.84  | £15,299.40  |
| banded-strict-2t | edge-of-town | mean ask, low creditworthiness    | £8,335.94   | £10,179.67  |
| banded-strict-2t | edge-of-town | mean ask, medium creditworthiness | £8,123.02   | £7,734.59   |
| banded-strict-2t | edge-of-town | mean ask, high creditworthiness   | £8,022.42   | £5,435.59   |
| banded-strict-2t | high-street  | active loans day 56               | 30          | 30          |
| banded-strict-2t | high-street  | operating profit/day 15-56        | -£223.59    | -£180.03    |
| banded-strict-2t | high-street  | give-up rate                      | 17.7%       | 17.6%       |
| banded-strict-2t | high-street  | low band amount lent              | £335,250.00 | £346,850.00 |
| banded-strict-2t | high-street  | low band written off              | £8,959.55   | £7,462.52   |
| banded-strict-2t | high-street  | mean ask, low creditworthiness    | £8,290.28   | £10,463.99  |
| banded-strict-2t | high-street  | mean ask, medium creditworthiness | £7,647.51   | £7,319.77   |
| banded-strict-2t | high-street  | mean ask, high creditworthiness   | £8,003.79   | £5,329.24   |
| banded-strict-4t | edge-of-town | active loans day 56               | 34          | 32          |
| banded-strict-4t | edge-of-town | operating profit/day 15-56        | -£401.15    | -£402.56    |
| banded-strict-4t | edge-of-town | give-up rate                      | 14.6%       | 14.3%       |
| banded-strict-4t | edge-of-town | low band amount lent              | £341,000.00 | £337,850.00 |
| banded-strict-4t | edge-of-town | low band written off              | £11,226.19  | £8,726.93   |
| banded-strict-4t | edge-of-town | mean ask, low creditworthiness    | £8,174.55   | £10,317.05  |
| banded-strict-4t | edge-of-town | mean ask, medium creditworthiness | £7,894.27   | £7,567.77   |
| banded-strict-4t | edge-of-town | mean ask, high creditworthiness   | £8,285.04   | £5,633.29   |
| banded-strict-4t | high-street  | active loans day 56               | 32          | 34          |
| banded-strict-4t | high-street  | operating profit/day 15-56        | -£260.95    | -£324.24    |
| banded-strict-4t | high-street  | give-up rate                      | 17.6%       | 17.7%       |
| banded-strict-4t | high-street  | low band amount lent              | £311,800.00 | £375,250.00 |
| banded-strict-4t | high-street  | low band written off              | £7,629.55   | £6,878.58   |
| banded-strict-4t | high-street  | mean ask, low creditworthiness    | £8,056.55   | £10,490.93  |
| banded-strict-4t | high-street  | mean ask, medium creditworthiness | £7,774.23   | £7,378.07   |
| banded-strict-4t | high-street  | mean ask, high creditworthiness   | £7,933.15   | £5,484.86   |

### BEFORE: banded-strict-2t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=512, pooled mean)    | £8,335.94                              |
| mean ask, medium creditworthiness (n=769, pooled mean) | £8,123.02                              |
| mean ask, high creditworthiness (n=736, pooled mean)   | £8,022.42                              |
| low band amount lent                                   | £314,550.00 [£261,700.00..£410,800.00] |
| low band interest earned                               | £12,980.45 [£9,721.50..£17,043.67]     |
| low band written off                                   | £12,479.84 [£803.68..£27,658.02]       |
| low band recovered                                     | £987.16 [£0.00..£4,240.36]             |
| low band net per £100 lent                             | 0.7 [-2.4..4.5]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 31.0 [28.0..41.0]                      |
| operating profit/day, days 15-56                       | -£266.67 [-£556.46..-£6.45]            |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.3% [13.1..15.4]                     |

### BEFORE: banded-strict-2t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=566, pooled mean)    | £8,290.28                              |
| mean ask, medium creditworthiness (n=762, pooled mean) | £7,647.51                              |
| mean ask, high creditworthiness (n=712, pooled mean)   | £8,003.79                              |
| low band amount lent                                   | £335,250.00 [£229,100.00..£375,300.00] |
| low band interest earned                               | £13,249.60 [£9,703.26..£16,542.77]     |
| low band written off                                   | £8,959.55 [£0.00..£24,713.03]          |
| low band recovered                                     | £315.21 [£0.00..£5,056.42]             |
| low band net per £100 lent                             | 1.6 [-3.3..4.7]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 30.0 [19.0..37.0]                      |
| operating profit/day, days 15-56                       | -£223.59 [-£473.72..£26.63]            |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.7% [16.8..18.9]                     |

### BEFORE: banded-strict-4t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=554, pooled mean)    | £8,174.55                              |
| mean ask, medium creditworthiness (n=768, pooled mean) | £7,894.27                              |
| mean ask, high creditworthiness (n=722, pooled mean)   | £8,285.04                              |
| low band amount lent                                   | £341,000.00 [£244,500.00..£401,400.00] |
| low band interest earned                               | £14,490.68 [£9,796.35..£15,497.92]     |
| low band written off                                   | £11,226.19 [£3,528.61..£30,431.92]     |
| low band recovered                                     | £1,417.08 [£0.00..£6,565.77]           |
| low band net per £100 lent                             | 1.4 [-5.0..3.8]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.0 [21.0..42.0]                      |
| operating profit/day, days 15-56                       | -£401.15 [-£836.75..-£209.90]          |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.6% [13.5..15.8]                     |

### BEFORE: banded-strict-4t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=550, pooled mean)    | £8,056.55                              |
| mean ask, medium creditworthiness (n=776, pooled mean) | £7,774.23                              |
| mean ask, high creditworthiness (n=745, pooled mean)   | £7,933.15                              |
| low band amount lent                                   | £311,800.00 [£233,500.00..£377,600.00] |
| low band interest earned                               | £13,301.41 [£10,083.95..£16,522.84]    |
| low band written off                                   | £7,629.55 [£0.00..£29,498.38]          |
| low band recovered                                     | £0.00 [£0.00..£3,709.88]               |
| low band net per £100 lent                             | 1.8 [-4.7..4.1]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 31.5 [23.0..38.0]                      |
| operating profit/day, days 15-56                       | -£260.95 [-£875.32..-£134.46]          |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.6% [16.0..19.7]                     |

### AFTER: banded-strict-2t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=551, pooled mean)    | £10,179.67                             |
| mean ask, medium creditworthiness (n=717, pooled mean) | £7,734.59                              |
| mean ask, high creditworthiness (n=753, pooled mean)   | £5,435.59                              |
| low band amount lent                                   | £364,200.00 [£279,100.00..£434,000.00] |
| low band interest earned                               | £14,917.32 [£12,525.58..£18,838.18]    |
| low band written off                                   | £15,299.40 [£4,207.16..£22,572.67]     |
| low band recovered                                     | £1,747.21 [£0.00..£5,936.28]           |
| low band net per £100 lent                             | 0.8 [-1.4..3.2]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.5 [23.0..44.0]                      |
| operating profit/day, days 15-56                       | -£286.69 [-£498.52..-£73.54]           |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.1% [13.1..15.4]                     |

### AFTER: banded-strict-2t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=586, pooled mean)    | £10,463.99                             |
| mean ask, medium creditworthiness (n=779, pooled mean) | £7,319.77                              |
| mean ask, high creditworthiness (n=701, pooled mean)   | £5,329.24                              |
| low band amount lent                                   | £346,850.00 [£264,500.00..£423,700.00] |
| low band interest earned                               | £14,168.92 [£11,004.54..£17,308.05]    |
| low band written off                                   | £7,462.52 [£0.00..£26,190.62]          |
| low band recovered                                     | £0.00 [£0.00..£3,253.70]               |
| low band net per £100 lent                             | 2.3 [-3.1..4.7]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 30.0 [19.0..37.0]                      |
| operating profit/day, days 15-56                       | -£180.03 [-£625.97..£22.71]            |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.6% [16.8..18.9]                     |

### AFTER: banded-strict-4t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=528, pooled mean)    | £10,317.05                             |
| mean ask, medium creditworthiness (n=757, pooled mean) | £7,567.77                              |
| mean ask, high creditworthiness (n=739, pooled mean)   | £5,633.29                              |
| low band amount lent                                   | £337,850.00 [£245,700.00..£435,500.00] |
| low band interest earned                               | £12,916.25 [£10,394.44..£18,105.42]    |
| low band written off                                   | £8,726.93 [£0.00..£38,480.48]          |
| low band recovered                                     | £1,045.18 [£0.00..£6,144.23]           |
| low band net per £100 lent                             | 1.3 [-6.3..4.4]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 31.5 [21.0..42.0]                      |
| operating profit/day, days 15-56                       | -£402.56 [-£1,034.94..-£158.84]        |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.3% [13.4..15.8]                     |

### AFTER: banded-strict-4t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=562, pooled mean)    | £10,490.93                             |
| mean ask, medium creditworthiness (n=789, pooled mean) | £7,378.07                              |
| mean ask, high creditworthiness (n=733, pooled mean)   | £5,484.86                              |
| low band amount lent                                   | £375,250.00 [£264,200.00..£443,600.00] |
| low band interest earned                               | £16,238.83 [£11,763.58..£17,833.12]    |
| low band written off                                   | £6,878.58 [£0.00..£17,774.19]          |
| low band recovered                                     | £0.00 [£0.00..£4,873.42]               |
| low band net per £100 lent                             | 2.5 [-0.6..3.7]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.5 [23.0..39.0]                      |
| operating profit/day, days 15-56                       | -£324.24 [-£558.85..-£157.20]          |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.7% [16.0..19.7]                     |

### AFTER, high band capped at £3,000: banded-strict-2t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=551, pooled mean)    | £10,179.67                             |
| mean ask, medium creditworthiness (n=717, pooled mean) | £7,734.59                              |
| mean ask, high creditworthiness (n=753, pooled mean)   | £5,435.59                              |
| low band amount lent                                   | £364,200.00 [£279,100.00..£434,000.00] |
| low band interest earned                               | £14,917.32 [£12,525.58..£18,838.18]    |
| low band written off                                   | £15,299.40 [£4,207.16..£22,572.67]     |
| low band recovered                                     | £1,747.21 [£0.00..£5,936.28]           |
| low band net per £100 lent                             | 0.8 [-1.4..3.2]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.5 [23.0..44.0]                      |
| operating profit/day, days 15-56                       | -£286.69 [-£498.52..-£73.54]           |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.1% [13.1..15.4]                     |

### AFTER, high band capped at £3,000: banded-strict-2t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=586, pooled mean)    | £10,463.99                             |
| mean ask, medium creditworthiness (n=779, pooled mean) | £7,319.77                              |
| mean ask, high creditworthiness (n=701, pooled mean)   | £5,329.24                              |
| low band amount lent                                   | £346,850.00 [£264,500.00..£423,700.00] |
| low band interest earned                               | £14,168.92 [£11,004.54..£17,308.05]    |
| low band written off                                   | £7,462.52 [£0.00..£26,190.62]          |
| low band recovered                                     | £0.00 [£0.00..£3,253.70]               |
| low band net per £100 lent                             | 2.3 [-3.1..4.7]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 30.0 [19.0..37.0]                      |
| operating profit/day, days 15-56                       | -£180.03 [-£625.97..£22.71]            |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.6% [16.8..18.9]                     |

### AFTER, high band capped at £3,000: banded-strict-4t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=528, pooled mean)    | £10,317.05                             |
| mean ask, medium creditworthiness (n=757, pooled mean) | £7,567.77                              |
| mean ask, high creditworthiness (n=739, pooled mean)   | £5,633.29                              |
| low band amount lent                                   | £337,850.00 [£245,700.00..£435,500.00] |
| low band interest earned                               | £12,916.25 [£10,394.44..£18,105.42]    |
| low band written off                                   | £8,726.93 [£0.00..£38,480.48]          |
| low band recovered                                     | £1,045.18 [£0.00..£6,144.23]           |
| low band net per £100 lent                             | 1.3 [-6.3..4.4]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 31.5 [21.0..42.0]                      |
| operating profit/day, days 15-56                       | -£402.56 [-£1,034.94..-£158.84]        |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.3% [13.4..15.8]                     |

### AFTER, high band capped at £3,000: banded-strict-4t on high-street (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=562, pooled mean)    | £10,490.93                             |
| mean ask, medium creditworthiness (n=789, pooled mean) | £7,378.07                              |
| mean ask, high creditworthiness (n=733, pooled mean)   | £5,484.86                              |
| low band amount lent                                   | £375,250.00 [£264,200.00..£443,600.00] |
| low band interest earned                               | £16,238.83 [£11,763.58..£17,833.12]    |
| low band written off                                   | £6,878.58 [£0.00..£17,774.19]          |
| low band recovered                                     | £0.00 [£0.00..£4,873.42]               |
| low band net per £100 lent                             | 2.5 [-0.6..3.7]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.5 [23.0..39.0]                      |
| operating profit/day, days 15-56                       | -£324.24 [-£558.85..-£157.20]          |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 17.7% [16.0..19.7]                     |

### AFTER, low band capped at £3,000 (supplementary): banded-strict-2t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]           |
| ------------------------------------------------------ | ------------------------------------- |
| mean ask, low creditworthiness (n=527, pooled mean)    | £10,219.17                            |
| mean ask, medium creditworthiness (n=766, pooled mean) | £7,380.55                             |
| mean ask, high creditworthiness (n=735, pooled mean)   | £5,305.71                             |
| low band amount lent                                   | £126,800.00 [£90,100.00..£139,400.00] |
| low band interest earned                               | £5,570.05 [£3,985.68..£6,558.15]      |
| low band written off                                   | £3,355.45 [£0.00..£10,968.13]         |
| low band recovered                                     | £651.69 [£0.00..£2,726.71]            |
| low band net per £100 lent                             | 1.9 [-4.4..4.5]                       |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                  |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                  |
| medium band written off                                | £0.00 [£0.00..£0.00]                  |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                  |
| medium band net per £100 lent                          | n/a                                   |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                  |
| high band interest earned                              | £0.00 [£0.00..£0.00]                  |
| high band written off                                  | £0.00 [£0.00..£0.00]                  |
| high band recovered                                    | £0.00 [£0.00..£0.00]                  |
| high band net per £100 lent                            | n/a                                   |
| active loans day 56                                    | 34.0 [24.0..39.0]                     |
| operating profit/day, days 15-56                       | -£191.10 [-£396.64..-£109.71]         |
| cumulative operating profit first positive             | never (12/12)                         |
| customer give-up rate                                  | 14.2% [13.5..16.7]                    |

### AFTER, low band capped at £3,000 (supplementary): banded-strict-2t on high-street (12 seeds)

| metric                                                 | median [range across seeds]           |
| ------------------------------------------------------ | ------------------------------------- |
| mean ask, low creditworthiness (n=582, pooled mean)    | £10,361.86                            |
| mean ask, medium creditworthiness (n=747, pooled mean) | £7,457.83                             |
| mean ask, high creditworthiness (n=691, pooled mean)   | £5,424.75                             |
| low band amount lent                                   | £112,950.00 [£96,900.00..£144,500.00] |
| low band interest earned                               | £4,733.68 [£3,794.63..£5,606.93]      |
| low band written off                                   | £3,560.88 [£0.00..£11,221.62]         |
| low band recovered                                     | £0.00 [£0.00..£2,086.72]              |
| low band net per £100 lent                             | 1.1 [-3.0..4.6]                       |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                  |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                  |
| medium band written off                                | £0.00 [£0.00..£0.00]                  |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                  |
| medium band net per £100 lent                          | n/a                                   |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                  |
| high band interest earned                              | £0.00 [£0.00..£0.00]                  |
| high band written off                                  | £0.00 [£0.00..£0.00]                  |
| high band recovered                                    | £0.00 [£0.00..£0.00]                  |
| high band net per £100 lent                            | n/a                                   |
| active loans day 56                                    | 30.0 [26.0..38.0]                     |
| operating profit/day, days 15-56                       | -£258.78 [-£374.86..-£161.99]         |
| cumulative operating profit first positive             | never (12/12)                         |
| customer give-up rate                                  | 17.7% [16.6..19.2]                    |

### AFTER, low band capped at £3,000 (supplementary): banded-strict-4t on edge-of-town (12 seeds)

| metric                                                 | median [range across seeds]            |
| ------------------------------------------------------ | -------------------------------------- |
| mean ask, low creditworthiness (n=509, pooled mean)    | £10,064.05                             |
| mean ask, medium creditworthiness (n=818, pooled mean) | £7,477.02                              |
| mean ask, high creditworthiness (n=688, pooled mean)   | £5,293.17                              |
| low band amount lent                                   | £125,100.00 [£103,400.00..£155,500.00] |
| low band interest earned                               | £5,624.06 [£4,302.21..£7,086.41]       |
| low band written off                                   | £3,352.04 [£0.00..£9,964.34]           |
| low band recovered                                     | £0.00 [£0.00..£1,688.74]               |
| low band net per £100 lent                             | 2.1 [-3.9..5.0]                        |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                   |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                   |
| medium band written off                                | £0.00 [£0.00..£0.00]                   |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                   |
| medium band net per £100 lent                          | n/a                                    |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                   |
| high band interest earned                              | £0.00 [£0.00..£0.00]                   |
| high band written off                                  | £0.00 [£0.00..£0.00]                   |
| high band recovered                                    | £0.00 [£0.00..£0.00]                   |
| high band net per £100 lent                            | n/a                                    |
| active loans day 56                                    | 34.5 [29.0..43.0]                      |
| operating profit/day, days 15-56                       | -£385.40 [-£488.68..-£305.63]          |
| cumulative operating profit first positive             | never (12/12)                          |
| customer give-up rate                                  | 14.6% [13.7..15.1]                     |

### AFTER, low band capped at £3,000 (supplementary): banded-strict-4t on high-street (12 seeds)

| metric                                                 | median [range across seeds]           |
| ------------------------------------------------------ | ------------------------------------- |
| mean ask, low creditworthiness (n=543, pooled mean)    | £10,262.06                            |
| mean ask, medium creditworthiness (n=793, pooled mean) | £7,698.23                             |
| mean ask, high creditworthiness (n=736, pooled mean)   | £5,325.68                             |
| low band amount lent                                   | £118,300.00 [£97,200.00..£147,700.00] |
| low band interest earned                               | £5,078.70 [£4,049.96..£5,978.30]      |
| low band written off                                   | £4,444.82 [£1,500.04..£11,221.62]     |
| low band recovered                                     | £68.16 [£0.00..£2,431.60]             |
| low band net per £100 lent                             | 1.0 [-4.0..2.9]                       |
| medium band amount lent                                | £0.00 [£0.00..£0.00]                  |
| medium band interest earned                            | £0.00 [£0.00..£0.00]                  |
| medium band written off                                | £0.00 [£0.00..£0.00]                  |
| medium band recovered                                  | £0.00 [£0.00..£0.00]                  |
| medium band net per £100 lent                          | n/a                                   |
| high band amount lent                                  | £0.00 [£0.00..£0.00]                  |
| high band interest earned                              | £0.00 [£0.00..£0.00]                  |
| high band written off                                  | £0.00 [£0.00..£0.00]                  |
| high band recovered                                    | £0.00 [£0.00..£0.00]                  |
| high band net per £100 lent                            | n/a                                   |
| active loans day 56                                    | 34.5 [29.0..42.0]                     |
| operating profit/day, days 15-56                       | -£426.92 [-£555.57..-£312.64]         |
| cumulative operating profit first positive             | never (12/12)                         |
| customer give-up rate                                  | 17.8% [16.0..19.7]                    |

## Cap comparison quick view

| style            | plot         | metric                     | no cap      | high cap £3,000 | low cap £3,000 |
| ---------------- | ------------ | -------------------------- | ----------- | --------------- | -------------- |
| banded-strict-2t | edge-of-town | amount lent, low band      | £364,200.00 | £364,200.00     | £126,800.00    |
| banded-strict-2t | edge-of-town | amount lent, high band     | £0.00       | £0.00           | £0.00          |
| banded-strict-2t | edge-of-town | operating profit/day 15-56 | -£286.69    | -£286.69        | -£191.10       |
| banded-strict-2t | edge-of-town | active loans day 56        | 34          | 34              | 34             |
| banded-strict-2t | high-street  | amount lent, low band      | £346,850.00 | £346,850.00     | £112,950.00    |
| banded-strict-2t | high-street  | amount lent, high band     | £0.00       | £0.00           | £0.00          |
| banded-strict-2t | high-street  | operating profit/day 15-56 | -£180.03    | -£180.03        | -£258.78       |
| banded-strict-2t | high-street  | active loans day 56        | 30          | 30              | 30             |
| banded-strict-4t | edge-of-town | amount lent, low band      | £337,850.00 | £337,850.00     | £125,100.00    |
| banded-strict-4t | edge-of-town | amount lent, high band     | £0.00       | £0.00           | £0.00          |
| banded-strict-4t | edge-of-town | operating profit/day 15-56 | -£402.56    | -£402.56        | -£385.40       |
| banded-strict-4t | edge-of-town | active loans day 56        | 32          | 32              | 34             |
| banded-strict-4t | high-street  | amount lent, low band      | £375,250.00 | £375,250.00     | £118,300.00    |
| banded-strict-4t | high-street  | amount lent, high band     | £0.00       | £0.00           | £0.00          |
| banded-strict-4t | high-street  | operating profit/day 15-56 | -£324.24    | -£324.24        | -£426.92       |
| banded-strict-4t | high-street  | active loans day 56        | 34          | 34              | 34             |
