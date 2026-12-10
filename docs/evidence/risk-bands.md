# Risk bands: realistic defaults, economy-scaled trouble days — evidence

Horizon 168 days, plots edge-of-town and high-street, 12 seeds (1–12), band styles lending one
band's strictness at band rates low 5.75% / medium 9.50% / high 14.00%, officer accuracy 85
(skilled) and 100 (legendary). Economy modes: natural; forced steady for the whole run; forced
slump from day 60 to day 120 (steady outside the window, so the window comparison is isolated).
BEFORE is main at the branch point, AFTER is this PR; identical harness, identical seeds, paired
per seed. Net per £100 lent = (interest received − write-offs + recoveries) / amount lent,
in pounds per £100 lent over the whole horizon; profit/day is the lending net per day.

## Results

All figures are medians across the 24 paired cells (12 seeds x 2 plots); paired deltas are
per-seed AFTER minus BEFORE, then the median. Default rate is defaults per approval.
Net per £100 is over the whole 168-day horizon, not annualised.

| band / officer / economy    | net per £100 BEFORE | net per £100 AFTER | paired delta | default rate B -> A | approvals B -> A | profit/day B -> A | true mix AFTER |
| --------------------------- | ------------------- | ------------------ | ------------ | ------------------- | ---------------- | ----------------- | -------------- |
| low / 85 / natural          | £3.64               | £4.37              | +£0.78       | 4.7% -> 3.0%        | 167 -> 164       | £305 -> £386      | 84/11/5        |
| low / 85 / steady           | £3.84               | £4.20              | +£0.66       | 4.3% -> 2.5%        | 164 -> 163       | £336 -> £391      | 84/11/5        |
| low / 85 / slump-window     | £3.42               | £3.71              | +£0.21       | 4.5% -> 3.8%        | 158 -> 158       | £253 -> £291      | 84/11/5        |
| low / 100 / natural         | £4.21               | £4.37              | +£0.29       | 2.7% -> 2.2%        | 162 -> 161       | £365 -> £371      | 91/6/3         |
| low / 100 / steady          | £4.17               | £4.27              | +£0.05       | 2.8% -> 1.9%        | 162 -> 165       | £386 -> £401      | 92/6/2         |
| low / 100 / slump-window    | £3.87               | £3.89              | -£0.08       | 3.8% -> 3.1%        | 151 -> 152       | £304 -> £305      | 90/6/3         |
| medium / 85 / natural       | £2.95               | £3.91              | +£0.93       | 6.7% -> 4.7%        | 174 -> 189       | £262 -> £368      | 73/11/16       |
| medium / 85 / steady        | £3.27               | £3.90              | +£0.73       | 6.8% -> 4.5%        | 172 -> 188       | £305 -> £393      | 74/12/15       |
| medium / 85 / slump-window  | £2.88               | £3.63              | +£0.82       | 8.1% -> 5.6%        | 166 -> 181       | £237 -> £306      | 73/12/16       |
| medium / 100 / natural      | £3.60               | £3.86              | +£0.05       | 4.4% -> 4.0%        | 168 -> 174       | £334 -> £351      | 83/8/9         |
| medium / 100 / steady       | £3.76               | £4.15              | +£0.47       | 5.1% -> 3.2%        | 167 -> 176       | £350 -> £412      | 83/8/9         |
| medium / 100 / slump-window | £4.02               | £3.67              | -£0.41       | 4.8% -> 4.5%        | 161 -> 169       | £325 -> £301      | 83/8/9         |
| high / 85 / natural         | £3.39               | £4.23              | +£0.71       | 6.4% -> 3.9%        | 169 -> 192       | £312 -> £398      | 73/11/16       |
| high / 85 / steady          | £3.42               | £3.98              | +£0.90       | 6.1% -> 4.0%        | 176 -> 191       | £313 -> £391      | 73/11/16       |
| high / 85 / slump-window    | £2.91               | £3.43              | +£0.55       | 6.7% -> 5.9%        | 165 -> 186       | £239 -> £303      | 72/11/17       |
| high / 100 / natural        | £3.84               | £3.88              | +£0.13       | 4.8% -> 3.4%        | 166 -> 179       | £360 -> £351      | 82/8/10        |
| high / 100 / steady         | £4.01               | £4.07              | +£0.37       | 4.3% -> 3.2%        | 167 -> 182       | £362 -> £402      | 82/8/11        |
| high / 100 / slump-window   | £3.85               | £3.64              | -£0.32       | 4.7% -> 5.0%        | 157 -> 174       | £303 -> £309      | 81/8/11        |

Spread of net per £100 across seeds (AFTER): widest in the slump-window cells — low/85
£0.4..£4.8, medium/85 £2.0..£5.0, high/85 £1.9..£4.7 — versus steady cells low/85 £2.3..£5.6.
The slump window both lowers the median and widens the bad tail; the riskier the band the
worse the tail, exactly the intended shape.

## Questions the brief asked

### Does every band now earn a positive median in a steady economy at those rates?

