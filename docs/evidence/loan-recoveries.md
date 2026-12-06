# Loan recoveries and local-economy measurement

Measurement branch: `loan-recoveries`. This is a deliberately reduced smoke measurement, not a replacement for the PR #73 full grid.

## Runs

- `pnpm loanbook --cohort-seeds 1 --seeds 1 --workers 12`: 24 cohort runs (one seed for the full strictness × rate × plot grid), 8 fixed-style 56-day runs and 4 adaptive 112-day runs; 5,071,680 ticks in 224.5 seconds.
- `pnpm economy --seeds 2 --no-sensitivity --workers 8`: 16 base runs, 56 days each; 1,282,560 ticks in 57.8 seconds. The economy report's hard-coded labels still say “30 seeds”; the run metadata line is authoritative for this smoke run.
- Recovery calibration over 50,000 seeded draws per hidden credit band, before economy rounding noise: steady net mean 35.4% low / 32.3% medium / 24.7% high of outstanding at default; slump is exactly half before integer rounding (17.7% / 16.1% / 12.4%). Exact-zero shares are 15.2% for low/medium and 26.4% for high because low means can also truncate to zero.

## Recovery distribution measured in the reduced cohort grid

There were 91 cohort defaults with a posted recovery. Unweighted net recovery fraction: median 0.190, p90 0.445, mean 0.223; weighted by written-off money: 20.6%. Exact zero recovery: 17.6%. Mean delay: 23.9 days (median 20, p90 43).

| bucket            | count | mean net fraction | weighted mean | zero share |
| ----------------- | ----: | ----------------: | ------------: | ---------: |
| low assessment    |    27 |             26.6% |         25.0% |       7.4% |
| medium assessment |    42 |             20.3% |         18.3% |      26.2% |
| high assessment   |    22 |             20.6% |         19.9% |      13.6% |
| strong economy    |    16 |             21.2% |         19.0% |      18.8% |
| steady economy    |    57 |             23.7% |         23.2% |      14.0% |
| soft economy      |    18 |             18.8% |         13.5% |      27.8% |
| slump economy     |     0 |                 — |             — |          — |

The reduced run saw no recovery due during a slump, so the slump comparison is model-level rather than cohort-sample evidence. The small sample also makes the assessment means noisy; the deterministic calibration above is the cleaner check that the low/medium/high ordering exists on average while individual draws overlap.

## Unit economics: gross loss versus net loss after recoveries

Examples from the one-seed reduced cohort run, per £100 lent:

| cell                   | gross loss | recovered | net loss | net before recoveries | net after recoveries |
| ---------------------- | ---------: | --------: | -------: | --------------------: | -------------------: |
| strict 600 Edge        |      £7.89 |     £2.13 |    £5.76 |                -£2.11 |               +£0.02 |
| strict 600 High Street |      £2.22 |     £0.38 |    £1.84 |                +£4.24 |               +£4.62 |
| strict 700 Edge        |      £1.05 |     £0.13 |    £0.92 |                +£4.31 |               +£4.44 |
| strict 700 High Street |     £11.63 |     £3.27 |    £8.36 |                -£5.63 |               -£2.36 |
| normal 700 Edge        |      £5.13 |     £0.59 |    £4.54 |                +£2.30 |               +£2.90 |
| normal 700 High Street |     £10.37 |     £2.80 |    £7.57 |                -£4.11 |               -£1.31 |

PR #73's 20-seed pooled strict positives were thin but broad at 500–700bps: strict 500 +£1.07/+£0.39, strict 600 +£1.53/+£3.99, strict 700 +£1.64/+£3.88 (Edge/High Street). This one-seed run cannot statistically establish migration. Superficially, normal 700 Edge moved from slightly negative in the old pooled evidence to +£2.90 here, while strict 700 High Street moved the other way; both are single-seed outcomes. The safe statement is that recoveries improve every defaulting cell mechanically, but do not remove the large seed/write-off noise.

## Operating profit at day 56

Reduced loanbook style run, one seed per cell:

| style         | Edge of town | High Street |
| ------------- | -----------: | ----------: |
| balanced      |   -£6,008.17 | -£29,514.15 |
| deposit-aware |   -£8,984.14 | -£14,704.11 |

PR #73 30-seed medians were balanced about -£20,378 Edge / -£19,802 High Street and deposit-aware about -£14,100 Edge / -£14,556 High Street. These are not like-for-like distributions (one seed versus 30), but recoveries have not turned either active style profitable.

Economy smoke, two seeds per fixed style: balanced operating profit median -£6,008.17 Edge and -£32,164.43 High Street; no style had positive median operating profit.

## Pace expectation

The pace harness makes no loans. Borrower means use the independent `creditPrng`, the economy cycle uses the independent `localEconomy.prng`, and recovery inputs are drawn only for originated loans predetermined to default. The legacy `prng` draw sequence is therefore untouched, so pace output is identical to main by construction. The new run completed all 20 seed/plot/product combinations; for example savings-only Edge seed 1 remained day 28 savings 207 / day 56 savings 374, with 2,646 arrivals, 2,468 served and 11% teller trip-time. No recovery or lending input can fire in this harness.

`pnpm stress --minutes 1` passed. The wall-clock-limited run completed 2 of 12 seeds before the timeout (178,560 ticks; 118 long-run loans approved, 18 repaid, 12 defaulted) and printed `stress: PASS`; this is a smoke stress pass, not the full ten-minute default sweep.
