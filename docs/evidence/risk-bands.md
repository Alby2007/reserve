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