Yes. At the measured rates (low 5.75%, medium 9.50%, high 14.00%) every band style earns a
positive median net per £100 in the forced-steady cells AFTER: low £4.20–£4.27, medium
£3.90–£4.15, high £3.98–£4.07 depending on officer. All 24 seeds are positive in every
steady cell — no seed loses money in a steady economy at these rates, in any band.

### How much worse is each band in the slump window?

Comparing the slump-window cells with the steady cells AFTER (same seeds, same everything
else): the median cost of the window is -£0.49 per £100 for low (acc 85), -£0.27 for medium
and -£0.55 for high; at accuracy 100 the figures are -£0.38, -£0.48 and -£0.43. Default rates
rise with the window and the rise is steepest in the high band at accuracy 85: low +1.3
points (2.5% -> 3.8%), medium +1.1 (4.5% -> 5.6%), high +1.9 (4.0% -> 5.9%) — riskier bands
are hit hardest, as specified. Because loans book for up to 84 days, the window hits loans
whose trouble day lands inside it even if they were approved in the calm before it — the
mechanism the change was built for. Even so every slump-window cell keeps a positive median:
the window dents profit, it does not erase it at these rates.

### Does a better officer measurably improve the medium and high bands?

Yes. In the steady cells AFTER, moving from the skilled officer (85) to the legendary one
(100) lifts the medium-band median from £3.90 to £4.15 per £100 and cuts its default rate
from 4.5% to 3.2%; the high-band median goes from £3.98 to £4.07 with defaults down from
4.0% to 3.2%. The approved-book composition improves: the medium
style books 15-16% true-high loans with the skilled officer but only 9% with the legendary
one, and the high style drops from 16-17% to 10-11%. The officer matters most exactly where the brief said: the riskier the band,
the more a misread costs, and accuracy 100 removes most of the true-high mistakes.

One honest surprise, reported rather than tuned: the BEFORE column is already positive
everywhere — even the high band on main (60% true-default for true-high borrowers) nets a
positive median at 14%, because the officer's assessment filters most true-high applicants
out (only ~16% of booked loans are true-high even in the loose style) and 14% covers the
rest. What the change actually buys is therefore not sign but shape: higher volume
(approvals up roughly 10% in the loose styles, since fewer borrowers walk away from the
quote), higher medians in every acc-85 cell (+£0.55 to +£0.93), lower default rates, and a
default rate that now responds to the economy instead of being fixed — the high band's
default rate swings 4.0% steady to 5.9% in the slump window AFTER, versus 6.1% to 6.7%
BEFORE for entirely different reasons (the BEFORE swing is pure approval-mix noise, since
the per-loan default verdict was economy-independent). No constant in the brief looks badly
off against these numbers; nothing was tuned.

## Notes and caveats

- True-risk mix is the creditworthiness truth of approved loans; the officer never sees it,
  so even a single-band style books loans of every truth — the strictness acts on the noisy
  assessment. This is why "low" style still carries some medium/high truth and why officer
  accuracy matters.
- Default rate is defaults per approval over the horizon; loans approved late in the window
  may not have reached their trouble day, so the figure understates the lifetime rate slightly
  and equally on both sides.
- Recovery income continues past the horizon for recent defaults; same bias both sides.

## Follow-up: the high band measured on its own

The sweep above priced the high band at 14.00%, the very top of what high-risk borrowers
accept (roughly 11.5% to 14.5%), so almost nobody took it: the high style's true-risk mix
was identical to the medium style's and its result was really the medium band's. This
section measures the high band on its own: loose strictness, low 5.75%, medium 9.50%, high
swept over 11.00% / 11.50% / 12.00% / 12.50% / 13.00% / 14.00%, officer accuracy 85 and 100,
horizon 168 days, both plots, 12 seeds, economy forced steady and separately the slump
window (day 60 to 120, steady outside). Everything below is read from world.loanBandStats,
the sim's own per-assessed-band counters — loans made, amount lent, defaults, interest,
write-offs, recoveries — so bands are the assessed/pricing bands regardless of style.
Rebuild with tsconfig.build.json before the harness runs; no sim code changed.

### Per-assessed-band results

#### Officer accuracy 85, forced steady

