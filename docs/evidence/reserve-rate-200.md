# Reserve-rate 2% measurement

Branch: `reserve-rate-200`. The only sim rule change is `RESERVE_ANNUAL_RATE_BPS` 100 → 200. “Before” is `main` immediately before that change, which included PR #74; “after” is this branch.

## Runs

- `pnpm economy --seeds 10 --no-sensitivity --workers 12`: before 80 base runs, 6,412,800 ticks in 313.3s; after the same 80 runs and tick count in 369.5s. The report's legacy labels still say “30 seeds” in places; the run metadata and first-place numerator sums show these are 10-seed runs.
- `pnpm loanbook --cohort-seeds 1 --seeds 3 --workers 12`: reduced cohort grid — one cohort seed over the full strictness × rate × plot grid, plus three seeds per style/plot. Before: 24 cohort runs, 24 fixed-style runs, 12 adaptive runs, 7,640,640 ticks in 338.5s. After: same run counts, 7,611,840 ticks in 451.1s. The tick count differs slightly because cohorts terminate when their recovery bookkeeping is complete, and the changed cash path can alter lending outcomes.
- `pnpm pace`: after output is byte-for-byte identical to the stored main output after stripping shell wrapper lines.

## Day-56 loanbook comparison

All values are medians across the three style seeds. HUD money is the exact HUD “your money” measure at end of day 56. Operating profit is cumulative reserve interest + loan interest + fees + recoveries − saver interest − wages − transit fees − write-offs. Carry is the harness's daily saver-interest-paid minus reserve-interest-earned line, so negative means reserve interest exceeded saver interest. Loan-to-deposit is the median of each run's mean end-of-day ratio over days 1–56.

| Style               | Plot         | HUD money before → after | Operating profit before → after | Carry/day before → after | Loan-to-deposit before → after |
| ------------------- | ------------ | -----------------------: | ------------------------------: | -----------------------: | -----------------------------: |
| cautious            | edge-of-town |  £52,879.67 → £55,145.61 |         -£8,820.33 → -£6,554.39 |        £133.38 → £108.12 |                  47.7% → 47.7% |
| cautious            | high-street  |  £20,686.52 → £23,087.13 |       -£16,013.48 → -£13,612.87 |        £164.69 → £121.82 |                  31.6% → 31.6% |
| balanced            | edge-of-town |  £56,848.79 → £56,469.07 |         -£4,851.21 → -£5,230.93 |         £103.08 → £85.68 |                  61.5% → 67.4% |
| balanced            | high-street  |   £16,386.45 → £7,475.78 |       -£20,313.55 → -£29,224.22 |        £116.24 → £102.17 |                  50.8% → 47.9% |
| aggressive          | edge-of-town |  £44,881.27 → £46,312.14 |       -£16,818.73 → -£15,387.86 |         -£5.99 → -£37.24 |                  22.4% → 22.4% |
| aggressive          | high-street  |  £22,136.17 → £23,518.83 |       -£14,563.83 → -£13,181.17 |          £1.98 → -£22.71 |                  21.2% → 21.2% |
| sloppy              | edge-of-town |  £56,007.83 → £58,069.50 |         -£5,692.17 → -£3,630.50 |          £30.61 → -£5.88 |                    0.0% → 0.0% |
| sloppy              | high-street  |  £30,344.48 → £32,266.30 |         -£6,355.52 → -£4,433.70 |           £42.96 → £8.94 |                    0.0% → 0.0% |
| adaptive-strictness | edge-of-town |  £33,678.22 → £43,091.59 |       -£28,021.78 → -£18,608.41 |          £97.59 → £86.30 |                  62.3% → 63.4% |
| adaptive-strictness | high-street  |    £9,769.24 → £8,468.27 |       -£26,930.76 → -£28,231.73 |        £114.47 → £101.91 |                  45.9% → 45.9% |
| deposit-aware       | edge-of-town |  £43,953.72 → £45,162.37 |       -£17,746.28 → -£16,537.63 |          £4.01 → -£16.59 |                  44.5% → 44.5% |
| deposit-aware       | high-street  |  £20,184.46 → £21,336.90 |       -£14,704.11 → -£13,678.75 |          £11.83 → -£6.88 |                  33.9% → 33.9% |

