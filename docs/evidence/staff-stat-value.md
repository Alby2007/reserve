# Staff stat value measurement

Part 1 staff-quality measurement. This is evidence for a later wage-curve decision only; the proportional wage curve in `staffWagePence` remains explicitly provisional and was not retuned. **Part 2 note:** the wage curve moved to a rarity-multiplier curve after this measurement, so this file's gross/net split refers to the old proportional curve only.

## Method

- Harness: `node scripts/staffStats.ts --workers 12` after `pnpm --filter @reserve/sim build`.
- Style: existing `balanced` fixed style, unchanged: flat 700 bps loan pricing, 200 bps saver rate, normal strictness, two tellers and one loan officer.
- Plots: Edge of town and High Street.
- Seeds: 1, 2 and 3, matching the reduced risk-based-pricing evidence grid.
- Horizon: 112 days, reported at days 56 and 112.
- Sweep: homogeneous measurement hires through the optional `staff.hire` profile. One stat is set to 10/30/70/90 while the other three stay at 50; rating 50 is one shared baseline. There are 17 unique rating configurations x 2 plots x 3 seeds = 102 simulation runs, 16,401,600 ticks in total.
- Every table median pools both plots and all three seeds (six runs). Deltas are paired by seed and plot against the all-50 baseline before taking medians; pairing matters because the style remains highly seed-sensitive.
- Money values below are pounds. The harness stores integer pence; presentation is decimal.

## Gross versus net

**Part 2 note:** the provisional wage curve moved to rarity multiplier x stat factor after this measurement; the gross/net split below used the old proportional curve.

Measured operating profit is **net**: better staff are already paying their provisional wage premium, and worse staff are already saving wages. Because the wage curve itself is the thing being evaluated, the paired tables also show **gross-of-provisional-wage** deltas. This adds back the wage premium or subtracts the wage saving implied by the placeholder curve.

For the measured balanced staffing complement, the placeholder curve changes daily payroll by:

| swept stat                             | rating 10 |      30 |  50 |      70 |      90 |
| -------------------------------------- | --------: | ------: | --: | ------: | ------: |
| one officer stat                       |   -£24.00 | -£12.00 |  £0 | +£12.00 | +£24.00 |
| one teller stat, two identical tellers |   -£32.00 | -£16.00 |  £0 | +£16.00 | +£32.00 |

Thus the gross column is the operational value before deciding what quality ought to cost. It is not a claim that wages can actually be removed.

## Baseline identity in the measurement

The shared all-50 baseline exactly reproduced the PR #76 balanced-style medians at day 56 on both plots:

| plot         | PR #76 balanced day-56 operating profit | all-50 staff baseline here |
| ------------ | --------------------------------------: | -------------------------: |
| Edge of town |                             -£14,511.78 |                -£14,511.78 |
| High Street  |                             -£19,118.30 |                -£19,118.30 |

This is independent measurement-harness evidence that rating-50 default hires preserve the main-branch simulation path. The pace harness check is reported separately in the PR.

## Reading the noise

Six paired seed/plot observations are not enough to separate these effects reliably. Several sweep medians are non-monotonic (especially accuracy 70 versus 90), and nearly every value range includes both large positive and large negative outcomes. The correct interpretation is:

- direction and magnitude of direct operational quantities (interviews, customers served, give-ups, default rate) are meaningful when they move consistently;
- profit-per-rating-point medians are hypotheses only where their spread straddles zero;
- no exact break-even wage can be estimated from this sample.

## Measurement tables

`op profit/day` is the median absolute net operating profit per day. `paired net delta/day` and `gross-of-wage delta/day` are medians of paired differences from the all-50 baseline; brackets show the minimum and maximum paired observation. Counts are cumulative through the report day. Fees and loan interest are per day. `defaulted / made by day` is censored incidence: active loans whose eventual outcome is not yet known remain in the denominator, so it is lower than ultimate lifetime default risk. It is still compared like-for-like because every configuration uses the same horizon.

### Day 56