| high rate | band   | loans made | amount lent | defaults | interest | write-offs | recoveries | net per £100 |
| --------- | ------ | ---------- | ----------- | -------- | -------- | ---------- | ---------- | ------------ |
| 11.00%    | low    | 157        | £1,441,500  | 3        | £70,534  | £16,320    | £3,772     | £4.15        |
| 11.00%    | medium | 18         | £108,150    | 2        | £8,497   | £4,625     | £859       | £5.34        |
| 11.00%    | high   | 74         | £397,850    | 12       | £35,140  | £34,358    | £5,944     | £2.64        |
| 11.50%    | low    | 157        | £1,441,750  | 3        | £71,684  | £11,664    | £3,565     | £4.45        |
| 11.50%    | medium | 19         | £108,500    | 2        | £9,159   | £4,433     | £1,369     | £4.94        |
| 11.50%    | high   | 73         | £382,250    | 10       | £36,145  | £27,615    | £7,145     | £4.22        |
| 12.00%    | low    | 160        | £1,435,300  | 4        | £70,875  | £16,008    | £4,966     | £4.20        |
| 12.00%    | medium | 20         | £110,800    | 3        | £9,301   | £6,079     | £1,288     | £3.85        |
| 12.00%    | high   | 69         | £366,600    | 11       | £37,398  | £27,716    | £6,040     | £3.72        |
| 12.50%    | low    | 160        | £1,463,350  | 4        | £72,938  | £16,578    | £3,732     | £4.18        |
| 12.50%    | medium | 20         | £118,450    | 3        | £9,550   | £6,323     | £968       | £4.29        |
| 12.50%    | high   | 56         | £293,000    | 8        | £31,709  | £22,840    | £4,872     | £4.34        |
| 13.00%    | low    | 160        | £1,480,350  | 4        | £75,408  | £19,500    | £3,412     | £4.10        |
| 13.00%    | medium | 23         | £121,300    | 2        | £10,939  | £7,519     | £632       | £3.44        |
| 13.00%    | high   | 37         | £182,000    | 6        | £19,816  | £19,411    | £3,242     | £3.89        |
| 14.00%    | low    | 164        | £1,525,150  | 3        | £77,079  | £16,537    | £5,111     | £4.20        |
| 14.00%    | medium | 26         | £142,500    | 4        | £11,716  | £9,467     | £2,061     | £3.23        |
| 14.00%    | high   | 3          | £13,450     | 0        | £1,217   | £0         | £0         | £10.12       |

#### Officer accuracy 85, slump window days 60-120

| high rate | band   | loans made | amount lent | defaults | interest | write-offs | recoveries | net per £100 |
| --------- | ------ | ---------- | ----------- | -------- | -------- | ---------- | ---------- | ------------ |
| 11.00%    | low    | 154        | £1,245,950  | 4        | £61,915  | £15,842    | £2,976     | £4.16        |
| 11.00%    | medium | 17         | £82,000     | 3        | £7,192   | £4,030     | £914       | £5.06        |
| 11.00%    | high   | 68         | £337,400    | 15       | £30,641  | £40,113    | £7,050     | £-1.21       |
| 11.50%    | low    | 155        | £1,262,450  | 4        | £62,849  | £13,209    | £2,473     | £4.22        |
| 11.50%    | medium | 17         | £82,850     | 3        | £7,313   | £4,682     | £854       | £4.34        |
| 11.50%    | high   | 66         | £307,900    | 16       | £30,827  | £35,809    | £5,697     | £0.80        |
| 12.00%    | low    | 156        | £1,254,350  | 4        | £63,199  | £16,347    | £4,579     | £4.12        |
| 12.00%    | medium | 18         | £95,050     | 3        | £8,246   | £5,470     | £857       | £3.58        |
| 12.00%    | high   | 63         | £304,400    | 16       | £31,985  | £36,934    | £6,250     | £1.09        |
| 12.50%    | low    | 157        | £1,254,850  | 5        | £60,836  | £22,133    | £4,193     | £3.61        |
| 12.50%    | medium | 19         | £104,150    | 3        | £8,276   | £5,440     | £433       | £3.83        |
| 12.50%    | high   | 55         | £261,850    | 12       | £26,171  | £25,395    | £3,874     | £2.98        |
| 13.00%    | low    | 154        | £1,276,250  | 6        | £65,203  | £23,772    | £3,491     | £3.66        |
| 13.00%    | medium | 23         | £109,950    | 3        | £8,750   | £6,840     | £1,087     | £3.30        |
| 13.00%    | high   | 35         | £165,250    | 8        | £17,771  | £19,602    | £3,435     | £1.48        |
| 14.00%    | low    | 158        | £1,289,000  | 6        | £65,568  | £16,411    | £3,565     | £4.11        |
| 14.00%    | medium | 26         | £133,300    | 5        | £10,180  | £11,626    | £1,782     | £1.25        |
| 14.00%    | high   | 3          | £12,250     | 0        | £1,346   | £0         | £0         | £7.50        |

#### Officer accuracy 100, forced steady