## Ten-seed economy cross-check for the four fixed styles

| Style      | Plot         | HUD money before → after | Operating profit before → after |
| ---------- | ------------ | -----------------------: | ------------------------------: |
| cautious   | edge-of-town |  £44,016.93 → £45,957.32 |       -£17,683.07 → -£15,742.68 |
| cautious   | high-street  |  £20,686.52 → £23,087.13 |       -£16,013.48 → -£13,612.87 |
| balanced   | edge-of-town |  £41,826.92 → £47,007.37 |       -£19,873.08 → -£14,692.63 |
| balanced   | high-street  |   £15,152.14 → £8,450.76 |       -£21,547.86 → -£28,249.24 |
| aggressive | edge-of-town |  £45,489.64 → £47,386.90 |       -£16,210.36 → -£14,313.10 |
| aggressive | high-street  |  £22,136.17 → £23,518.83 |       -£14,196.14 → -£12,908.28 |
| sloppy     | edge-of-town |  £55,879.44 → £58,099.80 |         -£5,820.56 → -£3,600.20 |
| sloppy     | high-street  |  £30,262.49 → £32,118.72 |         -£6,437.51 → -£4,581.28 |

The three-seed loanbook and ten-seed economy tables agree on direction for most cells, but not all. Balanced is the visible exception: its median improves in the ten-seed economy sample on Edge, while the three-seed loanbook median worsens slightly; on High Street it worsens in both, by much more in the three-seed sample. This is seed/write-off lumpiness plus an emergent cash path, not a sign that reserve interest itself is negative: higher reserve income can change the amount available for cash orders, which changes service, deposits and lending volume, and write-offs are lumpy.

## Carry and break-even at the rival saver rate

Sloppy is the cleanest parking readout because it makes no loans and keeps the default/rival saver rate of 200bps. Its median carry line moves from **£30.61/day to -£5.88/day** on Edge and from **£42.96/day to £8.94/day** on High Street. Against median saver interest of about **£68.66/day Edge** and **£76.79/day High Street**, that is roughly break-even: the remaining absolute gap is under £9/day either way.

This is only approximate. Vault cash still earns nothing (median sloppy vault cash is about £90k), and the harness line includes reserve interest on all reserves, including equity/starting-capital money, rather than allocating reserve interest only to depositor money. Those two effects partly offset. The measurement therefore supports “roughly break-even before wages”, not an exact depositor-money identity.

Styles paying below 200bps can have a negative carry line. For example aggressive at 100bps moves from -£5.99 to -£37.24/day on Edge and from £1.98 to -£22.71/day on High Street; deposit-aware also becomes negative after cutting saver rates. That means the 2% reserve rate is not a profit cap relative to every player-chosen saver rate. The measured sloppy comparison still uses the intended competitive 200bps case.

## Does parking become dominant?

Sloppy was already dominant before this change. In the ten-seed economy same-seed comparison, first-place finishes were:

| Plot         | Sloppy before | Sloppy after | Other winners before | Other winners after |
| ------------ | ------------: | -----------: | -------------------- | ------------------- |
| Edge of town |          8/10 |         9/10 | balanced 2/10        | balanced 1/10       |
| High Street  |         10/10 |         9/10 | none                 | cautious 1/10       |

Measured as sloppy's median HUD-money lead over the best active fixed style, the lead widened modestly:

- Edge: aggressive is best active in both runs; lead **£10,389.80 → £10,712.90**, widening by **£323.10**.
- High Street: aggressive is best active in both runs; lead **£8,126.32 → £8,599.89**, widening by **£473.57**.

So parking does not newly become dominant — it already was — but its median lead over the best active fixed style does widen by roughly £0.3k–£0.5k over 56 days. The three-seed loanbook table is more volatile: sloppy's Edge median moves from £841 behind balanced to £1,600 ahead of it, while its High Street lead over the best active style widens by £539. Treat the ten-seed fixed-style comparison as the stronger evidence for the four fixed styles.

## Verdict

At the rival/default saver rate, idle reserves now roughly break even before wages, while vault cash still earns nothing. The change improves most median operating-profit cells, but it does not make active lending profitable: every measured day-56 median operating profit remains negative. Parking was already the median-best fixed script and remains so; its lead over the best active fixed style widened slightly. No other constant was changed.
