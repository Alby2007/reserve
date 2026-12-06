# Risk-based pricing measurement

Branch measurement command: `pnpm loanbook --cohort-seeds 1 --seeds 3 --workers 12`.
This is a reduced grid: one cohort seed per strictness/rate/plot cell and three seeds per style/plot. It is the same reduction as the immediately preceding main baseline, so like-for-like style seeds match. The after run had 24 cohort runs, 28 fixed-style 56-day runs (the extra four are risk-priced) and 14 adaptive 112-day runs, 8,642,880 ticks in 410.4 seconds with 12 workers. Full raw output: `.artifacts/loanbook-risk-after.txt`; baseline: `.artifacts/loanbook-risk-before.log`.

## Chosen constants and visibility effect

- Risk tolerance transform: low +0bps, medium +100bps, high +250bps, clamped to 2,000bps.
- Declined-terms cooling-off: 14 days. I chose a short two-week exclusion because this is not a repayment/default penalty; it only stops immediate daily retries while still making rate cuts visible fairly quickly.
- At seed 5 and a 700bps advertised low rate, the in-market count rises from 158 using the old raw threshold to 231 using the effective threshold. At 550/700/850bps the new counts are 300/231/93.

## Unit economics by assessed band

Cohort runs use flat prices, so each flat rate is also the quoted price for every assessed band in that cell. Selected pooled net results (net = interest - write-offs + recoveries per £100 lent):

| strictness/band | 500bps |  600bps |  700bps |  800bps |
| --------------- | -----: | ------: | ------: | ------: |
| normal low      | -£3.80 |  +£1.00 |  +£1.00 |  -£2.10 |
| normal medium   | +£3.10 |  -£0.30 |  -£2.00 |  -£7.00 |
| loose low       | +£1.00 |  +£3.30 |  +£3.60 | -£25.80 |
| loose medium    | +£2.20 |  -£3.90 |  -£1.20 |  -£2.40 |
| loose high      | -£1.40 | -£12.50 | -£17.00 | -£20.80 |

The loose-high 800bps cell still had 32 pooled loans and £2,305 lent, but lost £20.80 per £100. Medium is marginal around 600bps in normal strictness and positive at 500bps, but those small samples are one seed per cell and should not be read as precise break-even prices.

## Style results, before → after

Three seeds per cell. Values are median HUD money and median operating profit.

| style/plot/day                | before HUD |  after HUD | before operating | after operating |
| ----------------------------- | ---------: | ---------: | ---------------: | --------------: |
| sloppy Edge 56                | £58,069.50 | £58,019.22 |       -£3,630.50 |      -£3,680.78 |
| sloppy High Street 56         | £32,266.30 | £32,028.62 |       -£4,433.70 |      -£4,671.38 |
| balanced Edge 56              | £56,469.07 | £49,575.86 |       -£5,230.93 |     -£14,511.78 |
| balanced High Street 56       |  £7,475.78 | £17,581.70 |      -£29,224.22 |     -£19,118.30 |
| deposit-aware Edge 56         | £45,162.37 | £44,552.47 |      -£16,537.63 |     -£17,147.53 |
| deposit-aware High Street 56  | £21,336.90 | £19,292.67 |      -£13,678.75 |     -£17,407.33 |
| deposit-aware Edge 112        | £39,338.83 | £11,951.45 |      -£22,361.17 |     -£49,748.55 |
| deposit-aware High Street 112 | £20,872.53 | -£6,054.87 |      -£15,827.47 |     -£42,754.87 |
| risk-priced Edge 56           |          — | £43,236.51 |                — |     -£18,463.49 |
| risk-priced High Street 56    |          — | £21,062.00 |                — |     -£15,638.00 |
| risk-priced Edge 112          |          — | £11,957.57 |                — |     -£49,742.43 |
| risk-priced High Street 112   |          — |  £9,642.63 |                — |     -£27,057.37 |

Sloppy remains the best median fixed-style outcome. Balanced is noisy across the two plots, but active lending is still not profitable.

## risk-priced exact rules

The style uses only HUD-visible state. It starts from balanced with 200bps saver, normal strictness, and quoted rates 700/800/1,000bps for low/medium/high. It also uses the existing adaptive-strictness rule. Every 14 days, for each band, it computes cumulative `(interest - written off + recovered) / amount lent` from the visible per-band table. If net is negative the band rate rises 25bps; if net is above £2 per £100 lent and declined-terms applicants exceed repaid plus defaulted loans, it falls 25bps. Bounds are 550–2,000bps, and a move that would violate low ≤ medium ≤ high is skipped. In practice all three seeds changed rates, first around days 15–43, but final advertised low rates were only 700–800bps.

## Answers

1. **Is there a profitable medium/high price?** Medium is only marginal: normal-medium is +£3.10 at 500bps and -£0.30 at 600bps, then worsens. No measured high-band price is profitable; even 800bps loses £20.80 per £100 in loose underwriting. High-band volume does not vanish (32 pooled loans at 800bps), so higher tolerance does create demand, but losses overwhelm the extra interest.
2. **Does risk-priced become profitable where flat pricing was not?** No. It remains deeply negative at days 56 and 112 on both plots. It is not faster either: rate changes begin around day 15 but do not reverse the loss.
3. **Is any setup dominant?** Refusing to lend remains dominant: sloppy has the best HUD-money medians and smallest operating losses. No pricing setup dominates across seeds.
4. **Did higher tolerance make pricing work?** It made high-risk borrowers available at higher quotes, but not profitable. The measured adverse selection/default loss is still too large; pricing alone is not enough within the tested 500–800bps cohort grid.
5. **Surprises:** the largest surprise is how strongly adverse selection shows up even at low quotes: high-band lending at 500bps is already negative. Another surprise is that medium-band unit economics are non-monotonic in the small sample, so I do not claim exact break-even prices.

## Pace and determinism

The pace harness makes no loans. Its complete 20-combination output is byte-for-byte identical to main after stripping shell wrapper lines. Same-seed/same-command determinism and save/load hash round-trips are covered in `tests/riskBasedPricing.test.ts`.