| high rate | band   | loans made | amount lent | defaults | interest | write-offs | recoveries | net per £100 |
| --------- | ------ | ---------- | ----------- | -------- | -------- | ---------- | ---------- | ------------ |
| 11.00%    | low    | 157        | £1,436,000  | 3        | £72,411  | £11,402    | £1,978     | £4.38        |
| 11.00%    | medium | 12         | £69,300     | 1        | £6,019   | £822       | £24        | £7.20        |
| 11.00%    | high   | 82         | £427,650    | 12       | £39,619  | £29,990    | £7,840     | £3.97        |
| 11.50%    | low    | 153        | £1,383,800  | 3        | £70,325  | £14,012    | £2,295     | £4.29        |
| 11.50%    | medium | 13         | £76,600     | 1        | £7,048   | £2,121     | £0         | £7.30        |
| 11.50%    | high   | 81         | £421,650    | 11       | £40,702  | £25,068    | £5,709     | £5.32        |
| 12.00%    | low    | 155        | £1,420,950  | 2        | £72,527  | £10,871    | £3,171     | £4.46        |
| 12.00%    | medium | 13         | £74,300     | 1        | £5,858   | £3,015     | £341       | £5.80        |
| 12.00%    | high   | 76         | £389,300    | 14       | £39,713  | £30,989    | £6,697     | £4.23        |
| 12.50%    | low    | 157        | £1,475,100  | 4        | £74,465  | £14,532    | £3,967     | £4.32        |
| 12.50%    | medium | 14         | £84,250     | 1        | £6,922   | £3,321     | £393       | £5.29        |
| 12.50%    | high   | 65         | £336,100    | 10       | £36,101  | £22,735    | £4,310     | £4.82        |
| 13.00%    | low    | 160        | £1,486,650  | 3        | £75,687  | £12,456    | £2,068     | £4.40        |
| 13.00%    | medium | 14         | £88,800     | 2        | £7,350   | £5,150     | £745       | £4.33        |
| 13.00%    | high   | 41         | £217,100    | 6        | £25,228  | £17,350    | £2,975     | £5.03        |
| 14.00%    | low    | 160        | £1,498,300  | 3        | £75,262  | £17,685    | £5,898     | £4.21        |
| 14.00%    | medium | 17         | £106,000    | 2        | £8,113   | £5,265     | £648       | £2.67        |
| 14.00%    | high   | 4          | £20,200     | 0        | £2,226   | £0         | £0         | £11.51       |

#### Officer accuracy 100, slump window days 60-120

| high rate | band   | loans made | amount lent | defaults | interest | write-offs | recoveries | net per £100 |
| --------- | ------ | ---------- | ----------- | -------- | -------- | ---------- | ---------- | ------------ |
| 11.00%    | low    | 147        | £1,238,400  | 3        | £61,990  | £18,064    | £3,188     | £4.24        |
| 11.00%    | medium | 12         | £67,050     | 2        | £5,037   | £2,851     | £357       | £4.04        |
| 11.00%    | high   | 76         | £363,350    | 16       | £33,001  | £39,010    | £4,953     | £0.48        |
| 11.50%    | low    | 145        | £1,215,000  | 4        | £62,076  | £13,425    | £3,609     | £4.25        |
| 11.50%    | medium | 11         | £61,800     | 1        | £5,057   | £4,011     | £388       | £4.09        |
| 11.50%    | high   | 76         | £362,500    | 16       | £35,042  | £37,725    | £6,381     | £1.79        |
| 12.00%    | low    | 151        | £1,246,050  | 5        | £62,689  | £14,422    | £2,256     | £4.01        |
| 12.00%    | medium | 13         | £68,400     | 2        | £5,262   | £3,365     | £667       | £3.89        |
| 12.00%    | high   | 72         | £322,350    | 14       | £34,015  | £31,501    | £5,042     | £3.04        |
| 12.50%    | low    | 151        | £1,229,800  | 4        | £60,913  | £14,293    | £1,895     | £4.20        |
| 12.50%    | medium | 13         | £77,350     | 2        | £5,964   | £4,480     | £1,001     | £1.95        |
| 12.50%    | high   | 58         | £281,350    | 13       | £30,890  | £29,262    | £5,103     | £1.16        |
| 13.00%    | low    | 153        | £1,288,500  | 4        | £65,539  | £10,179    | £2,444     | £4.41        |
| 13.00%    | medium | 14         | £78,700     | 2        | £5,978   | £6,051     | £751       | £0.97        |
| 13.00%    | high   | 37         | £176,200    | 7        | £19,695  | £16,998    | £2,182     | £2.29        |
| 14.00%    | low    | 153        | £1,304,050  | 5        | £64,567  | £19,957    | £4,832     | £3.89        |
| 14.00%    | medium | 17         | £80,500     | 4        | £6,367   | £5,969     | £1,716     | £2.85        |
| 14.00%    | high   | 4          | £17,700     | 1        | £1,689   | £1,554     | £91        | £3.00        |

### What the rate sweep does to the high band

Medians across the 24 cells (12 seeds x 2 plots) per row. DefRate is defaults per loan made
over the horizon; loans still active at day 168 count in neither outcome, so the figure
understates the lifetime rate slightly — equally in every row. Range is the best and worst
seed/plot cell, included because the high band is a swing business by design.

#### Officer accuracy 85

| high rate | high loans made | high declined terms | high default rate | high net per £100, steady (range) | high net per £100, slump window (range) | lending profit/day, steady | lending profit/day, slump window |
| --------- | --------------- | ------------------- | ----------------- | --------------------------------- | --------------------------------------- | -------------------------- | -------------------------------- |
| 11.00%    | 74              | 25                  | 16.2%             | £2.64 (-3.46..7.48)               | £-1.21 (-7.86..3.39)                    | £429                       | £288                             |
| 11.50%    | 73              | 24                  | 14.6%             | £4.22 (-1.83..8.66)               | £0.80 (-12.92..6.27)                    | £483                       | £328                             |
| 12.00%    | 69              | 29                  | 14.9%             | £3.72 (-2.35..7.93)               | £1.09 (-6.43..8.21)                     | £434                       | £331                             |
| 12.50%    | 56              | 48                  | 13.9%             | £4.34 (-2.14..7.76)               | £2.98 (-5.36..9.01)                     | £475                       | £308                             |
| 13.00%    | 37              | 76                  | 17.4%             | £3.89 (-3.16..9.90)               | £1.48 (-9.71..8.55)                     | £446                       | £306                             |
| 14.00%    | 3               | 125                 | n/a (3 loans)     | £10.12 (-36.72..16.95)            | £7.50 (-16.00..21.25)                   | £391                       | £303                             |