| stat                | rating | op profit/day |            paired net delta/day |       gross-of-wage delta/day | loans approved | loans made | defaulted / made by day | interviews | loan give-ups | customers served | customer give-ups | fees/day | loan interest/day |
| ------------------- | -----: | ------------: | ------------------------------: | ----------------------------: | -------------: | ---------: | ----------------------: | ---------: | ------------: | ---------------: | ----------------: | -------: | ----------------: |
| officer accuracy    |     10 |      £-431.72 |    £-197.35 [£-462.82, £678.08] |  £-221.35 [£-486.82, £654.08] |           76.5 |       76.5 |                    9.6% |      162.5 |             0 |           4220.5 |             853.5 |   £16.76 |           £385.37 |
|                     |     30 |      £-536.22 |    £-238.85 [£-393.46, £249.35] |  £-250.85 [£-405.46, £237.35] |           75.5 |       75.5 |                   10.2% |      163.5 |             0 |           4208.5 |               875 |   £17.20 |           £388.67 |
|                     |     50 |      £-300.27 |                               - |                             - |             78 |         78 |                    7.3% |      164.5 |             0 |           4327.5 |             882.5 |   £17.05 |           £399.86 |
|                     |     70 |      £-610.67 |    £-274.87 [£-488.30, £175.36] |  £-262.87 [£-476.30, £187.36] |           77.5 |       77.5 |                    7.6% |        161 |             0 |           4208.5 |               861 |   £16.39 |           £388.54 |
|                     |     90 |      £-218.84 |      £81.68 [£-163.90, £281.09] |   £105.68 [£-139.90, £305.09] |             73 |         73 |                    5.0% |      162.5 |             0 |           4256.5 |               855 |   £17.04 |           £383.94 |
| officer speed       |     10 |      £-390.82 |     £-37.45 [£-529.38, £370.34] |   £-61.45 [£-553.38, £346.34] |           70.5 |       70.5 |                    8.3% |        148 |             0 |             4232 |               881 |   £16.75 |           £380.47 |
|                     |     30 |      £-428.31 |     £-87.02 [£-887.63, £568.12] |   £-99.02 [£-899.63, £556.12] |             71 |         71 |                    9.5% |        155 |             0 |           4227.5 |             846.5 |   £16.27 |           £371.44 |
|                     |     50 |      £-300.27 |                               - |                             - |             78 |         78 |                    7.3% |      164.5 |             0 |           4327.5 |             882.5 |   £17.05 |           £399.86 |
|                     |     70 |      £-602.05 | £-295.82 [£-1,004.44, £-142.81] | £-283.82 [£-992.44, £-130.81] |           73.5 |       73.5 |                   10.9% |      170.5 |             0 |             4255 |               824 |   £16.48 |           £379.52 |
|                     |     90 |      £-423.65 |    £-124.21 [£-589.81, £224.09] |  £-100.21 [£-565.81, £248.09] |           73.5 |       73.5 |                    5.1% |      171.5 |             0 |           4249.5 |               834 |   £16.84 |           £375.24 |
| teller speed        |     10 |      £-303.64 |      £-54.61 [£-77.85, £210.82] |   £-86.61 [£-109.85, £178.82] |             67 |         67 |                    6.8% |        158 |             0 |             3587 |               902 |   £14.32 |           £329.76 |
|                     |     30 |      £-428.75 |    £-159.38 [£-259.56, £352.72] |  £-175.38 [£-275.56, £336.72] |             69 |         69 |                    9.0% |      167.5 |             0 |           4004.5 |             884.5 |   £16.05 |           £365.78 |
|                     |     50 |      £-300.27 |                               - |                             - |             78 |         78 |                    7.3% |      164.5 |             0 |           4327.5 |             882.5 |   £17.05 |           £399.86 |
|                     |     70 |      £-483.11 |    £-143.09 [£-713.32, £582.82] |  £-127.09 [£-697.32, £598.82] |           85.5 |       85.5 |                    8.5% |      162.5 |             0 |           4967.5 |             793.5 |   £19.83 |           £457.97 |
|                     |     90 |      £-459.37 |    £-117.39 [£-536.24, £132.58] |   £-85.39 [£-504.24, £164.58] |             84 |         84 |                    9.2% |        161 |             0 |           5613.5 |             565.5 |   £21.18 |           £475.69 |
| teller friendliness |     10 |      £-565.54 |    £-157.37 [£-394.42, £220.26] |  £-189.37 [£-426.42, £188.26] |             70 |         70 |                    8.4% |      161.5 |             0 |           4169.5 |               910 |   £16.19 |           £360.49 |
|                     |     30 |      £-274.51 |      £-8.74 [£-134.21, £758.70] |   £-24.74 [£-150.21, £742.70] |           75.5 |       75.5 |                    7.1% |      155.5 |             0 |           4161.5 |               862 |   £16.45 |           £388.61 |
|                     |     50 |      £-300.27 |                               - |                             - |             78 |         78 |                    7.3% |      164.5 |             0 |           4327.5 |             882.5 |   £17.05 |           £399.86 |
|                     |     70 |      £-535.99 |    £-269.24 [£-464.80, £275.39] |  £-253.24 [£-448.80, £291.39] |             78 |         78 |                    8.8% |      161.5 |             0 |           4329.5 |             845.5 |   £16.81 |           £404.15 |
|                     |     90 |      £-533.87 |    £-248.71 [£-283.75, £224.76] |  £-216.71 [£-251.75, £256.76] |             75 |         75 |                    8.9% |        166 |             0 |             4365 |             818.5 |   £17.07 |           £400.28 |