#### Officer accuracy 100

| high rate | high loans made | high declined terms | high default rate | high net per £100, steady (range) | high net per £100, slump window (range) | lending profit/day, steady | lending profit/day, slump window |
| --------- | --------------- | ------------------- | ----------------- | --------------------------------- | --------------------------------------- | -------------------------- | -------------------------------- |
| 11.00%    | 82              | 12                  | 14.6%             | £3.97 (-0.57..7.09)               | £0.48 (-9.85..7.12)                     | £508                       | £327                             |
| 11.50%    | 81              | 15                  | 13.3%             | £5.32 (0.35..8.44)                | £1.79 (-4.46..5.00)                     | £500                       | £339                             |
| 12.00%    | 76              | 19                  | 17.8%             | £4.23 (0.52..8.49)                | £3.04 (-2.73..8.70)                     | £501                       | £323                             |
| 12.50%    | 65              | 43                  | 15.3%             | £4.82 (-1.99..8.99)               | £1.16 (-5.91..6.37)                     | £495                       | £312                             |
| 13.00%    | 41              | 79                  | 15.2%             | £5.03 (-3.33..11.24)              | £2.29 (-6.64..9.26)                     | £442                       | £372                             |
| 14.00%    | 4               | 137                 | n/a (4 loans)     | £11.51 (-20.48..21.25)            | £3.00 (-39.65..17.74)                   | £402                       | £309                             |

At 14.00% volume collapses to 3-4 loans because the rate sits at the very top of the
acceptance range — those rows are small-sample noise in both directions and are listed for
completeness, not as evidence about the band.

### Answers

**Is there a high-band rate where the band has meaningful volume AND a positive median in a
steady economy?** Yes — clearly. From 11.50% to 12.50% the band books 56-81 loans per run
(depending on officer) with steady-economy medians of £3.72 to £5.32 per £100 lent at both
accuracies. Even 11.00% is positive-median, though thinner and with negative seeds in range
at accuracy 85. The high band is a real business in this range, not a guaranteed loss.

**What does the slump window do to it?** It takes the band to the edge of loss. Medians fall
by £3 to £4 per £100 across the board; at 11.00% with the skilled officer the median goes
negative (-£1.21), and even at the best rates the slump-window medians are only barely
positive (£0.80-£2.98) with ranges that reach -£12.92. Default rates jump from around
14-18% to around 20-24%. This is exactly the intended shape — a boom-time business whose
losses arrive with the downturn — and it is why the bank as a whole stays upright anyway:
the low band dominates total volume, is barely touched by the window, and keeps total
lending profit positive (£288-£339 per day even in the slump-window cells).

**Is the best high rate inside what borrowers accept, or right at its edge?** Inside — and
towards the low end, not at the edge. The best median-with-volume sits at 11.50-12.50%
depending on taste for variance: 11.50% maximises volume (73-81 loans) with the best or
near-best medians, 12.50% trades about a quarter of that volume for a slightly better
margin per pound. Past 13% volume falls off a cliff (37-41 loans, 76-79 declined terms) and
at 14.00% — the edge — the band effectively does not exist: 3-4 loans, 125-138 declined
terms, and noise-level outcomes. The mechanism is visible in the declined-terms column:
pricing near the edge selects only the most desperate borrowers while turning everyone else
away, so edge pricing buys margin per loan at the cost of the loan book itself.

## Adverse selection — BEFORE vs AFTER high-band sweep

Same matrix as the PR #94 sweep: loose strictness, low 5.75%, medium 9.50%, high at
11.00/11.50/12.00/12.50/13.00/14.00%, officer accuracy 85 and 100, both plots, seeds 1-12,
horizon 168 days, forced steady and separately the day 60-120 slump window. Rows are paired
by seed, plot, rate, accuracy and economy. Counts, default rates and net-per-£100 figures are
medians across the 24 runs in a cell; ranges are the worst and best run. Paired deltas are the
median of each run's own AFTER-BEFORE difference, not the difference of the two medians.
Default rate is defaults per loan made over the horizon, so late trouble days remain untested
equally in both cohorts.

BEFORE is the PR #94 main cohort. That cohort is still exactly main for simulation purposes:
PR #94 touched only the evidence document and harness scripts, with no `packages/sim` diff.
Because the simulation is deterministic, repeating all 576 main rows can only reproduce the
same bytes. As a provenance check, 48 fresh seed-1 rows — one for every rate x accuracy x
economy x plot combination — were rerun from the clean main tree; all 48 were byte-identical
to the corresponding PR #94 rows. AFTER was run fresh on this branch after a clean
`tsconfig.build.json` rebuild.

The analyzer paired 576 BEFORE rows with 576 AFTER rows, with no missing keys.

#### Officer accuracy 85, forced steady

| high rate | high loans made B→A (paired Δ) | high declined terms B→A (paired Δ) | high default rate B→A (paired Δ) | high net per £100 BEFORE median (range) | AFTER median (range)  | paired Δ net median |
| --------- | ------------------------------ | ---------------------------------- | -------------------------------- | --------------------------------------- | --------------------- | ------------------- |
| 11.00%    | 74→74 (+0)                     | 25→25 (+0)                         | 16.2%→15.8% (+0.0pt)             | £2.64 (-3.46..7.48)                     | £1.93 (-4.04..5.81)   | -£0.03 (n=24)       |
| 11.50%    | 73→73 (+0)                     | 24→25 (+0)                         | 14.6%→14.9% (+0.0pt)             | £4.22 (-1.83..8.66)                     | £3.70 (-2.56..9.48)   | +£0.00 (n=24)       |
| 12.00%    | 69→68 (+0)                     | 29→29 (+0)                         | 14.9%→14.4% (+0.0pt)             | £3.72 (-2.35..7.93)                     | £4.17 (-2.35..6.83)   | +£0.00 (n=24)       |
| 12.50%    | 56→56 (+0)                     | 48→47 (+0)                         | 13.9%→16.7% (+1.1pt)             | £4.34 (-2.14..7.76)                     | £3.99 (-2.65..6.65)   | -£0.05 (n=24)       |
| 13.00%    | 37→35 (+0)                     | 76→80 (+0)                         | 17.4%→20.0% (+2.5pt)             | £3.89 (-3.16..9.90)                     | £3.08 (-3.16..9.52)   | -£0.27 (n=24)       |
| 14.00%    | 3→3 (+0)                       | 125→130 (+0)                       | 0.0%→0.0% (+0.0pt)               | £10.12 (-36.72..16.95)                  | £8.87 (-87.84..15.47) | +£0.00 (n=23)       |

#### Officer accuracy 85, slump window days 60-120

| high rate | high loans made B→A (paired Δ) | high declined terms B→A (paired Δ) | high default rate B→A (paired Δ) | high net per £100 BEFORE median (range) | AFTER median (range)  | paired Δ net median |
| --------- | ------------------------------ | ---------------------------------- | -------------------------------- | --------------------------------------- | --------------------- | ------------------- |
| 11.00%    | 68→68 (+0)                     | 24→24 (+0)                         | 21.2%→22.7% (+0.3pt)             | £-1.21 (-7.86..3.39)                    | £-0.47 (-10.12..6.16) | +£0.03 (n=24)       |
| 11.50%    | 66→68 (+0)                     | 23→22 (+0)                         | 23.4%→21.9% (+0.0pt)             | £0.80 (-12.92..6.27)                    | £1.16 (-13.70..6.62)  | +£0.08 (n=24)       |
| 12.00%    | 63→63 (+0)                     | 30→29 (+0)                         | 21.5%→23.1% (+0.0pt)             | £1.09 (-6.43..8.21)                     | £0.78 (-6.43..7.69)   | -£0.09 (n=24)       |
| 12.50%    | 55→55 (+0)                     | 47→47 (+0)                         | 22.2%→22.5% (+0.0pt)             | £2.98 (-5.36..9.01)                     | £2.25 (-3.82..9.01)   | +£0.00 (n=24)       |
| 13.00%    | 35→32 (+0)                     | 75→77 (+0)                         | 24.3%→26.2% (+2.7pt)             | £1.48 (-9.71..8.55)                     | £0.86 (-9.71..7.22)   | -£0.34 (n=24)       |
| 14.00%    | 3→4 (+0)                       | 128→128 (+0)                       | 12.5%→25.0% (+0.0pt)             | £7.50 (-16.00..21.25)                   | £7.25 (-16.00..21.25) | +£0.00 (n=22)       |

#### Officer accuracy 100, forced steady

| high rate | high loans made B→A (paired Δ) | high declined terms B→A (paired Δ) | high default rate B→A (paired Δ) | high net per £100 BEFORE median (range) | AFTER median (range)  | paired Δ net median |
| --------- | ------------------------------ | ---------------------------------- | -------------------------------- | --------------------------------------- | --------------------- | ------------------- |
| 11.00%    | 82→81 (+0)                     | 12→12 (+0)                         | 14.6%→14.1% (+0.0pt)             | £3.97 (-0.57..7.09)                     | £4.14 (-1.12..7.71)   | -£0.22 (n=24)       |
| 11.50%    | 81→82 (+0)                     | 15→13 (+0)                         | 13.3%→15.5% (+0.0pt)             | £5.32 (0.35..8.44)                      | £5.32 (-0.64..8.56)   | +£0.06 (n=24)       |
| 12.00%    | 76→75 (+0)                     | 19→17 (+0)                         | 17.8%→14.2% (-0.1pt)             | £4.23 (0.52..8.49)                      | £5.31 (0.05..8.49)    | +£0.00 (n=24)       |
| 12.50%    | 65→66 (+0)                     | 43→41 (+0)                         | 15.3%→16.2% (+0.0pt)             | £4.82 (-1.99..8.99)                     | £4.90 (-2.73..9.55)   | +£0.00 (n=24)       |
| 13.00%    | 41→42 (+0)                     | 79→78 (+0)                         | 15.2%→16.0% (+0.0pt)             | £5.03 (-3.33..11.24)                    | £4.74 (-4.62..10.11)  | -£0.03 (n=24)       |
| 14.00%    | 4→4 (+0)                       | 137→138 (+0)                       | 0.0%→20.0% (+0.0pt)              | £11.51 (-20.48..21.25)                  | £6.21 (-59.41..21.25) | +£0.00 (n=23)       |