### Day 112

| stat                | rating | op profit/day |         paired net delta/day |      gross-of-wage delta/day | loans approved | loans made | defaulted / made by day | interviews | loan give-ups | customers served | customer give-ups | fees/day | loan interest/day |
| ------------------- | -----: | ------------: | ---------------------------: | ---------------------------: | -------------: | ---------: | ----------------------: | ---------: | ------------: | ---------------: | ----------------: | -------: | ----------------: |
| officer accuracy    |     10 |      £-617.85 | £-232.47 [£-609.22, £554.44] | £-256.47 [£-633.22, £530.44] |            159 |        159 |                   14.5% |        289 |             0 |             9738 |            2721.5 |   £21.01 |           £550.42 |
|                     |     30 |      £-599.91 |  £-86.17 [£-628.50, £546.33] |  £-98.17 [£-640.50, £534.33] |          152.5 |      152.5 |                   15.8% |      288.5 |             0 |             9716 |              2830 |   £21.75 |           £549.62 |
|                     |     50 |      £-371.69 |                            - |                            - |            151 |        151 |                   13.0% |      292.5 |             0 |           9807.5 |            2763.5 |   £21.14 |           £563.28 |
|                     |     70 |      £-459.51 |  £-56.23 [£-401.91, £676.16] |  £-44.23 [£-389.91, £688.16] |          148.5 |      148.5 |                   11.9% |        285 |             0 |             9673 |            2748.5 |   £20.50 |           £545.83 |
|                     |     90 |      £-356.71 |    £22.11 [£-77.50, £776.41] |    £46.11 [£-53.50, £800.41] |            142 |        142 |                   10.4% |        291 |             0 |           9784.5 |            2742.5 |   £21.36 |           £550.74 |
| officer speed       |     10 |      £-483.44 | £-171.48 [£-547.76, £920.92] | £-195.48 [£-571.76, £896.92] |          140.5 |      140.5 |                   14.3% |        265 |             0 |           9733.5 |            2757.5 |   £21.38 |           £543.64 |
|                     |     30 |      £-443.43 |  £-32.45 [£-367.31, £613.80] |  £-44.45 [£-379.31, £601.80] |          147.5 |      147.5 |                   12.8% |        281 |             0 |           9732.5 |            2684.5 |   £20.35 |           £536.26 |
|                     |     50 |      £-371.69 |                            - |                            - |            151 |        151 |                   13.0% |      292.5 |             0 |           9807.5 |            2763.5 |   £21.14 |           £563.28 |
|                     |     70 |      £-535.24 | £-201.52 [£-722.89, £161.90] | £-189.52 [£-710.89, £173.90] |            150 |        150 |                   15.1% |      305.5 |             0 |             9745 |            2664.5 |   £20.62 |           £537.06 |
|                     |     90 |      £-525.22 | £-189.88 [£-451.66, £642.29] | £-165.88 [£-427.66, £666.29] |            153 |        153 |                   12.1% |        312 |             0 |           9712.5 |            2746.5 |   £21.10 |           £545.06 |
| teller speed        |     10 |      £-395.67 |  £-96.15 [£-244.37, £835.32] | £-128.15 [£-276.37, £803.32] |            135 |        135 |                   14.0% |      292.5 |             0 |             8169 |            2774.5 |   £18.22 |           £461.53 |
|                     |     30 |      £-470.89 | £-121.84 [£-279.91, £884.12] | £-137.84 [£-295.91, £868.12] |            140 |        140 |                   14.4% |        295 |             0 |             9182 |            2754.5 |   £19.73 |           £529.58 |
|                     |     50 |      £-371.69 |                            - |                            - |            151 |        151 |                   13.0% |      292.5 |             0 |           9807.5 |            2763.5 |   £21.14 |           £563.28 |
|                     |     70 |      £-666.62 | £-291.48 [£-640.74, £517.13] | £-275.48 [£-624.74, £533.13] |            160 |        160 |                   15.5% |      282.5 |             0 |            11641 |            2637.5 |   £25.27 |           £607.33 |
|                     |     90 |      £-584.49 | £-262.89 [£-297.25, £560.90] | £-230.89 [£-265.25, £592.90] |            163 |        163 |                   13.6% |      284.5 |             0 |          12933.5 |              1487 |   £27.08 |           £624.35 |
| teller friendliness |     10 |      £-392.49 |   £-4.30 [£-369.53, £499.71] |  £-36.30 [£-401.53, £467.71] |            151 |        151 |                   16.0% |      294.5 |             0 |           9543.5 |            2865.5 |   £20.66 |           £529.60 |
|                     |     30 |      £-440.69 | £-147.86 [£-409.85, £848.86] | £-163.86 [£-425.85, £832.86] |            149 |        149 |                   13.7% |      282.5 |             0 |             9629 |              2807 |   £20.85 |           £541.74 |
|                     |     50 |      £-371.69 |                            - |                            - |            151 |        151 |                   13.0% |      292.5 |             0 |           9807.5 |            2763.5 |   £21.14 |           £563.28 |
|                     |     70 |      £-540.63 | £-162.88 [£-224.68, £505.32] | £-146.88 [£-208.68, £521.32] |            153 |        153 |                   14.5% |      286.5 |             0 |           9790.5 |            2668.5 |   £20.66 |           £559.82 |
|                     |     90 |      £-540.01 | £-155.64 [£-678.28, £262.57] | £-123.64 [£-646.28, £294.57] |          153.5 |      153.5 |                   15.1% |        282 |             0 |             9891 |              2615 |   £21.18 |           £550.58 |

## Value per ten rating points

| horizon | stat                | net value per +10, median [min,max] | gross-of-wage value per +10, median [min,max] |
| ------: | ------------------- | ----------------------------------: | --------------------------------------------: |
|      56 | officer accuracy    |          £39.74 [£-244.15, £285.01] |                    £45.74 [£-238.15, £291.01] |
|      56 | officer speed       |          £33.63 [£-502.22, £471.58] |                    £39.63 [£-496.22, £477.58] |
|      56 | teller speed        |         £-18.46 [£-356.66, £291.41] |                   £-10.46 [£-348.66, £299.41] |
|      56 | teller friendliness |           £8.71 [£-379.35, £390.12] |                    £16.71 [£-371.35, £398.12] |
|     112 | officer accuracy    |          £19.14 [£-273.16, £338.08] |                    £25.14 [£-267.16, £344.08] |
|     112 | officer speed       |           £3.16 [£-361.45, £285.33] |                     £9.16 [£-355.45, £291.33] |
|     112 | teller speed        |          £12.33 [£-442.06, £258.57] |                    £20.33 [£-434.06, £266.57] |
|     112 | teller friendliness |         £-22.50 [£-424.43, £252.66] |                   £-14.50 [£-416.43, £260.66] |

## Answers

### 1. What is a rating point of accuracy worth?

The pooled adjacent-step estimate is **+£45.74/day per 10 accuracy points gross** at day 56 (£4.57/day per point) and **+£25.14/day per 10** at day 112 (£2.51/day per point). Net of the provisional payroll cost the corresponding medians are +£39.74 and +£19.14 per 10 points.

These are **not robust measurements**. The day-112 gross range is -£267.16 to +£344.08 per 10 points. Accuracy 90 does behave as designed operationally: median censored defaulted/made incidence falls from 13.0% to 10.4% by day 112, while approvals fall from 151 to 142. But accuracy 70 is often worse than baseline in profit, so the apparently positive value is inside seed noise.

### 2. What is a rating point of officer speed worth?