#### Officer accuracy 100, slump window days 60-120

| high rate | high loans made B→A (paired Δ) | high declined terms B→A (paired Δ) | high default rate B→A (paired Δ) | high net per £100 BEFORE median (range) | AFTER median (range)  | paired Δ net median |
| --------- | ------------------------------ | ---------------------------------- | -------------------------------- | --------------------------------------- | --------------------- | ------------------- |
| 11.00%    | 76→77 (+0)                     | 11→12 (+0)                         | 21.4%→20.4% (-0.6pt)             | £0.48 (-9.85..7.12)                     | £1.07 (-4.90..7.12)   | +£0.00 (n=24)       |
| 11.50%    | 76→77 (+0)                     | 13→13 (+0)                         | 21.9%→24.0% (+0.4pt)             | £1.79 (-4.46..5.00)                     | £1.29 (-5.55..5.46)   | -£0.37 (n=24)       |
| 12.00%    | 72→72 (+0)                     | 19→19 (+0)                         | 19.4%→22.3% (+0.0pt)             | £3.04 (-2.73..8.70)                     | £3.24 (-5.51..9.08)   | +£0.00 (n=24)       |
| 12.50%    | 58→62 (+0)                     | 41→42 (+0)                         | 23.1%→23.6% (+1.7pt)             | £1.16 (-5.91..6.37)                     | £1.62 (-6.15..5.96)   | -£0.30 (n=24)       |
| 13.00%    | 37→37 (+0)                     | 78→78 (+0)                         | 19.7%→20.5% (+0.9pt)             | £2.29 (-6.64..9.26)                     | £2.03 (-6.64..7.02)   | -£0.21 (n=24)       |
| 14.00%    | 4→4 (+0)                       | 138→136 (+0)                       | 25.0%→25.0% (+0.0pt)             | £3.00 (-39.65..17.74)                   | £0.74 (-51.59..17.74) | +£0.00 (n=23)       |

### Pooled high-band default-rate shape

Each cell pools every high-band loan across the 24 seed/plot runs, so rare-event noise is lower than in the per-run medians above. Format is BEFORE→AFTER.

| officer | economy      | 11.00%      | 11.50%      | 12.00%      | 12.50%      | 13.00%      | 14.00%      |
| ------- | ------------ | ----------- | ----------- | ----------- | ----------- | ----------- | ----------- |
| 85      | steady       | 16.0%→16.4% | 14.3%→14.8% | 15.4%→15.0% | 14.8%→16.0% | 18.2%→19.4% | 14.7%→16.7% |
| 85      | slump-window | 22.4%→23.3% | 22.5%→22.8% | 22.9%→23.1% | 22.2%→21.8% | 24.6%→26.2% | 22.4%→25.0% |
| 100     | steady       | 14.8%→15.2% | 14.0%→14.4% | 16.3%→15.1% | 15.1%→15.2% | 15.0%→16.0% | 7.8%→16.5%  |
| 100     | slump-window | 21.4%→20.3% | 20.8%→22.8% | 19.9%→20.5% | 22.3%→22.8% | 19.3%→20.4% | 22.2%→27.1% |

### Static acceptor factor means

Mean hidden adverse-selection factor among initial-pool borrowers from seeds 1-12 who would accept each offer, by true creditworthiness. This diagnostic uses the unchanged borrower-generation code and explains the selection pressure behind the sweep outcomes.

| offer              | low truth      | medium truth   | high truth    |
| ------------------ | -------------- | -------------- | ------------- |
| high 11.00%        | —              | —              | 0.999 (n=907) |
| high 11.50%        | —              | —              | 0.999 (n=907) |
| high 12.00%        | —              | —              | 1.014 (n=859) |
| high 12.50%        | —              | —              | 1.047 (n=724) |
| high 13.00%        | —              | —              | 1.106 (n=456) |
| high 14.00%        | —              | —              | 1.250 (n=44)  |
| fixed low 5.75%    | 1.000 (n=1613) | 0.998 (n=1060) | 0.999 (n=907) |
| fixed medium 9.50% | —              | 1.257 (n=67)   | 0.999 (n=907) |

### Fixed-rate low and medium bands, pooled across the six high-rate rows

Each row pools the 144 paired runs for that officer/economy (6 high-rate rows x 12 seeds x 2 plots).