The pooled gross estimate is **+£39.63/day per 10 points** at day 56 but only **+£9.16/day per 10** at day 112 (£3.96 and £0.92 per point). Both ranges straddle zero widely. Net medians are +£33.63 and +£3.16 per 10.

Speed clearly increases throughput: median interviews rise from 292.5 at rating 50 to 312 at rating 90 by day 112. It does not rescue waiting demand in this configuration — median loan queue give-ups are zero at every rating on both horizons. Since queues are short, speed is mostly spare capacity rather than extra served customers. Worse, extra processed demand does not automatically become profit because flat-700 normal lending is still loss-making.

### 3. What is a rating point of teller speed worth?

The pooled gross estimate is **-£10.46/day per 10 points** at day 56 and **+£20.33/day per 10** at day 112. In other words the sign flips by horizon and the estimate is noise-dominated (day-112 range -£434.06 to +£266.57). Net medians are -£18.46 and +£12.33 per 10.

Operationally teller speed is the strongest stat. At rating 90 by day 56, median customers served rises from 4,327.5 to 5,613.5, customer give-ups fall from 882.5 to 565.5, fees rise from £17.05/day to £21.18/day and loan interest from £399.86/day to £475.69/day. Despite that, median net profit is worse than baseline at both 70 and 90. The extra service capacity increases deposit-taking and lending volume in a regime where incremental lending loses money; the activity measures improve while profit deteriorates.

### 4. What is a rating point of friendliness worth?

The pooled gross estimate is **+£16.71/day per 10 points** at day 56 but **-£14.50/day per 10** at day 112. This is inside noise and should be treated as approximately zero in this configuration. Net medians are +£8.71 and -£22.50 per 10.

The direct effect is real but small: at rating 90 by day 56, median customer give-ups fall from 882.5 to 818.5 while customers served rises only from 4,327.5 to 4,365 and fees move from £17.05/day to £17.07/day. Friendliness prevents some queue abandonment, but it does not create enough additional profitable business to measure a reliable wage premium here.

### 5. Surprises and interactions

1. **Better service can make profit worse.** Teller speed produces the clearest operational improvement and the clearest negative profit surprise. Under the measured flat-700 normal lending style, extra activity means more loss-making lending. Staff quality cannot be valued independently of loan unit economics.
2. **Officer speed has no queue-saving value in this setup.** Loan queue give-ups are zero throughout. Its benefit is throughput only, and throughput is not currently the binding constraint.
3. **Accuracy moves risk quality in the right direction but not monotonically in profit.** Accuracy 90 reduces approvals and censored default incidence at day 112, yet accuracy 70 often has worse profit than baseline. That is a small-sample interaction, not evidence that 70 is worse than 90 by design.
4. **The loose-strictness interaction remains unresolved.** The requested measurement grid fixed normal strictness. Accuracy may be worth more under loose strictness because more high-risk decisions are marginal, but this PR did not measure loose strictness and the data do not support claiming that accuracy only pays off there.
5. **Profit noise dwarfs plausible wages.** A £6-£8/day per-10-points payroll change is small compared with paired profit swings of hundreds of pounds per day. More seeds or a more controlled unit-income harness are needed before adopting a calibrated curve.

## Wage-curve recommendation (not adopted)

Do **not** adopt the provisional linear curve as a balanced game curve yet. If Part 2 needs a starting curve before a larger measurement run, make it much flatter than the placeholder and asymmetric:

- a small positive premium for officer accuracy is the only premium with even a fragile positive profit signal;
- officer speed should have little or no premium while loan queues are short;
- teller speed should not carry the placeholder premium merely because it increases activity, because that activity currently worsens profit through loss-making lending;
- friendliness should have little or no premium until reduced give-ups can be tied to profit;
- low-quality staff should not receive the full symmetric placeholder discount, because cheap slow/unfriendly workers otherwise become an easy payroll optimisation.

I am deliberately not proposing exact final constants. The honest measurement conclusion is that even the sign of most profit effects is uncertain at six seed/plot observations. Any positive premium should be well below the median point estimates above until the interaction with profitable lending is measured.

## Harness caveat

The original sweep artifact stored raw per-run operating metrics; the gross values in this document were recomputed from those raw metrics with the correct sign for the provisional payroll delta. `scripts/staffStats.ts` now computes that field directly. No simulation result was altered.