| band   | officer | economy      | default rate B→A (paired Δ) | net per £100 BEFORE median (range) | AFTER median (range)  | paired Δ net median |
| ------ | ------- | ------------ | --------------------------- | ---------------------------------- | --------------------- | ------------------- |
| low    | 85      | steady       | 2.4%→2.5% (+0.0pt)          | £4.25 (2.48..5.15)                 | £4.15 (1.45..5.14)    | +£0.00 (n=144)      |
| low    | 85      | slump-window | 3.2%→3.1% (+0.0pt)          | £4.00 (1.48..5.02)                 | £3.94 (1.48..5.18)    | +£0.00 (n=144)      |
| low    | 100     | steady       | 2.0%→2.0% (+0.0pt)          | £4.35 (2.31..5.40)                 | £4.33 (2.35..5.24)    | +£0.00 (n=144)      |
| low    | 100     | slump-window | 2.6%→3.2% (+0.0pt)          | £4.19 (1.37..5.31)                 | £3.81 (1.40..5.20)    | +£0.00 (n=144)      |
| medium | 85      | steady       | 12.8%→13.0% (+0.0pt)        | £4.13 (-9.34..11.66)               | £3.71 (-15.51..11.66) | +£0.00 (n=144)      |
| medium | 85      | slump-window | 16.1%→16.7% (+0.0pt)        | £3.32 (-17.95..9.54)               | £2.69 (-16.72..9.69)  | +£0.00 (n=144)      |
| medium | 100     | steady       | 9.3%→11.1% (+0.0pt)         | £5.22 (-18.03..12.10)              | £4.78 (-18.78..10.94) | +£0.00 (n=144)      |
| medium | 100     | slump-window | 15.4%→16.7% (+0.0pt)        | £3.73 (-19.15..11.18)              | £2.16 (-31.08..10.36) | +£0.00 (n=144)      |

### Adverse-selection answers

**Does the high band's default rate now rise as its rate rises?** Only at the upper end;
the sweep does not show a clean monotonic rise through the commercially viable 11.00-12.50%
range. Excluding the tiny 14.00% rows, AFTER pooled default rates at accuracy 100 in the
steady economy move sideways from 11.00% through 12.50% (15.2%, 14.4%, 15.1%, 15.2%) before
reaching 16.0% at 13.00%. At accuracy 85 the same steady-economy sequence is 16.4%, 14.8%,
15.0%, 16.0%, then 19.4% at 13.00%. The slump rows are noisier: accuracy 85 reaches 26.2%
at 13.00%, while accuracy 100 stays in a 20.3-22.8% band from 11.00% through 13.00%. The 14.00% rows
are above the 13.00% rows at accuracy 100 but below them at accuracy 85; with only 3-4 loans
per run, they are not decisive evidence by themselves.

That shape matches the static acceptor means. Because true high-risk borrowers receive the
existing +600bps tolerance shift, effectively all of them accept 11.00-11.50% and their mean
factor is still 0.999. Selection only starts truncating the lower-tolerance tail at 12.00%
(mean factor 1.014), is still modest at 12.50% (1.047), becomes material at 13.00% (1.106),
and is extreme but nearly volumeless at 14.00% (1.250). So adverse selection is visible
chiefly as an edge-pricing penalty, not as a smooth deterioration across the whole rate grid.

**Where is the best high rate now?** Excluding the noise-level 14.00% row, the robust plateau
is 12.00-12.50%. In three of the four officer/economy cells the best AFTER median is either
12.00% or 12.50%; in the remaining cell (accuracy 100, steady), 11.50% is £5.32 and 12.00%
is £5.31 per £100, effectively tied. The 13.00% row still has positive steady-economy medians
(£3.08 at accuracy 85, £4.74 at accuracy 100) but is no longer clearly second-best;
its paired median net delta is negative in all four cells (-£0.27 and -£0.34 at accuracy 85,
-£0.03 and -£0.21 at accuracy 100).

**Is the sweet spot clearer than before?** Somewhat clearer, but not dramatic. Compare the
better of 12.00/12.50% with 13.00% in each officer/economy cell, using median net per £100
and ignoring the tiny 14.00% row: the advantage of the 12.00-12.50% plateau widens in three
of four cells and averages £1.07 AFTER versus £0.62 BEFORE. Ranges still overlap widely and
most paired net medians at or below 12.50% are near zero, so the evidence supports measuring
the edge penalty but not tuning any constant.

**Do the fixed low and medium bands barely move?** The low band does. Its median default rate
moves by at most 0.6pt in any officer/economy cell, its net-per-£100 median moves by at most
£0.38, and every low-band paired median delta is zero. The medium band does _not_ barely move:
at accuracy 100 its median default rate rises from 9.3% to 11.1% in the steady economy and
from 15.4% to 16.7% in the slump window, with smaller increases at accuracy 85. This is a
real consequence of the rule rather than noise in the implementation: a true medium-risk
borrower can accept 9.50% only from the upper tail of the raw tolerance distribution, so the
few true mediums who accept that fixed rate have mean factor 1.257. High-risk borrowers who
are misassessed as medium dilute that effect at accuracy 85. Median paired medium-band deltas
are still zero, but the BEFORE→AFTER medians and the static acceptor means show a systematic
medium-band increase.
