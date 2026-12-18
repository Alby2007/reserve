# Lean-bank survival findings

This was a measurement-only study. It does not change any balance number, rule, default, UI text, or interface.

## Method

`scripts/leanBank.ts` builds the standard High Street bank used by the pacing measurements: one teller counter and a completed loan desk. It then enables the standing cash rule with a £3,000-£6,000 vault band and rehires a missing teller or loan officer at the next morning. Unless a row says otherwise, it uses Normal strictness, a £10,000 minimum reserve, default loan rates and caps, a 2% savings rate, and baseline Common 50/50 staff.

The measurements were run from `9bf7265`, immediately after PR #104. At that version the standard build, including the High Street plot, reduces Your money by £113,300. The harness calculates this cost rather than typing it in, sets `startingCash` to the requested target plus the measured cost, and verifies that Your money immediately after building is exactly the target. Seeds 1-50 were used for every measured row, so rows are paired by seed. Runs stop at closure or after 120 elapsed days. Because non-current rows are calibrated after construction, a later build-price change does not alter their starting condition; the cost of the optional current-account build is version-sensitive.

Current accounts need another £20,150 of building. Because the target is calibrated after the standard build, the current-account rows effectively start that build with the target and have £20,150 less after it: £16,550 at the nominal £36,700 level and £46,550 at £66,700. The £6,350 and £15,000 current-account rows cannot afford the build and are explicitly skipped.

Day labels are elapsed 1,440-tick simulation days from the day-1 08:00 start. A run closed at midnight keeps its closing-day snapshot for every later day median. Thus day-60 and day-120 money medians include closed banks at their frozen closing figures, rather than dropping them or treating them as zero. The median closing day is calculated only across runs that closed; a dash means no run closed.

The per-day ledger figures are means of per-seed totals divided by that seed's elapsed days. They therefore weight seeds equally even when closure truncates a run. Write-offs and recoveries are shown gross; recoveries can lag the related write-off.

## Required measurement matrix

| Start   |           Strategy |             Closed by day 60 | Closed by day 120 | Median closing day* | Your money d14 |     d35 |     d60 |    d120 | Loans d60 | Deposits d60 |
| ------- | -----------------: | ---------------------------: | ----------------: | ------------------: | -------------: | ------: | ------: | ------: | --------: | -----------: |
| £6,350  |           baseline |                        50/50 |             50/50 |                  29 |         £3,592 |  £2,365 |  £2,365 |  £2,365 |  £162,545 |     £208,799 |
| £6,350  |         no lending |                         0/50 |             50/50 |                  68 |         £4,621 |  £2,060 |   -£916 | -£1,739 |        £0 |     £324,807 |
| £6,350  |    delayed officer |                        50/50 |             50/50 |                  31 |         £4,170 |  £1,850 |  £1,850 |  £1,850 |  £171,086 |     £216,623 |
| £6,350  | loose / £0 reserve |                        50/50 |             50/50 |                  28 |         £3,833 |    £607 |    £607 |    £607 |  £171,406 |     £201,723 |
| £6,350  |   careful 10% stop |                        50/50 |             50/50 |                  41 |         £3,641 |   -£784 | -£1,902 | -£1,902 |   £18,628 |     £260,966 |
| £6,350  |       loan rate 8% |                        50/50 |             50/50 |                30.5 |         £3,584 |    £853 |    £853 |    £853 |  £146,444 |     £215,171 |
| £6,350  |       loan rate 9% |                        50/50 |             50/50 |                33.5 |         £3,402 |   -£994 |   -£994 |   -£994 |   £86,317 |     £226,338 |
| £6,350  |       savings 1.5% |                        50/50 |             50/50 |                  31 |         £3,576 |  £1,283 |  £1,283 |  £1,283 |  £141,292 |     £182,385 |
| £6,350  |   current accounts | skipped — build unaffordable |                   |                     |                |         |         |         |           |              |
| £15,000 |           baseline |                        34/50 |             45/50 |                  47 |        £12,504 | £10,324 |  £9,530 |  £8,681 |  £247,232 |     £295,265 |
| £15,000 |         no lending |                         0/50 |              0/50 |                   — |        £13,352 | £10,923 |  £8,107 |  £1,344 |        £0 |     £324,807 |
| £15,000 |    delayed officer |                        29/50 |             43/50 |                  46 |        £13,022 |  £9,611 |  £8,632 |  £7,203 |  £239,483 |     £300,077 |
| £15,000 | loose / £0 reserve |                        43/50 |             50/50 |                44.5 |        £12,808 |  £7,375 |  £4,775 |  £4,775 |  £249,234 |     £277,092 |
| £15,000 |   careful 10% stop |                        18/50 |             43/50 |                  64 |        £12,808 |  £7,363 |  £3,071 |     £55 |   £60,683 |     £311,116 |
| £15,000 |       loan rate 8% |                        29/50 |             47/50 |                  51 |        £12,463 |  £9,575 |  £4,256 |  £2,434 |  £186,092 |     £308,432 |
| £15,000 |       loan rate 9% |                        22/50 |             46/50 |                  62 |        £12,274 |  £8,233 |  £1,591 | -£1,815 |   £97,523 |     £314,692 |
| £15,000 |       savings 1.5% |                        30/50 |             43/50 |                  48 |        £12,463 |  £8,857 |  £5,459 |  £3,580 |  £200,441 |     £240,517 |
| £15,000 |   current accounts | skipped — build unaffordable |                   |                     |                |         |         |         |           |              |
| £36,700 |           baseline |                         0/50 |              8/50 |                  85 |        £34,927 | £32,826 | £33,809 | £38,426 |  £299,017 |     £331,277 |
| £36,700 |         no lending |                         0/50 |              0/50 |                   — |        £35,270 | £33,172 | £30,757 | £24,986 |        £0 |     £324,807 |
| £36,700 |    delayed officer |                         1/50 |              8/50 |                80.5 |        £35,231 | £32,121 | £32,130 | £36,014 |  £298,188 |     £330,244 |
| £36,700 | loose / £0 reserve |                         4/50 |             18/50 |                  80 |        £35,215 | £30,735 | £28,811 | £27,120 |  £314,463 |     £327,675 |
| £36,700 |   careful 10% stop |                         2/50 |              4/50 |                72.5 |        £35,215 | £30,735 | £29,413 | £28,663 |  £285,920 |     £333,388 |
| £36,700 |       loan rate 8% |                         1/50 |              8/50 |                90.5 |        £34,848 | £30,701 | £27,139 | £21,678 |  £187,249 |     £325,772 |
| £36,700 |       loan rate 9% |                         2/50 |              8/50 |                98.5 |        £34,485 | £28,762 | £23,388 | £12,702 |   £99,023 |     £327,306 |
| £36,700 |       savings 1.5% |                         0/50 |              2/50 |                  97 |        £34,841 | £33,365 | £34,188 | £33,653 |  £237,458 |     £252,986 |
| £36,700 |   current accounts |                        19/50 |             37/50 |                  60 |        £15,697 | £12,421 | £10,004 |  £6,578 |  £202,578 |     £228,732 |
| £66,700 |           baseline |                         0/50 |              0/50 |                   — |        £65,862 | £63,057 | £63,153 | £66,320 |  £312,915 |     £321,984 |
| £66,700 |         no lending |                         0/50 |              0/50 |                   — |        £65,572 | £63,931 | £62,070 | £57,669 |        £0 |     £324,807 |
| £66,700 |    delayed officer |                         0/50 |              0/50 |                   — |        £65,733 | £60,881 | £62,650 | £63,642 |  £315,544 |     £327,744 |
| £66,700 | loose / £0 reserve |                         0/50 |              0/50 |                   — |        £66,152 | £62,952 | £61,645 | £63,579 |  £346,294 |     £332,930 |
| £66,700 |   careful 10% stop |                         0/50 |              0/50 |                   — |        £66,152 | £62,952 | £61,645 | £63,579 |  £343,451 |     £332,930 |
| £66,700 |       loan rate 8% |                         0/50 |              0/50 |                   — |        £65,677 | £63,311 | £61,874 | £58,617 |  £193,286 |     £329,360 |
| £66,700 |       loan rate 9% |                         0/50 |              0/50 |                   — |        £64,961 | £58,651 | £54,039 | £43,375 |   £94,313 |     £327,242 |
| £66,700 |       savings 1.5% |                         0/50 |              0/50 |                   — |        £65,848 | £63,551 | £63,245 | £71,580 |  £272,092 |     £258,565 |
| £66,700 |   current accounts |                         0/50 |              0/50 |                   — |        £46,706 | £44,836 | £47,026 | £50,123 |  £241,832 |     £238,070 |

\* Median closing day among the runs that closed. Closed banks remain in later money medians at their closing figures.

## Where the money goes

| Start   |           Strategy | Loan interest | Reserve interest | Current fees | Savings interest |  Wages | Delivery fees | Write-offs | Recoveries |
| ------- | -----------------: | ------------: | ---------------: | -----------: | ---------------: | -----: | ------------: | ---------: | ---------: |
| £6,350  |           baseline |        £196.3 |            £11.1 |         £0.0 |            £82.3 | £202.4 |         £28.8 |     £105.1 |       £1.1 |
| £6,350  |         no lending |          £0.0 |           £141.2 |         £0.0 |           £154.3 |  £80.4 |         £27.6 |       £0.0 |       £0.0 |
| £6,350  |    delayed officer |        £206.5 |            £11.7 |         £0.0 |            £85.5 | £182.8 |         £28.6 |     £143.6 |       £6.6 |
| £6,350  | loose / £0 reserve |        £214.2 |             £2.9 |         £0.0 |            £79.5 | £202.4 |         £28.4 |     £194.5 |       £7.4 |
| £6,350  |   careful 10% stop |         £73.7 |            £65.1 |         £0.0 |           £101.5 | £201.9 |         £28.1 |      £82.2 |       £8.8 |
| £6,350  |       loan rate 8% |        £200.5 |            £20.3 |         £0.0 |            £85.5 | £202.3 |         £28.6 |     £124.3 |       £1.6 |
| £6,350  |       loan rate 9% |        £146.8 |            £43.7 |         £0.0 |            £91.7 | £202.1 |         £28.7 |     £145.9 |       £5.8 |
| £6,350  |       savings 1.5% |        £165.9 |            £10.5 |         £0.0 |            £53.6 | £202.3 |         £28.3 |     £151.2 |       £5.0 |
| £15,000 |           baseline |        £393.8 |            £17.3 |         £0.0 |           £137.3 | £201.3 |         £27.6 |     £223.3 |      £17.0 |
| £15,000 |         no lending |          £0.0 |           £197.5 |         £0.0 |           £205.0 |  £80.0 |         £26.4 |       £0.0 |       £0.0 |
| £15,000 |    delayed officer |        £399.9 |            £17.8 |         £0.0 |           £139.1 | £190.1 |         £27.7 |     £255.4 |      £18.8 |
| £15,000 | loose / £0 reserve |        £372.7 |             £3.8 |         £0.0 |           £118.9 | £201.6 |         £28.1 |     £312.5 |      £10.9 |
| £15,000 |   careful 10% stop |        £200.0 |            £89.3 |         £0.0 |           £155.5 | £201.0 |         £27.4 |     £164.2 |      £13.3 |
| £15,000 |       loan rate 8% |        £365.0 |            £41.3 |         £0.0 |           £141.0 | £201.2 |         £27.8 |     £301.2 |      £19.4 |
| £15,000 |       loan rate 9% |        £240.9 |            £86.4 |         £0.0 |           £149.5 | £201.1 |         £27.6 |     £273.6 |      £20.2 |
| £15,000 |       savings 1.5% |        £321.9 |            £12.4 |         £0.0 |            £83.5 | £201.2 |         £27.3 |     £283.4 |      £19.1 |
| £36,700 |           baseline |        £621.1 |            £33.8 |         £0.0 |           £200.7 | £200.1 |         £26.3 |     £317.1 |      £51.4 |
| £36,700 |         no lending |          £0.0 |           £213.7 |         £0.0 |           £205.0 |  £80.0 |         £26.4 |       £0.0 |       £0.0 |
| £36,700 |    delayed officer |        £611.9 |            £33.8 |         £0.0 |           £199.3 | £195.0 |         £26.4 |     £342.4 |      £64.7 |
| £36,700 | loose / £0 reserve |        £650.1 |            £12.9 |         £0.0 |           £191.3 | £200.3 |         £26.7 |     £477.9 |      £81.9 |
| £36,700 |   careful 10% stop |        £570.1 |            £45.7 |         £0.0 |           £201.6 | £200.1 |         £26.4 |     £379.2 |      £79.0 |
| £36,700 |       loan rate 8% |        £448.2 |            £93.9 |         £0.0 |           £199.6 | £200.1 |         £26.3 |     £335.7 |      £61.8 |
| £36,700 |       loan rate 9% |        £262.4 |           £143.7 |         £0.0 |           £198.9 | £200.1 |         £26.3 |     £264.6 |      £49.3 |
| £36,700 |       savings 1.5% |        £520.9 |            £17.6 |         £0.0 |           £116.4 | £200.0 |         £26.6 |     £276.3 |      £57.7 |
| £36,700 |   current accounts |        £377.0 |            £10.6 |        £11.3 |            £88.6 | £200.9 |         £25.7 |     £285.9 |      £21.4 |
| £66,700 |           baseline |        £668.9 |            £44.3 |         £0.0 |           £203.7 | £200.0 |         £26.4 |     £371.0 |      £78.2 |
| £66,700 |         no lending |          £0.0 |           £236.1 |         £0.0 |           £205.0 |  £80.0 |         £26.4 |       £0.0 |       £0.0 |
| £66,700 |    delayed officer |        £656.5 |            £47.8 |         £0.0 |           £204.8 | £195.3 |         £26.1 |     £385.2 |      £79.6 |
| £66,700 | loose / £0 reserve |        £747.8 |            £22.8 |         £0.0 |           £205.5 | £200.0 |         £26.1 |     £430.9 |      £91.9 |
| £66,700 |   careful 10% stop |        £742.6 |            £24.0 |         £0.0 |           £205.4 | £200.0 |         £26.1 |     £437.8 |      £94.5 |
| £66,700 |       loan rate 8% |        £465.2 |           £119.1 |         £0.0 |           £205.7 | £200.0 |         £26.2 |     £294.2 |      £66.2 |
| £66,700 |       loan rate 9% |        £270.9 |           £168.7 |         £0.0 |           £204.0 | £200.0 |         £26.1 |     £260.6 |      £53.7 |
| £66,700 |       savings 1.5% |        £590.8 |            £21.2 |         £0.0 |           £117.4 | £200.0 |         £26.3 |     £304.7 |      £67.3 |
| £66,700 |   current accounts |        £543.8 |            £13.1 |        £13.7 |           £108.2 | £200.0 |         £25.9 |     £296.3 |      £61.5 |

Two anchor rows make the margins easier to read:

- £15,000, no lending: £197.5/day of reserve interest against £205.0/day of savings interest, £80.0/day of wages and £26.4/day of delivery fees — about **-£113.9/day** before anything else.
- £66,700, baseline: £668.9/day loan interest, £44.3 reserve interest and £78.2 recoveries against £203.7 savings interest, £200.0 wages, £26.4 delivery and £371.0 write-offs — about **-£9.7/day** averaged over the whole run. The run-rate improves later as the loan book reaches scale: median money falls from day 14 to 35, then rises from £63,057 at day 35 to £66,320 at day 120.

## What the required rows show

- **£6,350:** every playable strategy closed in every seed by day 120. Even the no-lending row, which had no loan losses, closed at a median day of 68 because deposit spread did not cover the teller, cash handling and negative-money clock. The careful row only delayed the median closure to day 41.
- **£15,000:** baseline was not mostly viable: 45/50 closed by day 120 and only 5/50 survived. No lending stayed open, but median money fell almost linearly from £15,000 to £1,344, so this was capital consumption rather than a viable bank.
- **£36,700:** baseline mostly survived (42/50 open at day 120) and its median money rose to £38,426. Loose lending was worse (18/50 closed). Savings at 1.5% had only 2/50 closures but a lower day-120 median, £33,653.
- **£66,700:** no required lending row closed. This isolates profitability from closure effects. Baseline median money was nearly flat (£66,320), loose and delayed-officer rows declined, raising the loan rate was worse, and savings at 1.5% was the strongest required row with a day-120 median of £71,580.
- **Current accounts:** default fees were only £11.3-£13.7/day in the measured rows, far too small to repay the extra £20,150 build within 120 days. Their rows are also not directly comparable because the effective post-build capital is much lower.

## Supplementary player probes

Strict lending was not one of the required rows, but it is the obvious missing strictness point. It reduces closures, especially at £36,700, by shrinking the loan book; it also gives up too much interest to rise reliably:

| Start   | Strategy    | Closed d60 | Closed d120 | Median close | Money d14 |     d35 |     d60 |    d120 | Loans d60 | Deposits d60 | Write-offs/day |
| ------- | ----------- | ---------: | ----------: | -----------: | --------: | ------: | ------: | ------: | --------: | -----------: | -------------: |
| £6,350  | strict only |      50/50 |       50/50 |           31 |    £3,403 |  £2,239 |  £2,239 |  £2,239 |  £127,610 |     £223,161 |          £26.9 |
| £15,000 | strict only |      16/50 |       33/50 |           61 |   £12,213 | £10,622 |  £9,961 |  £6,507 |  £173,224 |     £317,791 |         £161.0 |
| £36,700 | strict only |       0/50 |        2/50 |           91 |   £34,469 | £33,583 | £31,373 | £29,228 |  £171,802 |     £323,642 |         £149.2 |
| £66,700 | strict only |       0/50 |        0/50 |            — |   £65,049 | £64,477 | £64,202 | £62,635 |  £172,089 |     £327,596 |         £135.4 |

A 6% loan-rate probe was also run because the required matrix only raised the rate. It did not help: with otherwise baseline settings, median day-120 money was £28,612 at £36,700 and £62,017 at £66,700, versus £38,426 and £66,320 for the 7% baseline. Lowering the rate attracted more lending but not enough to offset the lost margin; raising it shrank the book even more. Of the tested rates, the default 7% remained the best.

## Sensible player

The measured sensible player is a leverage-conscious version of the baseline, not a different formula for every starting level. Exactly:

- keep Normal strictness, the 7% default loan rate, default caps and the £10,000 minimum reserve;
- every morning, switch personal loans off while Your money is below 15% of outstanding loans, or is zero or negative, and switch them back on when it is not;
- keep the savings rate at 2% while gathering deposits, then cut it to 1.5% once customer deposits reach £250,000;
- keep one teller and one loan officer hired, replacing either the next morning if they leave;
- leave current accounts off.

This combines the things that helped without adopting the things that did not. Loose lending increased write-offs; Strict reduced losses but shrank the book too much; delaying the officer saved only a few pounds a day; raising the loan rate reduced the book; lowering it to 6% did not pay in aggregate; current-account fees did not repay their build cost. The 15% leverage rule is a measured harness policy, not a game constant. At £36,700 it lets the book reach roughly the low-£200,000s — the scale at which lending starts paying — while preventing the book from leveraging the last of the bank's capital.

A simpler, otherwise identical variant with savings at 1.5% from day one was also measured. It was stronger at £66,700 (median £71,580, 34/50 ending above start) but weaker at the £36,700 boundary (2/50 closed, median £34,414, surviving median £35,421). The deposit-triggered version below is the better survival/profit compromise: at £36,700, 49/50 survive and the surviving median rises slightly to £36,931. At £15,000 it delays closure but still does not create a viable bank: only 14/50 survive and their median day-120 money is just £239.

| Start   | Closed d60 | Closed d120 | Median close | Money d14 |     d35 |     d60 |    d120 | Loans d60 | Deposits d60 | Loan int./day | Reserve int./day | Current fees/day | Savings int./day | Wages/day | Delivery/day | Write-offs/day | Recoveries/day |
| ------- | ---------: | ----------: | -----------: | --------: | ------: | ------: | ------: | --------: | -----------: | ------------: | ---------------: | ---------------: | ---------------: | --------: | -----------: | -------------: | -------------: |
| £6,350  |      50/50 |       50/50 |           41 |    £3,368 |   -£916 | -£1,920 | -£1,920 |   £12,617 |     £255,723 |         £50.7 |            £78.4 |             £0.0 |           £103.8 |    £201.7 |        £28.1 |          £19.6 |           £3.8 |
| £15,000 |       8/50 |       36/50 |         87.5 |   £12,496 |  £9,388 |  £4,513 | -£1,010 |   £44,825 |     £269,384 |        £128.1 |           £110.1 |             £0.0 |           £127.5 |    £200.7 |        £26.6 |          £86.3 |          £11.7 |
| £36,700 |       0/50 |        1/50 |          118 |   £34,927 | £32,788 | £33,144 | £36,332 |  £218,249 |     £272,714 |        £476.5 |            £42.6 |             £0.0 |           £133.7 |    £200.0 |        £26.4 |         £232.4 |          £48.2 |
| £66,700 |       0/50 |        0/50 |            — |   £65,862 | £63,057 | £62,930 | £66,372 |  £277,239 |     £271,546 |        £613.0 |            £24.9 |             £0.0 |           £134.0 |    £200.0 |        £26.5 |         £361.4 |          £78.6 |

The important limitation is visible in the table. At £15,000 the leverage rule caps the loan book near £45,000 once losses start, which is far below the scale needed to pay fixed costs. It delays failure but cannot create a profitable bank. At £36,700 the same rule caps the book near a level that can cover overhead, so it works much better.

## Temporary number-change trials

These were short measurement trials only. The constants were restored afterwards and are not in this branch. Each trial used the otherwise unchanged £15,000 baseline, seeds 1-50.

| £15,000 baseline trial             | Closed d60 | Closed d120 | Median close | Money d14 |     d35 |     d60 |    d120 | Ended above £15,000 |
| ---------------------------------- | ---------: | ----------: | -----------: | --------: | ------: | ------: | ------: | ------------------: |
| unchanged baseline                 |      34/50 |       45/50 |           47 |   £12,504 | £10,324 |  £9,530 |  £8,681 |                5/50 |
| medium-risk default chance 6% → 3% |      26/50 |       39/50 |           47 |   £12,510 | £10,565 | £11,207 | £10,055 |               12/50 |
| reserve rate 2% → 3%               |      30/50 |       42/50 |           47 |   £12,578 | £10,660 |  £8,984 |  £8,147 |                7/50 |
| teller/officer wages halved        |      23/50 |       33/50 |           53 |   £13,913 | £12,632 | £13,005 | £11,109 |               18/50 |

None of these single-number changes makes the £15,000 baseline mostly survive. Halving wages is the strongest of the three, but still leaves 33/50 closed by day 120 and only 18/50 above the starting money at the end. Halving only the medium-risk default chance has a smaller effect than expected because high-risk borrowers can still be assessed as medium and accepted under Normal. Raising reserve interest to 3% is weak because most deposits are lent rather than sitting in reserves.

## Answers

1. **At £6,350, can any way of playing stay open to day 120 with Your money still rising?**

   **No.** Every playable measured row closed 50/50 by day 120, including the careful and strict rows. The leverage arithmetic explains why this is structural rather than merely bad play. At the regulator's 5% floor, £6,350 supports at most £127,000 of loans. At 7% that book earns at most about £317/day gross. Funding that amount at the 2% savings rate costs about £91/day, while one teller plus one loan officer cost £200/day and measured delivery fees are about £28/day. Even before a single loan loss, the theoretical maximum is roughly break-even to negative; the real bank also needs idle cash and cannot operate exactly at the regulatory floor. With no lending, the deposit spread is zero and the much smaller wage bill still exceeds the return on the bank's own reserves.

2. **At what starting level does the baseline mostly survive?**

   **£36,700 is the first measured level where it mostly survives.** At £36,700, 42/50 baseline runs remain open at day 120 and the median rises from £36,700 to £38,426. At £66,700 all 50 remain open, though the median is essentially flat at £66,320. At £15,000, 45/50 close.

   The scale of the loan market matters here. In baseline runs the loan book plateaus around £280,000-£315,000, not at the regulatory maximum available to a £66,700 bank. A £300,000 book requires £15,000 of Your money merely to sit exactly on the 5% minimum, and £24,000 for the 8% healthy cushion. Thus £15,000 starts with no loss-absorbing buffer at normal scale, while £36,700 starts with some buffer and £66,700 with much more.

3. **Does a loan officer ever pay for themselves, and how much lending does it take?**

   **Yes, but only once the book is large; the simple wage break-even is not enough after credit losses.** The rough arithmetic is correct before losses: at 7% over a 28-day year, £48,000 of loans produces about £120/day and £80,000 produces about £200/day. In practice, bad loans, savings interest and delivery fees consume most of that margin. Baseline banks still lose money early, but once the median book is in the low-to-mid £200,000s they turn the corner: at £36,700 the median book is £222,785 on day 35 and median money then rises by about £66/day from day 35 to day 120. Over the same day-35-to-120 interval the no-lending median falls by about £96/day, so the swing in favour of lending is about £162/day — more than the officer's £120/day wage. Below that scale, the officer often does not pay for themselves.

4. **Is the money lost mainly to wages, to bad loans, or something else?**

   **All three matter, but in different roles.** Wages are the fixed floor: £200/day with lending and £80/day without. They explain why very small banks cannot simply wait. Deposit interest is not profit by itself: unlent deposits roughly cancel at 2% savings versus 2% reserves, while vault/drawer cash earns nothing and delivery fees add about £26-£29/day. Once lending reaches scale, write-offs are the largest variable loss and the main difference between good and bad seeds. In the £66,700 baseline, gross write-offs average £371/day versus £200/day wages; recoveries claw back only £78/day inside the measurement window. So small banks are killed by the combination of fixed costs and leverage, while larger lending banks are mainly endangered by bad loans.

5. **Do the numbers need to change?**

   **Not merely to make the default-sized bank viable: the £36,700 baseline already mostly survives and has a rising median.** I would not ship any of the three temporary options from this evidence. If the design goal is that a £15,000 post-build bank should usually recover, then the measurements say there is no small single-number fix: even halving both wages leaves most baseline runs closed. The problem is the interaction of fixed overhead, a roughly £300,000 demand/underwriting ceiling, credit losses, and regulatory leverage. Changing that would be a design decision larger than this measurement brief.

## What the rough arithmetic got right or wrong

- **Right:** the wage figures and interest arithmetic. £48,000 of 7% loans really is about £120/day, and £80,000 really is about £200/day before losses. Savings at 2% and reserves at 2% really do cancel when the deposit money is actually in the reserve account.
- **Too generous to deposits:** deposits are not even a neutral carry once teller wages, delivery fees, drawer/vault idle cash and withdrawals are included. Cash outside reserves earns nothing.
- **Missing:** credit losses and the shape of loan demand. At 8% and 9% the bank does not simply earn more; fewer borrowers accept and the book shrinks sharply. At 6%, volume rises but not enough to offset the lost margin in these measurements.
- **Missing:** the leverage buffer. A £15,000 bank can mathematically support a normal-scale book only by sitting near the 5% regulatory floor, so one ordinary run of bad loans closes it. That is the main reason the £6,350/£15,000 results differ so sharply from £36,700/£66,700.

## Rerunning

The harness is committed at `scripts/leanBank.ts` and money arguments are in pence. Examples:

```sh
# One baseline row, seeds 1-50
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --label baseline --json

# No lending / no loan officer
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --lending off --officer never --label no-lending --json

# Loose strictness with no minimum reserve
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --strictness loose --minimum-reserve-pence 0 --label loose --json

# Careful row from the brief: loose, zero minimum reserve, 10% stop rule
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --strictness loose --minimum-reserve-pence 0 --careful on --label careful --json

# Rate rows
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --loan-rate-bps 800 --label rate8 --json
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --loan-rate-bps 900 --label rate9 --json

# Savings and current-account rows
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --savings-rate-bps 150 --label savings15 --json
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --current on --label current --json
```

The sensible-player row can be rerun as:

```sh
node scripts/leanBank.ts --target-pence 3670000 --seeds 1-50 --careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000 --label sensible --json
```

The temporary number-change trials are intentionally not encoded as harness settings because they edit simulation constants rather than player-accessible settings. They were run by temporarily changing one constant at a time, rebuilding `@reserve/sim`, running the same baseline command, and then restoring the file.

## Insolvency and administration: the effect on baseline play

Method: `scripts/leanBank.ts`, extended to record insolvency warnings, the administration day and
staff quits. Baseline settings, seeds 1-50, day 120, at £15,000 and £36,700, each with the regulator
on and with it off. Nothing was tuned; this measures what the new endings do to play as it is.

| Start   | Regulator | Closed by regulator | Median closing day\* | Insolvency warnings | Administrations | Runs with staff quits | Median money day 120 |
| ------- | --------- | ------------------: | -------------------: | ------------------: | --------------: | --------------------: | -------------------: |
| £15,000 | on        |               45/50 |                   47 |                0/50 |            0/50 |                  0/50 |               £8,681 |
| £15,000 | off       |                   — |                    — |                0/50 |            0/50 |                  0/50 |              £13,602 |
| £36,700 | on        |                8/50 |                   85 |                0/50 |            0/50 |                  0/50 |              £38,426 |
| £36,700 | off       |                   — |                    — |                0/50 |            0/50 |                  0/50 |              £38,426 |

\* Median closing day among the runs the regulator closed.

What this shows:

- **Insolvency never even warns in baseline play.** In all 200 runs no bank was warned, none went
  into administration and no member of staff quit. The triggers rarely occur in ordinary play: net
  worth includes the building, land and equipment, so it stays positive long after cash is tight;
  a missed payment needs cash at exactly zero, which baseline banks do not reach within 120 days;
  and a withdrawal refused only because the drawer is empty — while the vault or reserves hold the
  money — is a logistics failure that correctly does not count. Administration is a backstop for
  banks run into the ground, not a constraint on a reasonably-run one.
- **The regulator is still what ends weak banks.** With it on, the closure counts and median closing
  days reproduce the pre-insolvency measurements exactly (45/50 at median day 47 for £15,000; 8/50
  at median day 85 for £36,700), confirming the insolvency pass changes nothing when a bank never
  becomes insolvent.
- **Free run is gentler, as designed.** Without the regulator the £15,000 median bank survives to
  day 120 with £13,602 rather than being closed around day 47 — it can learn and build at its own
  pace, and nothing artificial ends it.

## Bad-loan retuning study

This follow-up asked whether the cost of bad loans could be retuned — using only loan default chances and, if needed, loan-recovery constants — so that a well-run £36,700 bank would normally grow to about £60,000 by day 120 while reckless lending could still close the bank. The measured answer was **no tested setting met all the targets**. Consequently no default or recovery constant is changed in this branch.

These measurements were run from `7ab2e62`, the requested post-PR-#106 baseline. Later mainline insolvency/administration work is not part of the measurement baseline. "Closed" in this section therefore means regulator closure in that baseline. Seeds 1-50 were the search set; seeds 51-100 were reserved for confirmation. Small directional screens used seeds 1-10 and are labelled as such. Closed banks remain in later money medians at their frozen closing figures, as in the first study. Every constants or staff-mechanics patch described below was temporary: the tree was rebuilt for the measurement and then restored.

The fixed players were exactly:

- **Well-run:** `--careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000`
- **Hands-off:** no extra options
- **Reckless:** `--strictness loose --minimum-reserve-pence 0`
- **No lending:** `--lending off --officer never`
- **Strict:** `--strictness strict`

### Current-constant reference

At the current 2%/6%/18% class chances, the fixed target rows on seeds 1-50 were:

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700   |  50 |       0/50 |        1/50 |   £32,788 |   £33,144 |    £36,332 |           £232 |            £48 |
| Hands-off, £36,700  |  50 |       0/50 |        8/50 |   £32,826 |   £33,809 |    £38,426 |           £317 |            £51 |
| Reckless, £36,700   |  50 |       4/50 |       18/50 |   £30,735 |   £28,811 |    £27,120 |           £478 |            £82 |
| No lending, £36,700 |  50 |       0/50 |        0/50 |   £33,172 |   £30,757 |    £24,986 |             £0 |             £0 |
| Well-run, £66,700   |  50 |       0/50 |        0/50 |   £63,057 |   £62,930 |    £66,372 |           £361 |            £79 |

The supplementary current-constant rows were:

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Strict, £36,700     |  50 |       0/50 |        2/50 |   £33,583 |   £31,373 |    £29,228 |           £149 |            £31 |
| Well-run, £15,000   |  50 |       8/50 |       36/50 |    £9,388 |    £4,513 |    -£1,010 |            £86 |            £12 |
| Hands-off, £15,000  |  50 |      34/50 |       45/50 |   £10,324 |    £9,530 |     £8,681 |           £223 |            £17 |
| Reckless, £15,000   |  50 |      43/50 |       50/50 |    £7,375 |    £4,775 |     £4,775 |           £312 |            £11 |
| No lending, £15,000 |  50 |       0/50 |        0/50 |   £10,923 |    £8,107 |     £1,344 |             £0 |             £0 |
| Well-run, £6,350    |  50 |      50/50 |       50/50 |     -£916 |   -£1,920 |    -£1,920 |            £20 |             £4 |
| Hands-off, £6,350   |  50 |      50/50 |       50/50 |    £2,365 |    £2,365 |     £2,365 |           £105 |             £1 |
| Reckless, £6,350    |  50 |      50/50 |       50/50 |      £607 |      £607 |       £607 |           £195 |             £7 |
| No lending, £6,350  |  50 |       0/50 |       50/50 |    £2,060 |     -£916 |    -£1,739 |             £0 |             £0 |

### Directional search

The first screen used seeds 1-10. At that scale the reckless target corresponds to at least 2/10 closed. This table keeps only representative points from the wider screen; "money" is the day-120 median.

| Low/medium/high chance | Recovery experiment         | Well-run money | Hands-off money | Reckless money | Reckless closed |
| ---------------------- | --------------------------- | -------------: | --------------: | -------------: | --------------: |
| 0.5% / 1.5% / 12%      | stock recovery              |        £56,290 |         £53,253 |        £48,119 |            0/10 |
| 0.3% / 1% / 14%        | stock recovery              |        £55,698 |         £47,729 |        £47,881 |            0/10 |
| 0.3% / 1% / 15%        | stock recovery              |        £55,698 |         £47,563 |        £47,452 |            0/10 |
| 0.3% / 1% / 14%        | stock recovery, 15-30 delay |        £56,493 |         £48,106 |        £49,633 |            0/10 |
| 0.3% / 1% / 15%        | stock recovery, 15-30 delay |        £55,813 |         £47,533 |        £48,942 |            0/10 |
| 0.3% / 1% / 16%        | stock recovery              |        £52,264 |         £45,137 |        £50,038 |            1/10 |
| 0.5% / 1.5% / 18%      | stock recovery              |        £49,553 |         £44,115 |        £37,876 |            2/10 |
| 0.2% / 0.8% / 18%      | stock recovery              |        £51,835 |         £46,871 |        £47,605 |            1/10 |
| 0.2% / 0.8% / 24%      | stock recovery              |        £43,292 |         £40,459 |        £32,958 |            3/10 |
| 0.5% / 1.5% / 9%       | selective 1, stock delay    |        £56,516 |         £53,116 |        £49,441 |            0/10 |
| 0.5% / 1.5% / 14%      | selective 1.5, delayed      |        £55,342 |         £45,939 |        £42,054 |            0/10 |
| 2% / 6% / 14%          | selective 1.5, delayed      |        £37,307 |         £33,416 |        £23,077 |            4/10 |
| 0.2% / 0.8% / 18%      | selective 1, delayed        |        £50,420 |         £45,223 |        £42,944 |            2/10 |
| 0.2% / 0.8% / 16%      | generous, delayed           |        £51,689 |         £51,040 |        £48,328 |            0/10 |

Here "delayed" means a 15-30 day recovery delay rather than 7-42 days. "Selective 1" and "selective 1.5" used means exponents 1 and 1.5 with maximum gross share 1, zero-noise threshold 0.05, noise exponent 0.25 and collection cost 0.05. "Generous" kept the stock means exponent 0.2, with maximum gross share 1, zero-noise threshold 0.05, noise exponent 0.25 and collection cost 0.10. Other uniform-recovery and stronger-recovery variants at high chances from 18% to 28% were also measured; they either removed reckless closures, put hands-off above well-run, or pushed the well-run median further down.

The screen exposes the conflict directly. Settings around 14% high-risk default reach the well-run profit band but produce no reckless closures. Isolating recovery timing makes the same point: with otherwise stock recovery, the 15-30 day delay rows keep the well-run median in band but produce no reckless closures in the screen, and the reckless median rises above hands-off — evidence that cheap credit benefits the larger reckless book at least as much as the careful one. Settings around 18% begin to close reckless banks but leave the well-run median near £50,000. Recovery percentage cannot remove the initial write-off shock: the loan is written off in full first and recovered only later. Making recovery faster or more generous rescues the reckless bank as well as the careful one. Making recovery weaker generally increases failures but also lowers the well-run median; merely withholding recovery until after the first notice window is not enough to create the required failures. Raising low/medium default frequency creates liquidity failures — the 2%/6%/14% row closed 4/10 reckless banks — but the write-off cost and the resulting interruption to lending are far too large for the well-run bank.

### Growth-side frontier: 0.3% / 1% / 14%, stock recovery

The best measured growth-side default-only point was extended to all fifty search seeds. It uses the current recovery constants unchanged. The no-lending row is invariant under loan tuning because lending is disabled before any loan is made; it remains the £24,986 day-120 median shown in the current-constant reference.

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700   |  50 |       0/50 |        0/50 |   £36,045 |   £39,582 |    £55,351 |           £116 |            £23 |
| Hands-off, £36,700  |  50 |       0/50 |        0/50 |   £36,093 |   £40,280 |    £53,176 |           £135 |            £26 |
| Reckless, £36,700   |  50 |       0/50 |        2/50 |   £33,524 |   £34,848 |    £47,637 |           £269 |            £53 |
| No lending, £36,700 |  50 |       0/50 |        0/50 |   £33,172 |   £30,757 |    £24,986 |             £0 |             £0 |
| Well-run, £66,700   |  50 |       0/50 |        0/50 |   £68,825 |   £73,140 |    £90,249 |           £144 |            £32 |

This is tantalizingly close on growth and ordering: the £36,700 well-run median is inside the target band, hands-off is positive but lower, the £66,700 row is below the cap, and reckless is below hands-off. The decisive miss is that only **2/50** reckless banks close, versus at least 10/50. Cheap bad loans have become safe enough that even Loose/zero-reserve lending usually survives. Raising the high-risk chance toward 16-18% restores some failures, but the directional table shows the well-run median falling out of band before the reckless closure rate becomes convincing.

### Closest balanced allowed-lever result

Because the targets pull in opposite directions, there is no single geometrically closest point. The 0.3%/1%/14% row above is closest on growth and target count but misses the central reckless-failure requirement badly. The full-measured candidate below is the closest **balanced** result: it preserves the required ordering and comes reasonably close on both the well-run growth target and the reckless-closure target. Neither candidate is shipped.

| Constant                              | Current | Balanced trial |
| ------------------------------------- | ------: | -------------: |
| `LOAN_DEFAULT_CHANCE_LOW`             |    0.02 |          0.002 |
| `LOAN_DEFAULT_CHANCE_MEDIUM`          |    0.06 |          0.008 |
| `LOAN_DEFAULT_CHANCE_HIGH`            |    0.18 |           0.18 |
| `LOAN_RECOVERY_DELAY_MIN_DAYS`        |       7 |             15 |
| `LOAN_RECOVERY_DELAY_SPAN_DAYS`       |      36 |             16 |
| `LOAN_RECOVERY_MAX_GROSS_SHARE`       |    0.85 |              1 |
| `LOAN_RECOVERY_ZERO_NOISE_THRESHOLD`  |    0.15 |           0.05 |
| `LOAN_RECOVERY_MEANS_EXPONENT`        |     0.2 |              1 |
| `LOAN_RECOVERY_NOISE_EXPONENT`        |     0.5 |           0.25 |
| `LOAN_RECOVERY_COLLECTION_COST_SHARE` |     0.2 |           0.05 |

Seeds 1-50, the search set:

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700   |  50 |       0/50 |        0/50 |   £35,281 |   £37,929 |    £47,662 |           £143 |            £21 |
| Hands-off, £36,700  |  50 |       0/50 |        0/50 |   £35,281 |   £38,842 |    £46,788 |           £186 |            £30 |
| Reckless, £36,700   |  50 |       0/50 |        7/50 |   £33,322 |   £33,906 |    £45,445 |           £284 |            £42 |
| No lending, £36,700 |  50 |       0/50 |        0/50 |   £33,172 |   £30,757 |    £24,986 |             £0 |             £0 |
| Well-run, £66,700   |  50 |       0/50 |        0/50 |   £67,284 |   £72,197 |    £88,229 |           £171 |            £27 |

Seeds 51-100, reserved until after the candidate had been selected:

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700   |  50 |       0/50 |        0/50 |   £35,857 |   £37,694 |    £48,005 |           £151 |            £24 |
| Hands-off, £36,700  |  50 |       0/50 |        1/50 |   £35,857 |   £37,389 |    £47,644 |           £199 |            £31 |
| Reckless, £36,700   |  50 |       0/50 |        7/50 |   £33,483 |   £35,731 |    £43,663 |           £282 |            £40 |
| No lending, £36,700 |  50 |       0/50 |        0/50 |   £33,174 |   £30,759 |    £25,035 |             £0 |             £0 |
| Well-run, £66,700   |  50 |       0/50 |        0/50 |   £66,536 |   £69,720 |    £84,025 |           £195 |            £34 |

The same two targets miss in both seed sets:

- **Well-run £36,700 median:** £47,662 on seeds 1-50 and £48,005 on seeds 51-100, versus the £55,000 lower bound.
- **Reckless closures:** 7/50 in both seed sets, versus at least 10/50.

The other target rows pass in both sets, although the hands-off/well-run ordering is narrow: hands-off is below well-run by only £874 on seeds 1-50 and £361 on seeds 51-100. The well-run £66,700 medians, £88,229 and £84,025, remain below the £100,000 cap.

Supplementary rows for the balanced candidate on seeds 1-50:

| Player / start      |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------- | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Strict, £36,700     |  50 |       0/50 |        1/50 |   £34,310 |   £36,053 |    £37,720 |            £64 |            £11 |
| Well-run, £15,000   |  50 |       4/50 |       26/50 |   £10,810 |    £6,909 |      -£261 |            £55 |             £5 |
| Hands-off, £15,000  |  50 |      20/50 |       29/50 |   £11,672 |   £12,764 |    £12,250 |           £167 |             £8 |
| Reckless, £15,000   |  50 |      38/50 |       43/50 |   £10,555 |    £8,993 |     £8,733 |           £221 |             £7 |
| No lending, £15,000 |  50 |       0/50 |        0/50 |   £10,923 |    £8,107 |     £1,344 |             £0 |             £0 |
| Well-run, £6,350    |  50 |      50/50 |       50/50 |     -£908 |   -£1,878 |    -£1,878 |            £12 |             £0 |
| Hands-off, £6,350   |  50 |      50/50 |       50/50 |    £3,227 |    £3,227 |     £3,227 |            £69 |             £0 |
| Reckless, £6,350    |  50 |      50/50 |       50/50 |    £1,698 |    £1,698 |     £1,698 |           £144 |             £0 |
| No lending, £6,350  |  50 |       0/50 |       50/50 |    £2,060 |     -£916 |    -£1,739 |             £0 |             £0 |

### Why the allowed levers conflict

The central problem is not simply the mean cost of a default. It is the combination of underwriting noise, leverage and timing:

1. **Normal strictness still admits true high-risk borrowers.** A rating-50 officer assesses correctly only 60% of the time, so true high-risk borrowers are often assessed medium or low and accepted by the well-run and hands-off players. For this attribution the measurement harness temporarily tagged each write-off with the borrower's hidden true creditworthiness; that diagnostic instrumentation is not committed. In the balanced candidate, mean total write-offs over the run by true creditworthiness were approximately:
   - well-run: £15,204 high-risk out of £17,204 total;
   - hands-off: £18,426 high-risk out of £22,314 total;
   - reckless: £28,707 high-risk out of £31,486 total.

   Thus the high-risk default chance is not selective medicine for reckless play. It is also the dominant loss term in a careful Normal bank.

2. **Closure is driven by the gross write-off shock before recovery.** A default first removes the full outstanding balance from Your money. Recovery arrives weeks later and is partial. Reducing the high-risk chance enough to make the well-run bank profitable also removes many of the shocks that close reckless banks. Keeping the shock frequency high enough for reckless failure keeps too much shock in the well-run bank.

3. **Recovery generosity is not one-way.** More generous or faster recovery raises the well-run median, but it also rescues reckless banks and raises their surviving median. More selective recovery punishes high-risk borrowing, but because even the well-run bank's losses are mostly true-high leakage, it punishes the well-run bank too.

4. **Low/medium frequency is expensive even when recoverable.** Restoring low/medium default chances did create reckless liquidity failures, but the gross write-offs and the careful player's lending stops reduced interest so much that the well-run row collapsed. The 2%/6%/14% screen is the extreme example: 4/10 reckless closures, but a £37,307 well-run median and one well-run closure in only ten seeds.

### Two second-lever trials, measured but not shipped

The brief asked for up to two measurements using a second lever if the allowed constants were insufficient. Both were temporary patches layered on the balanced candidate, measured on seeds 1-50, and then reverted. Neither is proposed for shipment.

**Option A — much more accurate loan officers.** The assessment curve was shifted so a rating-50 officer assesses 80% of applicants correctly instead of 60% (and a rating-100 officer reaches 100% instead of 90%). This directly attacks the high-risk leakage identified above.

| Player / start     |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------ | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700  |  50 |       0/50 |        0/50 |   £35,796 |   £39,490 |    £54,556 |            £95 |            £15 |
| Hands-off, £36,700 |  50 |       0/50 |        0/50 |   £35,796 |   £38,196 |    £53,103 |           £127 |            £20 |
| Reckless, £36,700  |  50 |       0/50 |        7/50 |   £33,322 |   £33,906 |    £45,445 |           £284 |            £42 |
| Well-run, £66,700  |  50 |       0/50 |        0/50 |   £68,889 |   £74,935 |    £91,037 |           £116 |            £20 |

The no-lending row is unchanged because no loan officer is hired. This is very close on growth: the well-run £36,700 median is £54,556, only £444 below the target band, and the £66,700 row remains under the cap at £91,037. However reckless results are exactly unchanged — £45,445 and 7/50 closed — because Loose strictness accepts the applicants regardless of assessment. So even this large accuracy change does not by itself create the required reckless failure rate.

The true-risk attribution shows why it helps normal play: mean high-truth write-offs fall from £15,204 to £8,767 for the well-run player and from £18,426 to £11,953 for hands-off, while the reckless row remains £28,707.

**Option B — halve the loan-officer wage.** The officer wage was temporarily reduced from £120/day to £60/day.

| Player / start     |   n | Closed d60 | Closed d120 | Money d35 | Money d60 | Money d120 | Write-offs/day | Recoveries/day |
| ------------------ | --: | ---------: | ----------: | --------: | --------: | ---------: | -------------: | -------------: |
| Well-run, £36,700  |  50 |       0/50 |        0/50 |   £38,115 |   £40,001 |    £53,507 |           £181 |            £26 |
| Hands-off, £36,700 |  50 |       0/50 |        0/50 |   £38,115 |   £40,588 |    £57,237 |           £171 |            £26 |
| Reckless, £36,700  |  50 |       1/50 |        2/50 |   £35,593 |   £37,585 |    £51,703 |           £279 |            £37 |

Again no-lending is unchanged. This does lift the well-run median to £53,507, but it helps always-on lenders more: hands-off rises above well-run to £57,237, and reckless rises to £51,703 with only 2/50 closed. A fixed-cost reduction therefore makes reckless lending safer rather than preserving the required separation.

### Outcome

No constant, test expectation, replay pin, save format or UI text is changed. Because the branch ships no simulation change, old saves are exactly as compatible as they were before; no `SAVE_VERSION` bump is needed and no replay or hash expectation has to be recaptured. `docs/DESIGN.md` and `docs/ARCHITECTURE.md` continue to describe the shipped mechanics. This section is evidence for why the requested tuning was not shipped, not a description of new mechanics.

## Bank runs: news, queues and the shock test

Method: `scripts/leanBank.ts`, seeds 1-50 (search) and 51-100 (confirmation), day 120. A run is a
night when at least 10% of accounts **and at least 5 accounts** decide to leave. "Survived a run"
counts banks that had a run and were still open on day 120. The well-run player is
`--careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000`.
The shock rows set town trust to 15 through the debug command at the start of day 40 — it stands in
for a major piece of bad news — in Free run at £36,700. Thin rows run loose strictness with no
minimum reserve and a £1,000-2,000 vault band; healthy rows run normal strictness with a £60,000
minimum reserve (24% of typical day-35 deposits, so the brief's proportion holds) and a
£10,000-20,000 vault band.

**No tuning was needed: the brief's starting values met every target**, so they stand:
news costs 8/10/15/20, queue threshold 6 at 2 trust per person over it up to 15 a night,
leaver cap 15% rising to 30% at trust 0. The seeds 1-50 sweep of threshold 3/4/6 against cost
1/2/3 passed the well-run and hands-off targets at all nine settings; threshold 6 is the only
one at which ordinary closing-churn (peaks of 2-5) never costs anything, and it reproduces the
pre-runs hands-off figures most closely, so the starting values were confirmed rather than changed.

### Seeds 1-50

| Scenario                                |  Runs | Survived a run | Regulator closures (after a run) | Administrations (after a run) | Warnings | Open day 120 | Median money day 120 |
| --------------------------------------- | ----: | -------------: | -------------------------------: | ----------------------------: | -------: | -----------: | -------------------: |
| Well-run £36,700                        |  0/50 |              0 |                            1 (0) |                         0 (0) |        0 |           49 |              £36,931 |
| Hands-off £36,700                       |  0/50 |              0 |                           10 (0) |                         0 (0) |        0 |           40 |              £38,869 |
| Shock thin                              | 47/50 |              0 |                                — |                       47 (47) |       47 |            3 |              £29,934 |
| Shock healthy                           | 17/50 |             14 |                                — |                         3 (3) |        3 |           47 |              £28,884 |
| Shock thin control                      |  0/50 |              0 |                                — |                         0 (0) |        1 |           50 |              £28,034 |
| Shock healthy control                   |  0/50 |              0 |                                — |                         0 (0) |        0 |           50 |              £30,724 |
| Reckless £15,000 thin (regulator on)    |  0/50 |              0 |                           48 (0) |                         0 (0) |        0 |            2 |               £6,740 |
| Reckless £15,000 healthy (regulator on) |  0/50 |              0 |                           45 (0) |                         0 (0) |        0 |            5 |               £7,770 |
| Free run £15,000 thin                   |  0/50 |              0 |                                — |                         0 (0) |        0 |           50 |              £10,138 |

### Seeds 51-100 (confirmation)

| Scenario                                |  Runs | Survived a run | Regulator closures (after a run) | Administrations (after a run) | Warnings | Open day 120 | Median money day 120 |
| --------------------------------------- | ----: | -------------: | -------------------------------: | ----------------------------: | -------: | -----------: | -------------------: |
| Well-run £36,700                        |  0/50 |              0 |                            0 (0) |                         0 (0) |        0 |           50 |              £33,670 |
| Hands-off £36,700                       |  0/50 |              0 |                            8 (0) |                         0 (0) |        0 |           42 |              £32,388 |
| Shock thin                              | 45/50 |              1 |                                — |                       44 (44) |       44 |            6 |              £26,317 |
| Shock healthy                           | 17/50 |             15 |                                — |                         2 (2) |        3 |           48 |              £21,781 |
| Shock thin control                      |  0/50 |              0 |                                — |                         0 (0) |        1 |           50 |              £23,258 |
| Shock healthy control                   |  0/50 |              0 |                                — |                         0 (0) |        0 |           50 |              £26,079 |
| Reckless £15,000 thin (regulator on)    |  1/50 |              0 |                           43 (1) |                         0 (0) |        0 |            7 |               £7,285 |
| Reckless £15,000 healthy (regulator on) |  0/50 |              0 |                           47 (0) |                         0 (0) |        0 |            3 |               £6,705 |
| Free run £15,000 thin                   |  1/50 |              1 |                                — |                         0 (0) |        0 |           50 |               £7,414 |

Every target passes on the confirmation set with one question: hands-off median money of £32,388
sits below the target window (£36,505-40,347, five percent around £38,426). Every scenario's money
is lower on seeds 51-100 — the well-run row included — so this looks like seed-set variance rather
than damage from the run mechanics. The decisive check settles it: hands-off with the bank-run
rules zeroed (bit-identical to the pre-run sim, as proven) on the same seeds produces a median of
exactly £32,388 — identical to the live-rules median. Seed by seed, 39 of 50 are bit-identical and
the other 11 differ in both directions by up to £10,000, because the deterministic game amplifies
small trust differences either way. The window miss is seed-set variance in the underlying game,
not a cost of the run mechanics.

### What the measurement showed along the way

- **The first draft's queue rule manufactured the trouble it was meant to measure.** Counting all
  withdrawal customers, a busy one-teller branch peaks at 6-9 on a perfectly ordinary day, so the
  trust cost fired constantly, ground trust down with no bad news at all, and ignited fatal cascades
  in healthy banks (8 of 50 hands-off seeds died with £18,000-46,000 of positive money). Counting
  only customers waiting to _close their accounts_ fixed it: a busy normal day never spreads fear by
  itself; fear only amplifies a wave that already exists.
- **One leaver in a ten-account bank is not a run.** The literal 10% trigger fired on day 3 of
  ordinary banks. The wave definition now also requires at least 5 accounts deciding to leave.
- **Free-run banks never ignite on their own.** With no regulator and a player who never borrows,
  nothing brings bad news, and a growing bank recycles deposits through its drawers, so even a
  £1,000-2,000 vault never produced a single refusal in 600 seed-runs across six queue settings.
  That is why the cash test uses an externally-imposed shock.
- **Cash decides whether a wave snowballs.** Shocked thin banks held a median £34,968 at the shock
  and were dead at a median day 48, eight days later. Shocked healthy banks held a median £104,166;
  their median survivor's lowest trust was exactly 15 — the shock level itself — meaning fear never
  amplified the wave at all, while thin banks collapsed to trust 0 in four nights.

## Local downturns: livelihoods, rumours and the well-run cost

Method: `scripts/leanBank.ts`, seeds 1-50 (tuning) and 51-100 (confirmation), day 120,
£36,700 with the regulator on. The well-run player is `--careful on --careful-cushion-bps 1500
--savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000`. The zeroed rows override
`rumourNightlyChance=0,unannouncedShockNightlyChance=0` — bit-identical to the pre-feature sim,
verified seed by seed against the pinned pre-feature baseline and again on the final build —
so they are the exact no-shock counterfactual. The forced rows use `--force-shock-group` with
`--force-shock-day 40`, a measurement-only lever that starts a shock through the production
machinery, standing in for a game that happens to draw one. Rows were measured at the shipped
values: extra-check factor 0.25, rumour caution on its own stream.

### Frequency, over 1,000 games of the production scheduler

| Measure                       | Target              | Measured                                         |
| ----------------------------- | ------------------- | ------------------------------------------------ |
| Shocks per 120 days           | mean about 1        | **0.951** (none 291, one 486, two 204, three 19) |
| Games with no shock           | roughly a third     | **29.1%**                                        |
| Rumours that are false alarms | about one in three  | **32.8%** (371 of 1,130)                         |
| Shocks preceded by a rumour   | about three in four | **74.1%** (705 of 951)                           |

The brief's starting estimate of 1-in-120 nightly realised only 0.78 shocks a year once the
scheduler's dead time was accounted for — each shock closes inception for its own 28-day window
plus the rumour lead. The rates were tuned up to `rumourNightlyChance` 0.012 with the unannounced
rate kept at exactly two-ninths of it (0.0027) so the rumour-preceded share holds at three
quarters; the table is what those values produce. The scheduler measurement runs a world with no
applicants, so the caution-stream split cannot affect it.

### The measurement rows at shipped values

Seeds 1-50:

| Row                  | Endings | Median money day 120 |
| -------------------- | ------: | -------------------: |
| Well-run             |    1/50 |              £27,150 |
| Well-run, no shocks  |    1/50 |              £36,931 |
| Strict               |    0/50 |              £29,964 |
| Loose                |    5/50 |              £21,564 |
| Forced trades shock  |    2/50 |              £17,038 |
| Forced farming shock |    1/50 |              £28,244 |

Seeds 51-100 (confirmation):

| Row                  | Endings | Median money day 120 |
| -------------------- | ------: | -------------------: |
| Well-run             |    1/50 |              £29,106 |
| Well-run, no shocks  |    0/50 |              £33,670 |
| Strict               |    1/50 |              £30,911 |
| Loose                |    4/50 |              £14,040 |
| Forced trades shock  |    5/50 |              £14,825 |
| Forced farming shock |    1/50 |              £22,583 |

**Survival (the target):** well-run closures plus administrations run **+0** (seeds 1-50) and
**+1** (seeds 51-100) above the no-shock counterfactual — inside the limit of 3 on both sets.

**Hit-group write-offs, 28 days after against 28 days before:** times **5.39** / **2.50** in
natural well-run episodes (seeds 1-50 / 51-100), times 3.68 / 2.28 across forced trades episodes
and 2.81 / 3.04 across forced farming ones. Clearly higher everywhere, and the tuning sweep
below shows the spike does not depend on the extra check: even with it switched off entirely the
troubled truth on ordinary trouble days keeps the ratio at times 2.4.

**Strict against loose:** during rumour and shock windows a strict bank approves **15.1-15.5%**
of hit-group applications, against 24.6-25.4% in calm times; a loose bank approves **77.6-84.3%**,
if anything slightly _more_ than its calm 72-74%. Strict banks end the richest row in the table
and loose the poorest — the defense the brief designed works through the controls that already
existed, and there is no group-rejection rule.

**Concentration is what kills.** The forced trades-and-works shock (45% of the town, the natural
heavy group) leaves a median £17,038 / £14,825; the same machinery hitting farming (15%) leaves
£28,244 / £22,583. Same bank, same shock — the difference is how much of the book earns its
living one way.

### What the money costs, as information

The well-run median money ratio against the no-shock counterfactual is **0.735** (seeds 1-50) and
**0.864** (seeds 51-100). This is information, not a target — see the tuning section for why. The
breakdown, per-game daily averages live against zeroed:

| Category                                        |               seeds 1-50 delta | seeds 51-100 delta |
| ----------------------------------------------- | -----------------------------: | -----------------: |
| Loan interest                                   |                       -£25/day |           -£35/day |
| Write-offs                                      |                       +£34/day |           +£14/day |
| Recoveries                                      |                        +£3/day |            -£4/day |
| Reserve interest, savings interest, wages, fees | within a few pounds either way |                  — |

Write-offs are the smaller half of the cost: written-off loans also stop paying interest, and the
assessment drought — worsened truth plus officer caution turning applicants away for a month per
episode — starves the book right when lending is least profitable. Roughly half the money cost is
income that never happens, not losses that do.

### Tuning: the extra check barely moves it

The brief's instruction was to lower the extra default chance first and report the choice — and
to report it if the lever barely moves. It barely moves. The sweep (measured before the
caution-stream fix; the fix shifts timings, not the shape of the result), median day-120 money as
a ratio of the no-shock counterfactual:

| Extra-check factor   | seeds 1-50 ratio | endings delta | seeds 51-100 ratio | endings delta |
| -------------------- | ---------------: | ------------: | -----------------: | ------------: |
| 1.0 (starting value) |            0.619 |            +0 |              0.707 |            +8 |
| 0.5                  |            0.671 |            -1 |              0.757 |            +3 |
| 0.25                 |            0.717 |            +0 |              0.796 |            +1 |
| 0.0 (checks off)     |            0.782 |            -1 |              0.796 |            +1 |

Even with the extra check switched off entirely the money ratio only reaches 0.78-0.80: the check
is real money (write-offs per game fall £4,700 across the sweep) but the damage is mostly
structural. What the lever _does_ control is closures: the endings delta collapses from +8 to +1
across the same sweep, because the closure cascade is specifically extra-check-driven. The factor
ships at **0.25**: endings return within target, the mechanism stays visible, and nothing is
gained below it.

Two further probes, both negative. An adaptive player who switches to strict while a rumour or
shock is active — the defense the feature is designed around — does _worse_ on seeds 1-50 (ratio
0.557) and barely better on 51-100 (0.777): strictness trades write-offs for income loss roughly
one-for-one, because half the cost was never write-offs. And watering the shock itself down
(shorter duration) could close the money gap only by pushing the write-off spike toward
decorative.

The arithmetic tension, honestly: the well-run bank roughly breaks even in the counterfactual
(median £36,931 on a £36,700 start) because baseline lending already writes off £28,000 a game
against a thin margin. Any mechanism that clearly spikes hit-group write-offs must cost thousands
per episode — automatically more than a tenth of a break-even margin. The survival target is what
a careful bank can honestly promise; the money cost is what a bad year honestly feels like.

### Stream hygiene found and fixed along the way

The rumour-caution roll originally drew from the shock scheduler's stream once per hit-group
applicant. Applicant counts depend on how the bank lends, so the town's news schedule silently
depended on player behaviour — the same seed could produce different rumour timing under
different play. Statistically unbiased and replay-safe, but impure: the roll now draws from a
dedicated caution stream, and the shock schedule up to the first shock is fixed per seed
regardless of what the bank does. (Extra-check scheduling still draws per-loan when a shock
lands, so second and later shocks can still drift — the first is the one that matters for
measurement, and it is now clean.)

## Living rival (Castlegate responds)

_Measurement rows for the living-rival feature, revised rules: Castlegate reviews its terms
weekly, competing only when it is losing on price, easing back toward its normal terms when
pressure is off, and shaving costs in weak economies. Seeds 1-50 tuning, seeds 51-100
confirmation, 120 elapsed days. The counterfactual rows freeze Castlegate at its opening
terms — review act chance, offer inception and part moves all zeroed — and a frozen
Castlegate consumes no randomness at all, so the frozen rows are bit-identical to the same
code with the feature never written, and the comparison isolates the feature exactly._

### Why the rules were revised

The first measurement exposed a one-way ratchet in the original rules: the society raised
whenever it was losing accounts, whatever the reason — but a bank with good service wins
customers even at the same rate, so the society marched toward the 3.5% cap against any
healthy bank (183 raises to 29 cuts on seeds 1-50) without winning anyone back, and the
escalation killed non-responsive banks at +41 endings in fifty. The revision: compete only
when losing on price, relax toward normal terms when not losing, shave costs only in weak
economies. Everything below is the re-measurement at the revised rules.

### Frequency, measured on immortal banks

The frequency targets needed a measurement trick: the hands-off bank dies around day 78 on
median, so raw per-game counts understate the rhythm — a game that ends at day 60 cannot
produce a day-90 review. The clean rows give the hands-off bank £1,000,000 of starting cash,
which nothing in 120 days can kill (zero endings in 100 runs), and count over the full
exposure.

Under the revised rules a trigger is scarce: a parity player almost never gives the society
a price loss to answer, so movement must bootstrap from weak-economy cost shaves. The act
chance was swept — the response is linear, and even the maximum cannot centre the band:

|  Review act chance | Moves per 120 days, seeds 1-50 | seeds 51-100 | zero-move games |
| -----------------: | -----------------------------: | -----------: | --------------: |
|               0.50 |                           0.64 |         0.98 |         34 / 29 |
|               0.75 |                           1.08 |         1.32 |         29 / 26 |
|               0.90 |                           1.66 |         1.40 |         21 / 25 |
| **1.00 (shipped)** |                       **2.06** |     **1.70** |     **17 / 21** |

The shipped value is 1.0 — every triggered review acts — because anything lower is static,
not sleepy. Even so the frequency only reaches the bottom of the two-to-five band on the
tuning set and sits under it on the confirmation set. The scarcity is structural, measured
directly: in **38 of 100 games no review trigger fires at all** in 120 days — those seeds
are static even when every trigger acts — and in the games that do bootstrap into the
oscillation, the count lands inside the band (29/50 and 23/50 games). The distribution is
bimodal, and the act-chance lever the brief names cannot deliver the band's centre because
the trigger conditions, not the roll, are the binding constraint. Offers are unaffected by
any of this and land on target: mean **1.80 and 1.96 per 120 days**.

The ratchet — the revision's actual target — is fixed: move directions in the hands-off
rows now run **47 raises to 56 cuts** (seeds 1-50) and **37 raises to 48 cuts** (seeds
51-100), a slight bias toward easing, because a parity player never provokes a competitive
raise at all and the weak-economy shaves must be repaid upward. Final rival rates no longer
march to the cap.

### Price response and drain attribution

| Check                                  | Target                                        |           seeds 1-50 |         seeds 51-100 |
| -------------------------------------- | --------------------------------------------- | -------------------: | -------------------: |
| Savings at 3% from day 1               | Castlegate raises at least once in most games |          50/50 games |          50/50 games |
| Savings at 1% from day 1               | Castlegate never raises                       |           0/50 games |           0/50 games |
| Savings at 1%, median day-120 deposits | drains faster than at 2%                      | £110,104 vs £335,894 | £113,104 vs £326,736 |
| Log blame for the 1% drain             | mostly the rate                               |            76% price |            77% price |

The 3% row shows the breathing equilibrium the revision designed: the society raises in
every game, but because the raise only fires while the player outbids it, the escalation
overshoots and then relaxes — 44 of 50 games on both seed sets also see cuts, the move mix
running to a mean 7.1 and 7.5 per 120 days of active competition, roughly one full
overshoot-and-relax cycle a quarter. The 1% row is the mirror: never a single competitive
raise anywhere, only weak-economy cost shaves (35/50 and 28/50 games see cuts), while the
drain kills the hands-off bank in 45 and 43 of 50 games with price dominating the leaver
blame. Drain attribution is unchanged in shape from the first measurement: outright
closures carry over 99% of the money, part moves a trickle — at a gap that large the
rate-chasers simply leave.

### Survival

The survival target — closures plus administrations no more than 3 above the frozen
counterfactual — measured on the two rows the revision asks for:

| Row                                                               | seeds 1-50 endings | seeds 51-100 endings |
| ----------------------------------------------------------------- | -----------------: | -------------------: |
| Hands-off (never touches a control), live versus frozen           |    13 vs 9, **+4** |     16 vs 18, **−2** |
| Competing (matches upward pressure, relaxes down), live vs frozen |     7 vs 1, **+6** |       5 vs 4, **+1** |

The hands-off row is the revision's vindication: under the original rules the
non-responsive catastrophe read +41, and under the revision even the fully passive bank is
within noise of the counterfactual — plus four on the tuning set, and negative on the
confirmation set, where the live rival coincides with slightly fewer deaths. The mechanism
is exactly the design: at price parity the society has no competitive trigger at all, so
nothing escalates, and in the weak economies that correlate with the bank's own bad seasons
the society is if anything shaving its rate — a small accidental subsidy to the struggling
player.

The competing row needs honest reading. The deltas are +6 and +1, and the deaths are not
rate wars: every live-only death bar one happened with Castlegate never raising at all —
the society only cut, or never moved — and the dead games share one signature, a trust
collapse to zero that the same seed's frozen run never suffers (frozen minimum trust 40 in
every case). The revised rival barely moves against a competing bank; what little it does
perturbs migration noise during stress episodes, and marginal banks tip differently.
Counts this small carry wide noise — the two seed sets bracket the target rather than
missing it consistently — and the first measurement's residual deaths had the same shape
under rules that moved far more. The honest position: the escalation lethality is gone,
what remains is tail noise around stress episodes, and the tuning-set excess is documented
rather than tuned away because no lever in the brief's letter reaches it.

Median day-120 money, information only: hands-off rows ratio 0.907 (seeds 1-50) and 1.011
(seeds 51-100); competing rows ratio 1.124 and 1.092 — the competing bank ends slightly
richer with the live rival than without, because the society's weak-economy shaves hand the
player free price advantage exactly when times are hard.

### The force-offer lever

For the offer experiments the harness can force an offer through the same machinery the
nightly scheduler uses (`forceRivalOffer`), standing in for a game that happens to draw
one: a forced offer materially lifts part-move counts within its window (seed 1: 9 moves
for £3,726 versus 2 for £915 unforced), confirming both that the lever works and that the
part-move channel responds to the offer premium as designed.

## Underwriting memory: the bank uses its own records

The change: under Normal and Strict, a borrower the bank rated high risk within the last
`BORROWER_HIGH_RISK_MEMORY_DAYS` is treated as high risk whatever today's interview says.
Loose never consults the memory. The interview noise is unchanged — each interview stays
limited evidence — but the bank no longer ignores what it already knows.

### Method

`scripts/leanBank.ts` extended so every application carries measurement-only attribution:
the borrower's hidden truth (never shown in game), the decline reason, and the
window-independent raw memory fact (latest high rating at or before the application day),
from which any window length reconstructs offline. Runs at the standard £36,700 target,
Normal strictness, baseline configuration otherwise, driven in parallel shards by
`scripts/underwritingMemoryMeasure.ts` and tabulated by
`scripts/underwritingMemoryAnalyze.ts`:

    node scripts/underwritingMemoryMeasure.ts --repo <checkout> --seeds 1-50 --parallel 10 \
      --out out.json -- --target-pence 3670000 --strictness normal --officer-accuracy 50 --label x
    node scripts/underwritingMemoryAnalyze.ts --window 90 before=out-before.json after=out-after.json

"Before" is main at 126368f in a worktree; "after" is the branch. One attribution note:
memory-caused declines are declines for risk with a non-high interview and a remembered
high inside the window — under Normal both lower bands pass on the interview alone, and no
defaulter can re-enter the market inside the 120-day horizon (730-day cooling-off), so the
memory is the only possible cause. "Cost" counts those whose truth is low or medium: the
innocent lockouts. The rest of the memory declines are truly high-risk borrowers, where the
memory is doing its job.

### Seeds 1-50, 90-day memory

| row                | high-truth loans approved | share of approved | memory declines (cost / total) | write-offs (count, all seeds) | mean written off per run | median loan interest | median day-120 money | closures+admin |
| ------------------ | ------------------------- | ----------------- | ------------------------------ | ----------------------------- | ------------------------ | -------------------- | -------------------- | -------------- |
| before, officer 50 | 1885 of 7759              | 24.3%             | 0 / 0                          | 590                           | £37,180                  | £67,723              | £28,313              | 13/50          |
| after, officer 50  | 1308 of 6957              | 18.8%             | 1149 / 2038                    | 509                           | £33,264                  | £61,871              | £29,145              | 5/50           |
| before, officer 90 | 953 of 7257               | 13.1%             | 0 / 0                          | 453                           | £32,154                  | £65,409              | £32,984              | 11/50          |
| after, officer 90  | 479 of 6554               | 7.3%              | 606 / 1078                     | 362                           | £27,123                  | £60,310              | £34,107              | 8/50           |

### Confirmation, seeds 51-100, 90-day memory

| row                | high-truth loans approved | share of approved | memory declines (cost / total) | write-offs (count, all seeds) | mean written off per run | median loan interest | median day-120 money | closures+admin |
| ------------------ | ------------------------- | ----------------- | ------------------------------ | ----------------------------- | ------------------------ | -------------------- | -------------------- | -------------- |
| before, officer 50 | 1825 of 7610              | 24.0%             | 0 / 0                          | 597                           | £38,001                  | £65,913              | £23,694              | 16/50          |
| after, officer 50  | 1231 of 6623              | 18.6%             | 1095 / 1966                    | 530                           | £34,759                  | £59,363              | £24,974              | 12/50          |
| before, officer 90 | 891 of 7172               | 12.4%             | 0 / 0                          | 451                           | £31,490                  | £66,413              | £32,697              | 10/50          |
| after, officer 90  | 500 of 6546               | 7.6%              | 619 / 1097                     | 406                           | £29,901                  | £60,247              | £30,065              | 10/50          |

### What the mechanism decomposition shows

The repeat-leak the brief describes is real and large. On main, of the 1,885 high-truth
approvals at officer 50 (seeds 1-50), 645 — a third — went to borrowers the bank had
already rated high within the last 90 days: people who got through purely by reapplying
until the interview noise went their way. Under the rule that category is **zero** in
every configuration measured, seeds 1-50 and 51-100 alike — no borrower with a high rating
inside the window was ever approved. What remains is first-time luck: 1,282 of the 1,308
residual high-truth approvals at officer 50 are borrowers with no high rating in memory at
all, approved on their first lucky read. That is the interview noise the design
deliberately keeps, and no amount of memory can address it.

### The cost

The cost is real too: at officer 50, 1,149 applications by truly low- or medium-risk
borrowers were declined because an old misreading still bound (726 distinct borrowers
across 50 seeds — about 5% of the 300-strong pool per town). At officer 90 the cost drops
to 606, because the strong officer rarely creates false memory in the first place. Loan
interest falls by about £6,000 median at both officer levels. Against that: mean written
off per run falls £3,900 at officer 50 and £5,000 at officer 90, closures-plus-
administrations fall at both levels on seeds 1-50 (13→5 and 11→8), and median day-120
money rises — except for the already-accurate officer 90 confirmation range, where it
dips £2,600 and closures are flat: once the officer rarely misreads, the memory mostly
costs interest. The honest summary: memory is worth the most exactly where PR #110 found
the bank weakest — an average officer.

### Window comparison, seeds 1-50 (after rows only; the before row is window-independent)

| window     | officer | high-truth share | memory declines (cost / total) | write-offs | mean written off per run | median day-120 money | closures+admin |
| ---------- | ------- | ---------------- | ------------------------------ | ---------- | ------------------------ | -------------------- | -------------- |
| — (before) | 50      | 24.3%            | 0 / 0                          | 590        | £37,180                  | £28,313              | 13/50          |
| 60         | 50      | 20.1%            | 910 / 1662                     | 527        | £34,961                  | £27,488              | 8/50           |
| 90         | 50      | 18.8%            | 1149 / 2038                    | 509        | £33,264                  | £29,145              | 5/50           |
| 120        | 50      | 18.7%            | 1193 / 2121                    | 505        | £32,716                  | £28,179              | 6/50           |
| — (before) | 90      | 13.1%            | 0 / 0                          | 453        | £32,154                  | £32,984              | 11/50          |
| 60         | 90      | 7.8%             | 467 / 910                      | 361        | £26,222                  | £34,628              | 10/50          |
| 90         | 90      | 7.3%             | 606 / 1078                     | 362        | £27,123                  | £34,107              | 8/50           |
| 120        | 90      | 7.3%             | 643 / 1121                     | 367        | £27,476                  | £33,720              | 8/50           |

Airtightness held at every window: zero approvals to borrowers with a remembered high
inside the window, at 60, 90 and 120 alike.

**Recommendation: keep 90.** The leakage reduction is essentially complete at 90 — 120
trims the officer-50 share by another 0.1 point (inside seed noise) while locking out
another 44 innocent applicants, and 60 gives up real protection (20.1% vs 18.8%, two
more closures). 90 is the knee of the trade, and it matches the repayment cooling-off
already in the design, so the bank's two memory horizons read consistently.

## Town register: demand, survival and cost

Method: `scripts/leanBank.ts`, seeds 1-50 (search) and 51-100 (confirmation), day 120, the standard
£36,700 target at Normal strictness with officer accuracy 50 — the same configuration as the
underwriting-memory rows above, so the register's effect is measured against the game those rows
measured. "main" is the pre-register checkout at `d452c4e` in a worktree, driven by the same harness
through `scripts/underwritingMemoryMeasure.ts`:

    node scripts/underwritingMemoryMeasure.ts --repo <checkout> --seeds 1-50 --parallel 8 \
      --out out.json -- --target-pence 3670000 --strictness normal --officer-accuracy 50 --label x

### Calibration, seeds 1-50 (confirmation 51-100 in parentheses)

| metric                          |          register |              main | verdict              |
| ------------------------------- | ----------------: | ----------------: | -------------------- |
| loan applications, total        |   15,385 (15,223) |   15,697 (15,241) | parity               |
| applications/day, days 1-60     |       2.92 (2.97) |       2.87 (2.91) | +1.7% (+2.1%)        |
| applications/day, days 61-120   |       2.21 (2.11) |       2.36 (2.17) | −6.4% (−2.8%)        |
| mean population, day 120        | 2,038.2 (2,036.6) | 2,000.0 (2,000.0) | growth working       |
| mean accounts, day 30           |             183.1 |             183.1 | exact parity         |
| mean accounts, day 60           |             238.9 |             236.0 | parity               |
| mean accounts, day 120          |             251.9 |             252.7 | parity               |
| median day-120 money, 100 seeds |           £27,368 |           £27,646 | −1.0%, noise         |
| runs closed by regulator        |            5 (11) |            4 (10) | see below            |
| runs entering administration    |             4 (3) |             1 (2) | see below            |
| runs with duplicate full names  |     **0** (**0**) |   **50** (**50**) | the brief's core fix |

Demand sits inside the brief's ±10% calibration band in both halves of both batches — the late
period reads −6.4% on the first fifty seeds but −2.8% on the second, so no tuning was applied: the
would-ever-borrow share stays at the flat 15% draw the brief specified, reproducing the retired
pool's one-in-seven conversion arithmetic through the flags' growth rule. The duplicate-name rows
quantify what the migration is for: on main, **every single one of the 100 measured runs** ended
with at least one pair of same-named account holders; on the register, none ever can.

### Survival, paired by seed

Over all 100 seeds, 6 fail in both versions — the same seeds are simply hard. Totals: register 23
failures against main's 17 — +4 over main on the seeds 1-50 measurement batch against the brief's
no-more-than-3 budget, +2 on the 51-100 confirmation. Of the discordant seeds 17 fail only on the
register and 11 only on main: a McNemar-style count of 17 against 11 is well inside noise
(χ² ≈ 1.3), but the budget overshoot on the primary batch is reported plainly rather than argued
away. Of the register's 23 total
failures 8 had a bank run first, against 3 of main's 17 — the register's runs bite a little harder.
Why is not pinned down here: account holders were already persistent people on main once their
accounts existed, so the difference is upstream — the fixed composition of the town, joiners drawn
from it in realized rather than freshly redrawn proportions, and second-product accounts giving one
person more to panic with. No tuning was applied for it: the brief sanctions tuning for loan
demand, which is met, and the survival difference is statistically inseparable from noise.

### Performance

Measured on this machine with `tsx` driving the source build, an operating one-counter bank at day 9
(warmup 3 days, mean over 6), and an empty unbuilt world alongside:

| scenario                        | main @2,000 | register @2,000 | register @2,500 |
| ------------------------------- | ----------: | --------------: | --------------: |
| game-day cost, no branch        |      6.7 ms |    6.8 ms (+1%) |               — |
| game-day cost, operating branch |     56.1 ms |   61.2 ms (+9%) |         72.2 ms |
| save file size, day ~9          |     307 KiB |         841 KiB |               — |

The idle world is unchanged — the register costs nothing when nobody is banking. The operating cost
grows ~9% at the starting population: customer processing dominates a game day, and the register
adds per-person identity to it. The growth is not in the loan loop — the per-tick demand scan
iterates a maintained mirror of flagged register positions rather than the register itself, proven
draw-order-identical by pinned A/B hashes — nor in joiner picking, which indexes holdings rather
than squaring the town. At the 2,500-person cap the cost scales roughly linearly with population.
Saves grow ~530 KiB for the register itself — the price of 2,000 persistent identities, and the
reason `SAVE_VERSION` moved without conversion.

## Castlegate lends: two banks, one town of borrowers

The change: Castlegate writes its own loan book off-screen — its own low and medium band
rates in town data, its own per-bank memory of high reads, journeyman-accuracy interviews
(50), the same terms and caps as the player — and every resident entering the loan market
chooses a lender by the logit the brief specifies: rate, home bank, trust, service, weighted
by personality, plus the per-draw preference noise. Cross-bank retry after rejection,
per-personality. A loan at either bank removes the resident from the market; cooling-off is
shared. The society reviews both bands at its seasonal meeting: competitive cuts on the low
band when losing borrowers while undercut, easing back toward normal, and a weak-economy
risk premium that never fires once a band already sits a step or more above its normal —
the gate added after the first measurement showed the un-gated rule ratcheting the medium
band upward every review.

### Method

Same harness as the memory measurement, extended: every application — the player's and
Castlegate's — carries measurement-only attribution, plus daily advertised low-band rates,
every rival rate move with direction and band, and day-30/60/120 snapshots of both loan
books. Driven in parallel shards:

    node scripts/underwritingMemoryMeasure.ts --repo <checkout> --seeds 1-50 --parallel 10 \
      --out out.json -- --target-pence 3670000 --strictness normal --officer-accuracy 50 --label x

"Main" is the pre-feature checkout at the register merge (cda6ca0) in a worktree — the
branch point exactly. Runs at the standard £36,700 target, Normal strictness, officer
accuracy 50, seeds 1-50 measured and 51-100 confirmed. The ±1-point rows override
Castlegate's starting low band through the harness lever (`--rival-loan-low-bps`).

### What the tuning settled, and why

The brief suggests opening at or slightly below a high-street bank, so the first tuning
priced the society's low band at 650 against the player's default 700. That tuning lost
45% of the player's applications, far past the 25% the brief allows, and the brief's
remedy is explicit: tune the society's normal rates or the home-bank weight. The
experiment ladder, all at seeds 1-50:

| row                                  | player applications | ratio to main | share@60 | move-days | money ratio | closures delta |
| ------------------------------------ | ------------------- | ------------- | -------- | --------- | ----------- | -------------- |
| main (no rival lending)              | 307.7               | 1.000         | —        | —         | 1.000       | 0              |
| rival 650/850, original home weights | 169.4               | 0.551         | 41.8%    | 6.5       | 0.698       | +1             |
| rival 725/925, home ×0.7             | 177.6               | 0.577         | 59.0%    | 8.0       | 0.939       | +8             |
| rival 750/950, home ×0.5             | 189.7               | 0.617         | 60.7%    | 9.5*      | 0.795       | −2             |
| rival 750/950, minimal home (final)  | 197.8               | 0.643         | 62.9%    | 5.3       | 0.957       | −1             |
| rival 800/1000, minimal home         | 199.0               | 0.647         | 66.2%    | 7.0       | 0.897       | +1             |

(*the 750/950 ×0.5 row was measured before the weak-economy gate existed; the final row
includes it, which is most of the move-count drop.) The home weights at "minimal":
bargain 0.05, worrier 0.2, loyal 0.25, ordinary 0.15, impatient 0.1 — the behavioural
ordering preserved, the magnitude barely visible.

**The target is not reachable, and the ladder shows why.** Each lever push gains less than
the last, and pushing the society a full point above the player — pricing no sleepy society
would sustain — gains four tenths of a point of ratio over the final row. A ceiling probe
at 1200bps (five points above the player) reached only 0.711 even before the review rule
walked the rate back down. Three structural reasons, in order of size:

1. **The churn leak.** On main every rejected applicant eventually retries at the player's
   desk — it is the only desk. In the branch the same borrower retries across the street
   part of the time, and a share of them are accepted there and leave the market for good.
   Decomposition of the final rows: main recycles 211 unique borrowers into 307.7
   applications (1.45 each); the branch's player-side book sees 163 uniques at 1.21 each.
   Reach ratio 0.771, intensity ratio 0.833 — the product is almost exactly the measured
   application ratio. The leak is not a tuning defect: it is what competition means in a
   market this size, and it is the behaviour the brief asks for.
2. **The market expands.** Total applications across both banks run at 1.28× main's single-
   bank volume: borrowers turned away at one bank keep the other busy, so the same capture
   share yields fewer player applications per unit of market.
3. **The equilibrium compresses the price gap.** A sleepy society that starts above the
   player rarely stays there: the competitive-cut rule pulls its low band toward the
   player's rate whenever it is losing, so by mid-game most days sit at exact parity
   (4,722 of 5,848 measured rate-days in the seeds 1-50 final row) and price stops being
   a reason to choose at all.

Tuning therefore settled at the last point that gains anything measurable: **low band
750, medium 950, minimal home weights**. The half point above the player's default is the
honest reading of "sleepy and cautious" once measurement has its say — a society pricing
in risk premium rather than competing for the frontline — and the findings table below
reports the consequence plainly rather than tuning past the point of sense.

### The brief's measurement table, final tuning

Seeds 1-50, confirmation 51-100 in parentheses:

| metric                                                        | result                                                           |
| ------------------------------------------------------------- | ---------------------------------------------------------------- |
| player applications days 1-120, ratio to main (target ≥ 0.75) | **0.643 (0.635)** — misses; see the decomposition above          |
| early ratio (days 1-60) / late ratio (61-120)                 | 0.635 / 0.653 (0.622 / 0.654)                                    |
| share of all town loans at day 30 / 60 / 120                  | 57.4% / 62.9% / 69.6% (57.5% / 61.0% / 67.3%)                    |
| Castlegate low ±1pt, player share@60                          | 650→51.8%, 750→62.9%, 850→70.9% — clear, monotone, as required   |
| borrowers choosing the dearer bank                            | 11.3% of all applications; see the parity note below             |
| loan-rate move-days per 120 days (target typically 1-4)       | mean 5.3, median 5, 22/50 within 1-4 (mean 5.4, median 5, 18/50) |
| day-120 money, median ratio to main (explain moves over 10%)  | 0.957 (0.951) — inside the band, no explanation owed             |
| closures + administrations, delta over main (budget +3)       | −1 (−4)                                                          |

Two honest footnotes to the table.

**The dearer-bank share.** Measured only on days when one bank is strictly dearer, the
dearer bank took 51.3% of applications — a hair over half, not the minority the brief
asks for. Measured across all applications the share is 11.3%, because most days are at
parity and parity-day borrowers have no dearer bank to choose. Both numbers are reported;
neither is hidden. The conditional number is the more interesting finding: at equilibrium
the price gap sits inside the noise band of the logit, so price stops separating the
banks and the choice is nearly a coin flip among those who do not follow home. The retry
path is not the cause — 90% of dearer-side applications had no cross-bank rejection in
the prior thirty days; they are the personal-preference noise the brief itself specifies,
and the noise is large exactly because the gap is small.

**The move count.** Mean 5.3 move-days against the brief's "typically 1 to 4" — close but
over, and the composition is the story: the medium-band weak-economy raises collapsed
from 278 to 50 across the batch once the gate went in. What remains is mostly the low
band seesawing around the player's rate — cut when losing, risk premium when the economy
sours, cut again. That is what competitive equilibrium looks like under rules that move
at most one step a review; it is reported plainly rather than tuned further, since the
only untried lever is damping the society's competitiveness past what "reviews its loan
rates each season" can mean.

### What the player wins

The retention miss is real, but the competitive outcome is not close: the player's share
of all town loans outstanding is 57.4% by day 30 and 69.6% by day 120, day-120 money is
within 5% of main, and closures plus administrations run _below_ main in both batches.
The society lends like a sleepy society — it holds a third of the town's book at the end
of a quarter-year, prices slightly high, and never threatens the bank that works harder.

## Idle-deposit earnings study

Study only — nothing in the game changed. The one sim patch used to measure fix B was reverted before this document was committed; the final tree carries only the harness telemetry, the split helper and its tests. The question is whether the fixed 2.00% central-bank reserve rate lets deposits become risk-free profit when they are not lent, and whether the comment above `RESERVE_ANNUAL_RATE_BPS` states a rule the game really keeps.

Measurement shape unless a table says otherwise: the documented sensible player in `scripts/leanBank.ts`, high-street bank, £36,700 target money after the standard construction, careful lending with a 15% capital cushion, seeds 1-50 for 120 days. **Terminal** means either regulator closure or insolvency administration; both end the world. Terminal runs stop their daily series there, while their day snapshots are frozen at the final state, so the day-60 and day-120 medians still include them. The tables show the terminal total as `regulator+administration`. Idle-carry figures are the median across seeds of each run's mean over whatever part of midnights 30-120 the run survives, so seeds count equally rather than being weighted by survival length; positive-day shares are pooled across the surviving run-days. A run ending before day 30 contributes no carry observation (one fixed-1.00% current-off run). Loan interest/day is the median across seeds of each run's total loan interest divided by elapsed days. In the tables positive idle figures are **earnings** and negative figures are costs, the inverse of the sim's internal carry sign. One harness asymmetry matters: in this tree, enabling current accounts costs an extra £18,950 of construction out of the same starting cash, so current-on rows begin with £17,750 rather than £36,700 of post-construction money. They are thin-bank measurements of the current-float reward, not a capital-neutral on/off comparison.

### 1. The per-product split, and what reconciling it showed

The harness now records the unlent-deposit carry split between savings and current accounts every midnight. The split follows the brief exactly: the unlent pile is allocated in proportion to product balances; the reserve-backed share uses the same storage calculation as the Bank panel, so vault, drawer, carried and transit cash earn nothing; savings money costs the savings rate; current money costs nothing; both products earn the reserve rate on their allocated share of reserve-account storage.

The parts reconcile with `dailyCarryPence` within a quantified rounding shave. Over 79,090 measured run-days in the section-3 matrix and sensible-player row, the residual was negative on 37,201 days, exactly zero on 41,889, and never positive. There were no violations of the rounding bound in `tests/idleDepositSplit.test.ts`; the largest absolute residual was 93p, and the closest approach to the bound was 76p against a 79p bound on an unlent pile of £208,643. Current-account-off rows reconcile exactly in practice: the shave appears only when current accounts dilute the savings rate.

The residual's cause is exact. The panel costs the whole unlent pile at `averageDepositRateBps`, which first truncates the balance-weighted average deposit rate to whole basis points. The split charges the savings share at the exact savings rate. The rate part of the difference is less than one basis point of rate on the unlent pile for one day, always in the same direction: the panel understates cost, never overstates it. In that strict sense the panel figure is wrong, as the brief suspected it might be. It is not a ledger error: the panel figure is display-only, while real interest posts per account in integer pence with carried remainders. The panel is merely generous to the player by the rounding shave.

The test pins the reconciliation bound and the important directional semantics: current money earns reserves at zero cost, savings money at the same rate as reserves exactly cancels when reserve-backed, savings below the reserve rate earns, and cash outside reserves earns nothing. It was red-verified against four mutations of the split — wrong allocation share, inverted reserve allocation, zeroed savings cost and zeroed reserve earnings — and each mutation failed the suite before the correct implementation was restored.

### 2. How often Castlegate pays less than the reserve rate

Measured with the documented sensible player — fixed 2.00% until deposits pass £250k, then 1.50% — over 50 seeds. Eighteen runs end early (one regulator closure and seventeen administrations), so the row contains 5,095 run-days rather than 6,000.

| Measure                                                  |                 Base rate | Leaver rate incl. offers |
| -------------------------------------------------------- | ------------------------: | -----------------------: |
| Share of days below 2.00%                                |                     29.2% |                    21.7% |
| Depth below 2.00%, mean / median / worst                 |          34 / 25 / 100bps |                        — |
| Longest sub-2.00% run in one game, mean / median / worst |     29.7 / 27.5 / 73 days |                        — |
| Episodes in 50 games                                     | 40, mean length 37.2 days |                        — |

The cause is uniform: every one of the 40 episodes entered on a weak-economy cut. That is not just the usual path; it is the only path the review rules contain. Downward reversion from an above-normal competitive rate stops at normal, there is no upward reversion from below normal at all, competitive raises fire only when the player is the more expensive payer, and offers never move the base rate. "Reverting after an offer" is therefore not a cause at all. Offers only mask the cheap periods for leavers: an offer starts a full point above the then-current base and is fixed for its fortnight, so the offer-inclusive rate is below 2.00% on 21.7% of days rather than 29.2%. Soft or slump economies cover 39.1% of the measured days, so the raw material for these episodes is structural rather than rare.

The player determines how long the episodes last. Against the fixed-2.00% baseline player the batch also contains 40 episodes, but they repair quickly: Castlegate is below 2.00% on only 7.3% of days; depth averages 30bps and never exceeds 50bps; the longest run averages 7.7 days and never exceeds 21. The difference is recovery. Fixed-2.00% play lets the society raise back competitively when it loses savers — 39 raises against 53 cuts across the batch. The sensible player's eventual 1.50% price almost never outprices the society — 3 raises against 70 cuts — so weak-economy cuts accumulate instead of being repaired. Any matching or underpricing player has the same effect: across the match and minus rows the society recorded zero raises against 55-65 cuts per row. Cheap money is partly weather, but the persistent cheap town is manufactured by the player's own price posture.

### 3. Does underpricing pay?

The competitive rows track Castlegate's **base** rate, not the offer-inclusive rate. That is the standing price shown as the society's savings price; an offer is a separate fortnight promotion for new savers, and matching it would pay the premium to every existing saver in the bank.

| Row                             |   n | Terminal reg+admin | Sav accts d35/60/120 | Cur accts d35/60/120 | Deposits d35/60/120        | Idle savings/day | Idle current/day | Savings earns %days | Money d60 | Money d120 |     Loans d60/120 | Loan int/day |
| ------------------------------- | --: | -----------------: | -------------------- | -------------------- | -------------------------- | ---------------: | ---------------: | ------------------: | --------: | ---------: | ----------------: | -----------: |
| fixed 2.00% / current off       |  50 |            6 (3+3) | 203/252/253          | 0/0/0                | £231,920/£309,214/£323,641 |           -£0.02 |            £0.00 |                  0% |   £29,061 |    £23,100 | £176,410/£129,750 |      £362.42 |
| fixed 2.00% / current on        |  50 |          14 (14+0) | 110.5/136/138.5      | 107/123.5/130.5      | £173,804/£218,371/£231,482 |           -£2.47 |           £28.20 |                  0% |   £10,469 |     £2,263 |   £74,875/£38,072 |      £172.97 |
| match / current off             |  50 |            7 (2+5) | 203/252/249.5        | 0/0/0                | £231,920/£309,214/£314,115 |            £0.74 |            £0.00 |                 26% |   £29,483 |    £25,319 | £178,175/£128,004 |      £365.92 |
| match / current on              |  50 |          15 (14+1) | 110.5/136.5/135      | 107.5/123.5/131      | £173,804/£219,208/£223,391 |           -£1.19 |           £28.00 |                 15% |   £10,469 |     £2,542 |   £77,540/£41,966 |      £173.68 |
| Castlegate −0.25% / current off |  50 |          14 (4+10) | 189/236.5/210        | 0/0/0                | £208,426/£275,062/£246,985 |            £9.30 |            £0.00 |                 97% |   £30,904 |    £26,907 | £176,334/£128,804 |      £367.11 |
| Castlegate −0.25% / current on  |  50 |          20 (18+2) | 94/114/108           | 112/132/141          | £157,144/£192,621/£189,647 |            £4.71 |           £23.54 |                 98% |   £12,010 |     £4,779 |   £85,188/£53,462 |      £204.36 |
| Castlegate −0.50% / current off |  50 |          26 (2+24) | 174/215/110.5        | 0/0/0                | £188,059/£227,370/£130,218 |           £10.37 |            £0.00 |                 90% |   £29,919 |    £25,753 | £152,868/£128,114 |      £338.18 |
| Castlegate −0.50% / current on  |  50 |          13 (13+0) | 79.5/93.5/81         | 116/134/144.5        | £136,251/£162,455/£157,156 |            £7.27 |           £21.77 |                 99% |   £10,398 |     £4,404 |   £78,779/£46,698 |      £178.60 |
| Castlegate −0.75% / current off |  50 |          38 (0+38) | 162/194/78.5         | 0/0/0                | £168,629/£195,052/£105,569 |            £7.29 |            £0.00 |                 86% |   £29,796 |    £30,085 | £153,371/£123,397 |      £326.99 |
| Castlegate −0.75% / current on  |  50 |          14 (13+1) | 63/67.5/61           | 119.5/140.5/150      | £121,801/£138,562/£143,081 |            £7.07 |           £20.19 |                 99% |   £10,785 |     £5,836 |   £72,713/£53,079 |      £176.47 |
| fixed 1.50% / current off       |  50 |          15 (1+14) | 175/222.5/227        | 0/0/0                | £192,052/£236,783/£252,228 |           £11.69 |            £0.00 |                 92% |   £31,165 |    £27,798 | £166,838/£135,704 |      £346.75 |
| fixed 1.50% / current on        |  50 |          21 (21+0) | 77/95/104            | 113.5/136/145.5      | £137,871/£167,347/£178,225 |            £6.94 |           £23.24 |                 99% |   £10,047 |     £2,046 |   £80,689/£40,844 |      £172.58 |
| fixed 1.00% / current off       |  50 |          37 (1+36) | 144/182.5/81.5       | 0/0/0                | £141,450/£179,738/£106,503 |            £6.45 |            £0.00 |                 81% |   £29,989 |    £30,527 | £149,455/£125,312 |      £288.56 |
| fixed 1.00% / current on        |  50 |          11 (11+0) | 47/56/63             | 126/147/157.5        | £106,682/£129,853/£142,194 |            £6.80 |           £20.79 |                100% |   £10,817 |     £6,078 |   £74,052/£53,123 |      £176.28 |

Three mechanisms read out of the table. The terminal column is part of the answer rather than noise to hide: even the fixed-2.00% baseline loses 6 of 50 banks in this lean harness, and aggressive current-off underpricing ends far more often in administration. Those are whole-bank outcomes, not a direct measurement of the small parking spread, but they mean the spread is not a consequence-free strategy.

First, the spread itself is real. The strongest persistent row is not exotic: fixed 1.50% earns £11.69/day on the savings portion of the idle pile, positive on 92% of mature days, with a £252k day-120 deposit median — and 15 of 50 runs terminal. The documented sensible player, which cuts to 1.50% only after £250k of deposits, earns £11.58/day and is positive on 77% of days — the current game already contains the behaviour the brief asks about. Castlegate-minus-0.25% earns £9.30/day on 97% of days. Matching without an intentional margin earns only £0.74/day on 26% of days, so the money is mostly in deliberate underpricing, not merely in following the society through weak economies.

Second, underpricing still gathers deposits, as the playtest suggested, but not indefinitely and not without cost. Price appeal moves by 0.4 per point of rate difference, so a quarter-point underprice costs only about a tenth of price appeal; service and trust continue to bring savers. Minus-0.25% rises from £208k at day 35 to £275k at day 60 before falling back to £247k at day 120. At half a point the rate-chaser part-move rule moves the stock of money, not just the flow of new joiners: minus-0.50% ends at £130k and minus-0.75% at £106k. Fixed 1.50% holds up better than the dynamic minus rows partly because it becomes relatively more attractive whenever Castlegate cuts below it; fixed 1.00% earns less absolute parking profit than fixed 1.50% because its deposit base collapses to £106k.

Third, the money columns are not a clean measurement of parking profit. Paying less savings interest helps the bank on the **whole deposit book**, not just on the unlent pile. Median savings interest paid is £178.20/day in the fixed-2.00% row and £103.07/day in the fixed-1.50% row — £75/day of interest not paid, dwarfing the £11.69/day parking spread. Reserve interest falls from £79.97/day to £44.66/day because the deposit base is smaller. Underpricing is therefore profitable for a perfectly ordinary reason — paying less for funding — whether or not the reserve-rate gap exists. The small parking spread is the only part this study is concerned with.

The current-on rows measure the intended current-float reward: current money adds £20-£28/day of idle earnings. Their terminal ordering is mixed rather than a simple fragility verdict — fixed 2.00% worsens from 6 to 14 terminal runs and match from 7 to 15, while minus-0.50% improves from 26 to 13 and fixed 1.00% from 37 to 11 — but they start £18,950 thinner by construction, so they are not a capital-neutral comparison. That float is outside the study's scope and is not a reason to remove it.

### Does parking beat lending?

No, not when a borrower exists. In the fixed-2.00% current-off row, a mature bank still has a large idle pile: unlent money is a median 44.0% of deposits on days 30-120, mean 43.1%, and only 4.7% of run-days fall below 10%. The pile is almost entirely reserve-backed — median 100%, mean 99.7%, fully backed on 90.2% of nonzero-pile days. This is what demand-limited lending looks like, not a bank choosing reserves over borrowers.

The yield denominator is the sum of end-of-day loan balances over the run — the actual pence-days on which interest accrued — rather than a single late snapshot of a growing book. In the fixed-2.00% current-off row, median gross loan yield is 699bps on the sim's 28-day interest year. Net of write-offs, with recoveries counted when they arrive inside the run, the median is 418bps and the lower quartile across seeds is 309bps; excluding recoveries entirely, the median is still 303bps. Seven of 50 runs net below the 2.00% reserve rate, so lending is risky rather than magically superior in every seed. Against that, the measured persistent parking spreads are roughly 25-100bps, and even the theoretical maximum is 200bps — a saver rate of zero. Median net lending is therefore more than double even the largest possible parking spread, and the lower quartile across seeds is above it too. The loans outstanding columns make the same point structurally: day-120 loans stay around £123k-£136k across the current-off savings strategies while deposits swing from £106k to £324k. Parking does not crowd lending out; borrower demand was already the limit.

### 4. The two fixes, measured

Fix A needed no sim change: the harness sets `RIVAL_RULES.savingsMinBps` to 200 in its own process. Fix B used a throwaway sim patch, now reverted: the world carried a reserve rate initialized at 200bps and reset each night, after Castlegate's review, to Castlegate's base savings rate less 25bps, never below 25bps. Because interest posts earlier in the midnight sequence, a review-night change first accrues the following midnight. Reserve interest and the display carry used that rate. The emergency borrowing penalty also followed it in the trial because both are central-bank rates; measured emergency borrowing interest is zero in every one of the 750 matrix runs, 300 fix-A runs and 300 fix-B runs, so the choice makes no measurable difference either way.

#### Fix comparison, current accounts off

| Row                       |   n | Terminal reg+admin | Sav accts d35/60/120 | Cur accts d35/60/120 | Deposits d35/60/120        | Idle savings/day | Idle current/day | Savings earns %days | Money d60 | Money d120 |     Loans d60/120 | Loan int/day |
| ------------------------- | --: | -----------------: | -------------------- | -------------------- | -------------------------- | ---------------: | ---------------: | ------------------: | --------: | ---------: | ----------------: | -----------: |
| fixed 2.00% / today       |  50 |            6 (3+3) | 203/252/253          | 0/0/0                | £231,920/£309,214/£323,641 |           -£0.02 |            £0.00 |                  0% |   £29,061 |    £23,100 | £176,410/£129,750 |      £362.42 |
| fixed 2.00% / fix A       |  50 |            7 (2+5) | 203/252/254          | 0/0/0                | £231,920/£309,214/£313,637 |           -£0.02 |            £0.00 |                  0% |   £29,106 |    £22,297 | £174,443/£122,756 |      £368.65 |
| fixed 2.00% / fix B       |  50 |            7 (4+3) | 203/251.5/267.5      | 0/0/0                | £231,920/£308,154/£325,720 |          -£14.30 |            £0.00 |                  0% |   £28,680 |    £18,953 | £177,382/£116,367 |      £363.27 |
| match / today             |  50 |            7 (2+5) | 203/252/249.5        | 0/0/0                | £231,920/£309,214/£314,115 |            £0.74 |            £0.00 |                 26% |   £29,483 |    £25,319 | £178,175/£128,004 |      £365.92 |
| match / fix A             |  50 |            7 (2+5) | 203/252/254          | 0/0/0                | £231,920/£309,214/£313,637 |           -£0.02 |            £0.00 |                  0% |   £29,106 |    £22,297 | £174,443/£122,756 |      £368.65 |
| match / fix B             |  50 |            6 (3+3) | 203/251.5/254.5      | 0/0/0                | £231,920/£308,154/£321,150 |          -£11.38 |            £0.00 |                  0% |   £29,255 |    £19,911 | £181,225/£111,188 |      £369.03 |
| Castlegate −0.50% / today |  50 |          26 (2+24) | 174/215/110.5        | 0/0/0                | £188,059/£227,370/£130,218 |           £10.37 |            £0.00 |                 90% |   £29,919 |    £25,753 | £152,868/£128,114 |      £338.18 |
| Castlegate −0.50% / fix A |  50 |          16 (2+14) | 174/216.5/172.5      | 0/0/0                | £188,059/£227,370/£193,326 |           £10.43 |            £0.00 |                 92% |   £29,882 |    £25,470 | £158,516/£132,279 |      £340.95 |
| Castlegate −0.50% / fix B |  50 |          32 (4+28) | 175/215/97.5         | 0/0/0                | £188,059/£224,445/£130,695 |            £3.86 |            £0.00 |                 88% |   £30,115 |    £23,565 | £157,673/£119,596 |      £339.61 |

#### Fix comparison, current accounts on

| Row                       |   n | Terminal reg+admin | Sav accts d35/60/120 | Cur accts d35/60/120 | Deposits d35/60/120        | Idle savings/day | Idle current/day | Savings earns %days | Money d60 | Money d120 |   Loans d60/120 | Loan int/day |
| ------------------------- | --: | -----------------: | -------------------- | -------------------- | -------------------------- | ---------------: | ---------------: | ------------------: | --------: | ---------: | --------------: | -----------: |
| fixed 2.00% / today       |  50 |          14 (14+0) | 110.5/136/138.5      | 107/123.5/130.5      | £173,804/£218,371/£231,482 |           -£2.47 |           £28.20 |                  0% |   £10,469 |     £2,263 | £74,875/£38,072 |      £172.97 |
| fixed 2.00% / fix A       |  50 |          13 (13+0) | 110.5/136.5/137      | 107/123.5/132.5      | £173,804/£219,208/£229,993 |           -£2.55 |           £27.68 |                  0% |   £10,469 |     £2,512 | £74,875/£40,428 |      £166.97 |
| fixed 2.00% / fix B       |  50 |          24 (24+0) | 110/134.5/144.5      | 108/126/134          | £173,584/£217,822/£226,161 |          -£11.86 |           £25.56 |                  0% |   £10,300 |       £301 | £73,828/£30,400 |      £165.65 |
| match / today             |  50 |          15 (14+1) | 110.5/136.5/135      | 107.5/123.5/131      | £173,804/£219,208/£223,391 |           -£1.19 |           £28.00 |                 15% |   £10,469 |     £2,542 | £77,540/£41,966 |      £173.68 |
| match / fix A             |  50 |          13 (13+0) | 110.5/136.5/137      | 107/123.5/132.5      | £173,804/£219,208/£229,993 |           -£2.55 |           £27.68 |                  0% |   £10,469 |     £2,512 | £74,875/£40,428 |      £166.97 |
| match / fix B             |  50 |          24 (24+0) | 110/137.5/141.5      | 108.5/126/131        | £174,045/£217,432/£224,847 |          -£11.28 |           £23.90 |                  0% |   £10,300 |       £301 | £73,828/£33,258 |      £165.89 |
| Castlegate −0.50% / today |  50 |          13 (13+0) | 79.5/93.5/81         | 116/134/144.5        | £136,251/£162,455/£157,156 |            £7.27 |           £21.77 |                 99% |   £10,398 |     £4,404 | £78,779/£46,698 |      £178.60 |
| Castlegate −0.50% / fix A |  50 |          15 (14+1) | 79.5/93.5/86.5       | 116.5/134.5/144.5    | £136,251/£163,604/£160,434 |            £6.75 |           £23.06 |                 99% |   £10,398 |     £4,052 | £78,779/£44,934 |      £169.73 |
| Castlegate −0.50% / fix B |  50 |          14 (14+0) | 80/88/88             | 115/135/146.5        | £140,554/£152,527/£164,211 |            £2.54 |           £19.04 |                 94% |   £10,075 |     £5,426 | £79,212/£50,082 |      £177.22 |

The society-side movement comparison:

| Row                                     | Raises total | Cuts total | Moves median/game | Net savers to player median |
| --------------------------------------- | -----------: | ---------: | ----------------: | --------------------------: |
| fixed 2.00% / current off / today       |           39 |         53 |                 2 |                         398 |
| fixed 2.00% / current off / fix A       |            0 |          0 |                 0 |                         378 |
| fixed 2.00% / current off / fix B       |           41 |         54 |                 2 |                         407 |
| match / current off / today             |            0 |         58 |                 1 |                         380 |
| match / current off / fix A             |            0 |          0 |                 0 |                         378 |
| match / current off / fix B             |            0 |         64 |                 1 |                         392 |
| Castlegate −0.50% / current off / today |            0 |         65 |                 1 |                         140 |
| Castlegate −0.50% / current off / fix A |            0 |          0 |                 0 |                         258 |
| Castlegate −0.50% / current off / fix B |            0 |         60 |                 1 |                         105 |
| fixed 2.00% / current on / today        |           17 |         22 |                 0 |                         404 |
| fixed 2.00% / current on / fix A        |            0 |          0 |                 0 |                         390 |
| fixed 2.00% / current on / fix B        |           14 |         18 |                 0 |                         391 |
| match / current on / today              |            0 |         26 |                 0 |                         392 |
| match / current on / fix A              |            0 |          0 |                 0 |                         390 |
| match / current on / fix B              |            0 |         22 |                 0 |                         382 |
| Castlegate −0.50% / current on / today  |            0 |         49 |                 1 |                         258 |
| Castlegate −0.50% / current on / fix A  |            0 |          0 |                 0 |                         267 |
| Castlegate −0.50% / current on / fix B  |            0 |         48 |                 1 |                         266 |

**Fix A closes the Castlegate window but not the gap.** Sub-2.00% days disappear entirely, by construction. Yet minus-0.50% savings earnings do not fall at all: £10.43/day against £10.37 today. Once Castlegate is pinned at 2.00%, the minus-0.50% player simply pays 1.50% and keeps the full half-point spread. The same would be true of any fixed underprice. Meanwhile the society becomes completely static — zero raises and zero cuts in every fix-A row, against 39 raises and 53 cuts in the fixed-2.00% current-off control — so fixed and match collapse to identical outcomes. In the minus-0.50% row the player's day-120 deposits rise from £130k to £193k, median net savings flow improves from 140 to 258 accounts, and terminal runs fall from 26 to 16. That is both stickier and, for the underpricing player, kinder. Fix A fails its side-effect condition as well as missing the main exploit.

**Fix B shrinks the exploit but does not eliminate it, and the cost is broad.** Minus-0.50% savings earnings fall from £10.37/day to £3.86/day, a 63% reduction, because the player is 50bps below Castlegate while reserves are only 25bps below it, leaving exactly 25bps of spread. They remain positive on 88% of mature days: the rule caps the spread, it does not close it. A player matching Castlegate always pays 25bps more than reserves, so parked savings money necessarily loses that spread; in the measured fixed and match rows this is about £11-£14/day. A fixed-2.00% player can still gain when Castlegate prices high enough, but the measured distribution nets to the same kind of loss. Castlegate's own behaviour is essentially unchanged — similar moves and saver flows — since nothing in the society reads the reserve rate.

The money side effects are material. Matched seed by seed, median day-120 money falls by £1,672 in fixed-2.00% current-off, £2,139 in match current-off and £412 in minus-0.50% current-off. Terminal counts there barely move for fixed and match (6→7 and 7→6) but worsen for minus-0.50% (26→32). With current accounts enabled the matched median falls are £1,787, £1,798 and £875 respectively; in the fixed and match rows the table median collapses from £2.3k-£2.5k to £0.3k and terminal runs rise from 14-15 to 24 of 50. Those current-on rows start £18,950 thinner by construction, so read this as a marginal-bank stress test rather than a capital-neutral forecast. Median reserve interest falls by about £7-£15/day depending on row.

The fully-lent condition mostly holds, but only because a truly fully lent bank has almost no earning cash left. Exact zero-unlent snapshots are uncommon; in the minus-0.50% current-off row there are 8 at day 60 and 2 at day 120. Their median total cash — reserves plus every non-earning vault, drawer, van and counter balance — is £7,429 at day 60 and £5,725 at day 120. Treating **all** of that cash as reserve-backed, which overstates the effect because much of it is operational cash that earns nothing, the median fix-B drag is £1.37/day at day 60 and £1.28/day at day 120, with a worst case of £3.76/day. Against £200/day of wages that is not noticeable. The large money effects above therefore come from banks that are not fully lent — which is the normal state in this demand-limited town.

The recommendation is **change nothing now**. The gap is real, but it is small next to lending and next to the ordinary funding benefit of paying less for deposits; nor is it a dominant risk-free strategy in practice, since the aggressive current-off rows shrink the deposit base and end in administration more often. Fix A does not close the player-controlled half of the gap and makes Castlegate visibly static. Fix B closes more of it, but still leaves a positive spread for any player willing to underprice by more than a quarter point, while taxing the intended current-account float in the normal rate range and meaningfully reducing bank money. Neither buys enough to justify its side effects. If the exploit ever grows, the better fix is not obvious from these two; this measurement says the present leak is tolerable.

### Answers in plain words

1. **How much of the playtest's £70/day was current accounts, and how much was savings?** All of the positive earnings were current-account money; the savings contribution was zero at best and negative in practice. At 2.00% savings against a 2.00% reserve rate, reserve-backed savings money exactly cancels, and any savings money sitting in vaults, drawers or transit costs 2.00% while earning nothing. The harness rerun of seed 451269891 cannot reproduce the manual play exactly — it closes on day 66 — but its day-63 state makes the sign decomposition concrete: savings was a £5.79/day cost, current accounts earned £32.84/day gross, and the panel's net earnings were £27.49/day. Scaled to a £70 net panel figure with similar proportions — only as an illustration, since the manual run's balances are not recoverable — that is roughly £80-£85 of current-account gross earnings less roughly £10-£15 of savings cost. The exact gross split cannot be recovered, but the net attribution is arithmetic, not uncertain: all £70 of positive earnings were current-account money, while savings contributed nothing or a small cost.

2. **Can a player earn on savings money parked in reserves today?** Yes. Deliberate underpricing does it reliably. At a typical day-60 bank still running that day, fixed 1.50% shows a median £50,153 of savings money in the unlent pile and £8.87/day of savings parking earnings; the measured mature-window average is £11.69/day, positive on 92% of days. The documented sensible player's day-60 figures are £71,087 and £12.20/day. Minus-0.25% and minus-0.50% are positive on 97% and 90% of mature days respectively. Simply matching Castlegate earns almost nothing — £0.74/day on 26% of days — because it has no intentional spread.

3. **Does that earning beat lending after write-offs?** No. The persistent parking spreads measured are roughly 25-100bps, and even the theoretical maximum is the 200bps reserve rate itself. Median net lending yield after write-offs and recoveries is 418bps, the lower quartile across seeds is 309bps, and even the median excluding recoveries is 303bps. Lending fails in some seeds — 7 of 50 fixed-2.00% runs net below the reserve rate — but that is credit risk, not evidence that parking is generally the better use of money. Nor does parking crowd lending out: loan books stay nearly constant while deposit strategy swings the deposit base by hundreds of thousands of pounds. The idle pile exists because borrower demand runs out.

4. **Which fix closes the gap with the smaller side effects?** Neither is worth shipping. Fix A does not reduce the main underpricing spread at all and makes Castlegate completely static; it also helps the minus-0.50% player gather much more deposit money. Fix B cuts the measured minus-0.50% earnings by 63% but leaves them positive, and its side effects are worse: a quarter-point penalty against the matching rate, large money losses, more terminal runs in the minus-0.50% current-off row, and nine or ten extra terminal runs in the thin current-on fixed/match rows. The right action now is no rate or rule change.

5. **Suggested rewrite of the reserve-rate comment.**

   ```ts
   // Not a hard ceiling on saver rates: competition can price below this for
   // weeks, so small positive parking spreads are possible. The rule the game
   // actually keeps is weaker: those spreads are capped by this rate and sit
   // well below normal lending yield net of write-offs, so loans remain the
   // profitable use of money whenever borrower demand exists.
   ```

### Rerunning this study

Money arguments are pence. The measured batch used ten parallel five-seed shards only for wall-clock time; seeds are independent, so these serial seeds-1-50 commands produce the same run data. The common sensible-player settings are `--target-pence 3670000 --careful on --careful-cushion-bps 1500`.

Section 2, the documented sensible player:

```sh
node scripts/leanBank.ts --seeds 1-50 --label sensdoc-coff --json --target-pence 3670000 --careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000
```

Section 3 uses this template once per row, adding `--current on` for the current-account row:

```sh
node scripts/leanBank.ts --seeds 1-50 --label <row> --json --target-pence 3670000 --careful on --careful-cushion-bps 1500 <strategy-args> [--current on]
```

| Row      | `<strategy-args>`                                  |
| -------- | -------------------------------------------------- |
| fixed200 | `--savings-rate-bps 200`                           |
| match    | `--savings-strategy match`                         |
| minus25  | `--savings-strategy minus --savings-margin-bps 25` |
| minus50  | `--savings-strategy minus --savings-margin-bps 50` |
| minus75  | `--savings-strategy minus --savings-margin-bps 75` |
| fixed150 | `--savings-rate-bps 150`                           |
| fixed100 | `--savings-rate-bps 100`                           |

Fix A is the same three strategy rows — fixed200, match and minus50 — with this added argument:

```sh
--rival-rules savingsMinBps=200
```

Fix B used the same three rows after applying the throwaway reserve-rate patch described in section 4 and rebuilding `@reserve/sim`. The patch is intentionally absent from this tree, exactly as the brief requires; the measurement commands are otherwise identical, with `fixb-` labels. The baseline sim was restored and rebuilt afterwards.

The playtest probe was:

```sh
node scripts/leanBank.ts --seeds 451269891-451269891 --label playtest-probe --json --target-pence 3670000 --careful on --careful-cushion-bps 1500 --savings-rate-bps 200 --current on
```

### Where the "Why" figures were wrong

- The £70/day was not merely "mostly" current-account money: every positive penny of net parking earnings had to be current-account money, because savings at the reserve rate cannot earn a positive spread. Savings was a small cost once cash outside reserves is accounted for.
- "Savings money parked at 2% against a 2% reserve rate should earn nothing" is correct for the reserve-backed portion, but too clean for the whole pile: vault, drawer, carried and transit portions earn nothing while still costing savings interest, so the savings contribution is slightly negative.
- Castlegate going below the reserve rate is not an occasional edge case under the actual sensible player. It is 29.2% of days, with weak-economy episodes running as long as 73 days when the player's own price prevents competitive recovery.
- The implied danger — parking removing the reason to lend — is not borne out. The spread is real but small; net lending yield is several times larger, and the large idle pile is caused by loan demand running out rather than by reserves being the better asset.

## Castlegate rate recovery

This measurement is for the behavioural recovery rule, not a reopening of the parking decision in the previous section. The pre-change checkout is `703e917`, the head of the idle-deposit measurement branch. PR #129 contains no simulation diff, so that checkout is behaviourally identical to main for this comparison; only the measurement harness's fee telemetry was copied into the baseline checkout, which does not mutate the world. As a check, the rerun baseline reproduced the PR #129 seed data exactly on the overlapping telemetry fields for the sensible-player and minus-0.25% rows.

The matrix uses the same documented sensible player and savings-strategy rows as the idle-deposit study, with current accounts off, on seeds 1-50 and repeated on seeds 51-100. The sensible player pays 2.00% until deposits pass £250k and then pays 1.50%. Terminal means regulator closure plus insolvency administration. The money and account medians keep the frozen closing-day snapshots for closed banks, as before. Savings parking earnings and spreads use surviving midnights 30-120; the earnings figure is the median across seeds of each run's mean daily earnings, while positive-day percentages are pooled across run-days. The recovery clock starts at the first midnight whose economy is no longer soft or slump after a weak-economy midnight carrying a below-normal savings rate; it stops at the first midnight at or above 2.00%. A clock that is still blocked when weakness returns, or when the run ends, is censored. Zero days is possible because the economy transition is processed before that same midnight's review.

### Behaviour measured with the documented sensible player

| measure                                  |                        main 1-50 |                      change 1-50 |                     main 51-100 |                   change 51-100 |
| ---------------------------------------- | -------------------------------: | -------------------------------: | ------------------------------: | ------------------------------: |
| share of days below 2.00%                |                            29.2% |                            26.9% |                           25.0% |                           19.5% |
| depth below 2.00%, mean/median/worst     |                     34/25/100bps |                      33/25/50bps |                     35/25/75bps |                     34/25/50bps |
| longest sub-2.00% run, mean/median/worst |                    29.7/27.5/73d |                    28.0/26.0/73d |                   25.1/10.0/80d |                    18.9/9.5/66d |
| episodes / mean length                   |                       40 / 37.1d |                       45 / 31.9d |                      43 / 30.3d |                      44 / 22.7d |
| raises vs cuts                           |                          3 vs 70 |                         14 vs 65 |                        17 vs 66 |                        22 vs 61 |
| fee raises vs cuts                       |                         166 vs 0 |                       160 vs 109 |                        161 vs 0 |                      141 vs 101 |
| lowest savings / highest fee             |                    100bps / 200p |                    150bps / 150p |                   125bps / 200p |                   150bps / 150p |
| recovery median/worst after weak ends    | never (0 recovered, 36 censored) | 21/45 (9 recovered, 27 censored) | 4/13 (3 recovered, 33 censored) | 2/6 (12 recovered, 21 censored) |
| offers per game, mean/median             |                         1.58/1.0 |                         1.64/2.0 |                        1.84/2.0 |                        1.74/2.0 |
| offer-day share                          |                            20.0% |                            20.2% |                           23.7% |                           23.4% |

The gate itself is exact. Across every measured row and both seed batches on the changed sim — not just the sensible-player rows — the lowest savings rate observed is 1.50% and the highest fee £1.50. Main reaches 1.00% and £2.00 in the sensible-player rows.

The savings-rate improvement is real but smaller than the naive hope, and the table should be read rather than rounded into a victory. In seeds 1-50 the below-2.00% share falls only from 29.2% to 26.9%; in the confirmation batch it falls from 25.0% to 19.5%. Across the hundred seeds the absolute count falls from 2,788 of 10,298 run-days (27.1%) to 2,433 of 10,466 (23.2%). Depth is now capped at 50bps rather than reaching 100bps. Raises are no longer a rounding error — 14 against 65 cuts, then 22 against 61 — but they remain less common than cuts. The fee shows the rule much more clearly: the fee column changes from 166 raises and no cuts to 160 raises and 109 cuts in the first batch, and from 161/no-cuts to 141/101 in the confirmation batch.

The long episodes are mostly not recovery-rule failures. The documented sensible player eventually pays exactly 1.50%, the same as the new two-step gate. Once Castlegate reaches that gate, the player is not winning on price; if the society is still losing savers, the loss is service-led, and the explicit unchanged rule says a service-led loss holds even below normal. In the first batch 27 recovery clocks are censored against 9 completions. Continuous soft or slump weather can also occupy most of the 120-day measurement: seed 7's episode remains 73 days because the economy is weak or service-blocked almost throughout, not because the rate continues below the gate. This is why the worst episode is still 73 days there. The confirmation batch shows the intended shape more clearly: mean longest run 25.1→18.9 days, worst 80→66, and recovery median/worst 2/6 days when recovery completes. The apparent recoveries in main's confirmation row are occasional competitive raises, since the old rule has no recovery branch.

### Bank outcomes and parking rows

| row      | batch         | terminal reg+admin | accounts d30/60/120 |   money d60/120 | savings parking/day | positive days | deposits d120 |
| -------- | ------------- | -----------------: | ------------------- | --------------: | ------------------: | ------------: | ------------: |
| sensdoc  | main 1-50     |          18 (1+17) | 188/224/202         | £31,403/£27,632 |              £11.58 |         77.0% |      £230,422 |
| sensdoc  | change 1-50   |          12 (2+10) | 188/224/224         | £31,017/£26,217 |              £11.55 |         78.7% |      £254,598 |
| sensdoc  | main 51-100   |          15 (1+14) | 184/214/208         | £26,376/£25,259 |              £12.85 |         75.5% |      £241,469 |
| sensdoc  | change 51-100 |          18 (1+17) | 184/216/198         | £26,376/£24,928 |              £10.29 |         73.8% |      £238,459 |
| fixed200 | main 1-50     |            6 (3+3) | 188/252/253         | £29,061/£23,100 |              -£0.02 |          0.0% |      £323,641 |
| fixed200 | change 1-50   |            6 (4+2) | 188/250/254         | £28,613/£23,604 |              -£0.05 |          0.0% |      £339,761 |
| fixed200 | main 51-100   |            6 (3+3) | 184/242/260         | £25,804/£19,189 |              -£0.11 |          0.0% |      £327,093 |
| fixed200 | change 51-100 |            5 (3+2) | 184/239/254         | £26,218/£16,623 |              -£0.13 |          0.0% |      £319,354 |
| minus25  | main 1-50     |          14 (4+10) | 175/236/210         | £30,904/£26,907 |               £9.30 |         96.7% |      £246,985 |
| minus25  | change 1-50   |          13 (2+11) | 176/234/200         | £31,067/£23,246 |               £9.45 |         95.2% |      £238,330 |
| minus25  | main 51-100   |           11 (2+9) | 176/213/225         | £30,058/£27,493 |               £9.26 |         95.0% |      £262,260 |
| minus25  | change 51-100 |          12 (2+10) | 176/217/226         | £30,085/£25,603 |               £8.71 |         95.1% |      £267,779 |
| minus50  | main 1-50     |          26 (2+24) | 160/215/110         | £29,919/£25,753 |              £10.37 |         89.9% |      £130,218 |
| minus50  | change 1-50   |          25 (1+24) | 160/216/115         | £27,648/£23,610 |              £10.20 |         90.8% |      £141,902 |
| minus50  | main 51-100   |          27 (3+24) | 162/196/122         | £29,272/£26,620 |              £12.05 |         89.4% |      £146,856 |
| minus50  | change 51-100 |          22 (2+20) | 162/201/155         | £28,529/£25,114 |              £11.87 |         90.9% |      £169,398 |

For the well-run sensible-player bank, day-30 and day-60 accounts are essentially unchanged. Day-120 accounts move in opposite directions in the two batches (202→224, then 208→198), while day-120 money moves by −5.1% and −1.3% on the batch medians, inside the 10% explanation threshold. Terminal outcomes move from 18 to 12 in the first batch and from 15 to 18 in the confirmation batch; the worst movement is exactly the allowed +3, so no gate retune is triggered.

The fixed-2.00% rows are a control rather than the sensible player. Their confirmation-batch money median falls from £19,189 to £16,623 (−13.4%). This is the expected direction of the behavioural change — a society that returns to 2.00% removes more of the player's free price advantage — but the paired seed medians are zero and the row is noisy, so it is evidence of a distributional shift rather than a clean per-seed cost. The minus rows' money medians move down in all four comparisons while their terminal counts do not deteriorate materially; no row produces a new closure signal.

### Parking spread and the gap to fixed 2.00%

| row     | batch         | spread mean/median | positive-spread days | pile-weighted spread |
| ------- | ------------- | -----------------: | -------------------: | -------------------: |
| minus25 | main 1-50     |       36.4/25.0bps |               100.0% |              39.0bps |
| minus25 | change 1-50   |       34.4/25.0bps |               100.0% |              36.5bps |
| minus25 | main 51-100   |       35.4/25.0bps |               100.0% |              36.3bps |
| minus25 | change 51-100 |       32.2/25.0bps |               100.0% |              32.9bps |
| minus50 | main 1-50     |       57.6/50.0bps |               100.0% |              59.1bps |
| minus50 | change 1-50   |       55.8/50.0bps |               100.0% |              57.3bps |
| minus50 | main 51-100   |       63.1/50.0bps |               100.0% |              65.2bps |
| minus50 | change 51-100 |       58.1/50.0bps |               100.0% |              59.9bps |
| sensdoc | main 1-50     |       40.6/50.0bps |                81.2% |              43.8bps |
| sensdoc | change 1-50   |       41.0/50.0bps |                82.0% |              44.2bps |
| sensdoc | main 51-100   |       39.6/50.0bps |                79.2% |              44.5bps |
| sensdoc | change 51-100 |       39.1/50.0bps |                78.3% |              43.9bps |

| row                    | main 1-50 | change 1-50 | main 51-100 | change 51-100 |
| ---------------------- | --------: | ----------: | ----------: | ------------: |
| sensdoc minus fixed200 |    £4,532 |      £2,613 |      £6,070 |        £8,305 |
| minus25 minus fixed200 |    £3,807 |       -£358 |      £8,304 |        £8,980 |
| minus50 minus fixed200 |    £2,653 |          £5 |      £7,431 |        £8,491 |

The spread is measured only on days with savings money in the unlent pile, as reserve rate minus player savings rate; the pile-weighted column weights each day by that savings pile. It narrows, but modestly: minus-0.25% falls from 39.0bps to 36.5bps and from 36.3bps to 32.9bps; minus-0.50% falls from 59.1bps to 57.3bps and from 65.2bps to 59.9bps. Savings parking earnings in the outcome table do not move consistently because the size and survival of the deposit pile dominate a few basis points of spread.

The day-120 money gaps to the fixed-2.00% row move in both directions. In seeds 1-50 both minus rows' gaps collapse toward zero; in seeds 51-100 they widen. That widening is not evidence of a larger parking spread — the spread table moves the other way — and is mostly relative movement in the fixed-2.00% control's own thin money outcomes. The honest reading is that recovery caps the depth of the cheap-rate episodes but does not remove the deliberate-underpricing spread, exactly as the idle-deposit study predicted a rate-only behavioural fix would not.

### Offer timing

The mechanism is unchanged: an offer is fixed for its fortnight at the then-current base rate plus one point. Because the economy transition and review both happen before offer creation at the same midnight, a new offer on review night uses the post-review base rate; the regression test was made to fail by pricing that forced offer one step higher, reproducing the pre-review price, and it failed with 3.00% rather than the expected 2.75% before the mutation was reverted.

The dedicated random stream is shared, so individual offer timing does shift: the first offer day differs in 39 of 100 seed pairs. The rate per game does not move materially. Across both sensible-player batches the mean is 1.71 offers per game on main and 1.69 on the change; the offer-day share is 21.9% against 21.8%. Medians are 1 and 2 respectively, a distribution wobble rather than a rate change.

### Castlegate loan retention

| batch        | row    | player applications mean | ratio to no-lending main | early/late ratio | share of town loans @60 | move-days | day-120 money | closures+admin |
| ------------ | ------ | -----------------------: | -----------------------: | ---------------- | ----------------------: | --------: | ------------: | -------------: |
| seeds 1-50   | before |                    197.8 |                    0.643 | 0.635/0.653      |                   62.9% |       5.3 |       £26,437 |           8/50 |
| seeds 1-50   | change |                    198.7 |                    0.646 | 0.636/0.659      |                   63.3% |       5.8 |       £25,514 |          10/50 |
| seeds 51-100 | before |                    193.4 |                    0.635 | 0.622/0.654      |                   61.0% |       5.4 |       £25,725 |          10/50 |
| seeds 51-100 | change |                    196.8 |                    0.646 | 0.626/0.675      |                   61.0% |       5.4 |       £23,845 |           6/50 |

The retention result is unchanged. Player applications are 198.7 against 197.8 before (ratio 1.005) in seeds 1-50; the retention ratio to the no-lending main is 0.646 against 0.643. The confirmation batch is 196.8 against 193.4 (ratio 1.017), with the retention ratio at 0.646 against 0.635. Loan move-days wobble upward slightly because savings/fee recovery consumes the shared Castlegate stream differently, but the borrower-facing price path is materially the same. Terminal counts move by +2 in the first batch and −4 in the confirmation batch, within the wider closure evidence rather than a new systematic failure.

### Verdict and tuning

The gate stays at **2 steps**; neither side-effect trigger for trying 1 or 3 fired. The closure target is met exactly at its edge in the confirmation batch (+3) and improves in the first batch (−6), well-run money moves by less than 10% on batch medians, and retention is unchanged. What the measurement does not do is hide the limited savings-rate improvement: the explicit service-led-loss hold means the documented player's 1.50% rate can keep Castlegate parked at the 1.50% gate for as long as the society keeps losing savers. Gate tuning cannot change that interaction — it is the required service-loss rule, not the number of shaved steps — so no further tuning is justified by these measurements.

### Rerunning this measurement

Build the simulation in each checkout first (`pnpm install`, then `pnpm --filter @reserve/sim build`). Money arguments are pence. The measured batch used ten parallel five-seed shards only for wall-clock time; seeds are independent, so the same rows can be rerun serially with `scripts/leanBank.ts`. The common sensible-player settings are `--target-pence 3670000 --careful on --careful-cushion-bps 1500 --current off`.

The sharded form used for each row was:

```sh
node scripts/underwritingMemoryMeasure.ts --repo <checkout> --seeds <1-50|51-100> --parallel 10 --out <output.json> -- \
  --target-pence 3670000 --careful on --careful-cushion-bps 1500 --current off \
  <strategy-args> --label <label>
```

| Row      | `<strategy-args>`                                                  |
| -------- | ------------------------------------------------------------------ |
| sensdoc  | `--savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000` |
| fixed200 | `--savings-rate-bps 200`                                           |
| minus25  | `--savings-strategy minus --savings-margin-bps 25`                 |
| minus50  | `--savings-strategy minus --savings-margin-bps 50`                 |

The retention check used the PR #128 configuration, once per seed batch:

```sh
node scripts/underwritingMemoryMeasure.ts --repo <checkout> --seeds <1-50|51-100> --parallel 10 --out <output.json> -- \
  --target-pence 3670000 --strictness normal --officer-accuracy 50 --label <label>
```

## Resident money: wages, spending, standing orders and reasoned visits

Method: `scripts/leanBank.ts`, seeds 1-100, 120 days, £36,700 with the regulator on. The
sensible player is the documented one: `--careful on --careful-cushion-bps 1500
--savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000`, current accounts both off
and on. `main` rows were measured on a frozen copy of the pre-branch checkout with identical
harness telemetry; the telemetry does not mutate the world. The comparison matrix was first
measured before the insolvency-consistency fix described below; both `new` rows were then
re-measured on the final code and reproduced the survival counts, deposit medians and failure
modes exactly, so the tables below are the original runs except where the fix is the subject.
The £18,950 extra building cost of switching current accounts on (#129) applies to both
generations equally.

### 1. Deposits

Median balances across 100 seeds, in thousands of pounds, as total (savings / current):

| Row      | Day 35         | Day 60          | Day 120         |
| -------- | -------------- | --------------- | --------------- |
| main-off | £232k (232/0)  | £257k (257/0)   | £247k (247/0)   |
| new-off  | £313k (313/0)  | £491k (491/0)   | £582k (582/0)   |
| main-on  | £174k (123/53) | £217k (154/61)  | £199k (134/65)  |
| new-on   | £261k (169/91) | £348k (187/159) | £302k (178/111) |

Deposits move far past the 20% band: day-120 totals are up 136% with current accounts off and
52% with them on. The cause is structural, not a tuning slip. In the old model the random
holder visit withdrew as readily as it deposited, so the town's savings account balances
millimetre-wise random-walked around a near-zero net savings rate. The new town is paid real
wages and spends only a calibrated share of them — 76-96% by personality — so residents
net-save, and most of what they save lands at the two banks. There is no equilibrating
mechanism because there is nothing to equilibrate against: wages arrive from outside the
model and spending leaves it, exactly as the brief specifies. Savings growth is what a town
that spends less than it earns honestly looks like; the old near-zero rate was the artifact.
Whether that is right: the direction is right, and the size is a calibration consequence the
brief's no-rate-tuning rule leaves standing. The leak that does exist — spending — is
proportionally larger with current accounts on (card spending drains balances without a
visit), which is why the on-row grows much more slowly than the off-row.

### 2. Counter visits

Median visits per day in a 15-day window around each day, and per £100,000 of deposits at
day 60:

| Row      | day 35 | day 60 | day 120 | per £100k, day 60 |
| -------- | ------ | ------ | ------- | ----------------- |
| main-off | 49.6   | 55.8   | 49.8    | 21.6              |
| new-off  | 13.4   | 14.2   | 5.9     | 2.9               |
| main-on  | 78.4   | 94.9   | 87.3    | 44.5              |
| new-on   | 53.7   | 68.4   | 63.8    | 18.2              |

Per deposit pound the fall is large everywhere: down 87% with current accounts off and 59%
with them on — against a deposit base that nearly doubled, so absolute traffic falls too.
The split per day around day 60 tells the mechanism:

- main-off: holder 42.0, joiner 5.4, leaver 5.3, loan 1.4
- new-off: joiner 8.9, leaver 1.8, loan 1.5, savings-withdrawal 1.5, part-move 0.5
- main-on: holder 69.5, joiner 12.9, leaver 10.5, loan 0.6
- new-on: cash-draw 24.9, cash-payin 19.0, joiner 13.2, leaver 8.5, loan 0.8, savings-withdrawal 0.6

The random holder visit — 40 to 70 visits a day of noise — is gone. What remains is either a
life event (joining, leaving, borrowing, moving savings) or a cash errand with a reason:
wages that arrived as cash being paid in, or cash being drawn for the cash share of spending.
The remaining volume is the cash economy the brief asked to keep, and it scales with real
cash need rather than with the size of the deposit book.

### 3. The deposit side against the tellers — the design target

Using the #129 per-product split (positive figures are earnings): median daily reserve
earnings of each product's unlent share net of its cost, plus current-account fees, against
median daily teller wages (£80 per teller, one teller at the median in every row):

| Row      | window     | savings carry | current carry | current fees | deposit side | teller wages |
| -------- | ---------- | ------------- | ------------- | ------------ | ------------ | ------------ |
| main-off | around 60  | +£12.2        | —             | —            | +£12.2       | £80          |
| main-off | around 120 | +£21.6        | —             | —            | +£21.6       | £80          |
| main-on  | around 60  | -£1.4         | +£26.7        | +£13.7       | +£39.0       | £80          |
| main-on  | around 120 | +£8.3         | +£33.0        | +£13.8       | +£55.1       | £80          |
| new-off  | around 60  | +£53.1        | —             | —            | +£53.1       | £80          |
| new-off  | around 120 | +£73.8        | —             | —            | +£73.8       | £80          |
| new-on   | around 60  | +£24.4        | +£64.9        | +£19.4       | +£108.7      | £80          |
| new-on   | around 120 | +£35.9        | +£75.4        | +£20.4       | +£131.7      | £80          |

In the old model the deposit side never paid for even the one teller serving it: £12-£55 a
day against £80 of wages, before counting delivery fees. In the new model it covers the
teller roughly one-and-a-half times over with current accounts on, and nearly covers one
even with them off. The target — deposits roughly pay for the tellers they need — is met,
and it is met for the reason the design intended: deposits are bigger because they are real
savings, and current-account float costs nothing while earning the reserve rate. Two honest
caveats. First, part of the gain is simply scale: deposits double, and the earnings scale
with them. Second, the split is a funding-side calculation — it does not count the delivery
fees or the staff time the extra cash errands cost, which is what the next measure is for.

### 4. Cash

Median daily cash over the counter in the day 31-120 window, and the standing cash rule in
a five-seed probe (the harness records no order telemetry; orders are counted from the
ledger):

| Row      | paid in/day | paid out/day | standing-rule orders per run |
| -------- | ----------- | ------------ | ---------------------------- |
| main-off | £9,091      | £9,002       | 1-10 (median 7)              |
| new-off  | £5,223      | £3,574       | 6-14 (median 10)             |
| main-on  | £8,400      | £8,033       | 1-6 (median 4)               |
| new-on   | £6,653      | £8,639       | 0-12 (median 3)              |

Cash still matters — arguably more honestly. Withdrawal refusals, which happened in 28 of
100 main-on seeds, happen in 91 of 100 new-on seeds, because withdrawal amounts are now real
balances rather than small random noise; the vault, the drawers and the ordering rule are
the constraint on real money. The standing rule keeps ordering: every probed new-off seed
ordered repeatedly, and new-on seeds order when their thinner cash buffers demand it.
Withdrawal notices and daily-limit refusals never fire in any row of either generation —
but that is a property of the documented sensible player, who never enables the optional
notice threshold or daily limit, not of the machinery: the notice and limit tests in
`tests/withdrawalHistory.test.ts` exercise both paths against the new visit types directly.

### 5. Lending

| Row      | loans made | loan interest/run | write-offs/run | loans outstanding day 120 |
| -------- | ---------- | ----------------- | -------------- | ------------------------- |
| main-off | 170        | £43,298           | £26,299        | £138k                     |
| new-off  | 184        | £47,029           | £27,854        | £152k                     |
| main-on  | 91         | £21,189           | £10,520        | £40k                      |
| new-on   | 90         | £24,571           | £14,085        | £68k                      |

Lending stays where it was, as it should — nothing in the feature touches credit. The new
repayment plumbing, per median 120-day new-on run: £6,072 of repayments collected directly
from current accounts, against 90 counted shortfalls totalling £15,556 that arrived from
outside instead because the account could not cover them — borrowers keep their accounts
nearly empty between paydays, which is what the spending calibration implies, so most
repayment value still arrives as outside money. Castlegate's borrowers at your bank repay
the society the same way: £10,688 left the bank across the median run, with 20 shortfalls.
A repayment never fails silently in either direction — the loan progresses regardless, and
the shortfall is counted.

### 6. Rate sensitivity

The seven #129 strategy rows, 100 seeds each, run on the new sim with current accounts off
(the primary #129 configuration). Median deposits:

| Strategy         | day 60 | day 120 | endings/100 |
| ---------------- | ------ | ------- | ----------- |
| fixed 2.00%      | £491k  | £582k   | 7           |
| match Castlegate | £566k  | £629k   | 7           |
| minus 0.25%      | £523k  | £606k   | 1           |
| minus 0.50%      | £452k  | £580k   | 1           |
| minus 0.75%      | £376k  | £478k   | 35          |
| fixed 1.50%      | £448k  | £576k   | 8           |
| fixed 1.00%      | £339k  | £566k   | 19          |

Underpricing still costs deposits, monotonically and at every horizon: the match ladder
falls £566k → £523k → £452k → £376k at day 60 as the margin widens from parity to 0.75%
below Castlegate, and the fixed ladder falls £491k → £448k → £339k across 2.00% → 1.50% →
1.00%. The mechanism is the standing-order rate factor — a worse rate leaks part of each
payday sweep to savings held elsewhere — exactly the price sensitivity the brief asked the
orders to carry. Two honest observations. First, the ladders compress by day 120 (the
fixed-rate rows converge toward £566-582k): the rate factor is floored at 0.2, so even an
expensive book keeps growing once the town's net saving dominates, and the spread difference
shows in survival instead — minus-0.75% kills 35 banks in 100 and fixed-1.00% kills 19,
mostly as profitability deaths, where the competitive rows lose 1-8. Second, match beats
fixed 2.00% outright here because Castlegate's own rate drifts above its base in some seeds
and matching captures that; nothing in the feature changed the society's pricing.

### 7. Shocks

The forced-shock measurement follows #112 exactly: 100 seeds, current accounts on, a forced
trades-and-works shock at day 30 against the zeroed no-shock counterfactual (the control row
carries `rumourNightlyChance=0, unannouncedShockNightlyChance=0` and is bit-identical to a
game where the machinery does not fire). Median day-120 money falls from £12,627 to £9,409 —
a cost of **25.5%** of the no-shock median, against #112's measured 13.5-26.5%. Endings move
from 45/100 to 46/100 (+1). The shock now also cuts the hit group's pay by 30% — less pay
means smaller standing orders, less spending and less saving — and the combined effect lands
at the top of, but inside, the range the old mechanism produced on its own; it does not
double. The honest caveat: this configuration's high baseline failure rate (45%) makes the
medians small and the ratio noisy; the same measurement on the current-off rows was not
run — the budget went to the strategy matrix instead.

### 8. Survival

| Row      | regulator closures | administrations | survived of 100 |
| -------- | ------------------ | --------------- | --------------- |
| main-off | 3                  | 27              | 70              |
| new-off  | 4                  | 3               | 93              |
| main-on  | 29                 | 5               | 66              |
| new-on   | 20                 | 31              | 49              |

The current-off rows improve sharply — bigger deposits mean more spread income. The
current-on rows worsen: 51 failures against 34. The failure mode changes rather than merely
the count, and the change is diagnostic. In main-on the failures are profitability deaths —
median closure day 93, only 5 of 34 preceded by an insolvency warning, 9 involving a run.
In new-on they are liquidity deaths: median administration day 61, 32 of 51 preceded by a
warning, 36 involving a run. Money at the median surviving seed is actually higher than in
main-on (£10,186 against £2,824 at day 120 across all seeds). The banks that die are not
unprofitable — they are profitable banks with a doubled deposit base whose cash logistics
cannot survive a run on real withdrawal amounts. The sensible player's fixed cash policy
(vault bands of £3,000-£6,000) was calibrated for a world where withdrawals were small and
random; nothing in the harness adapts it to the new balance sheet. Part of the survival gap
is therefore a harness limitation rather than a sim defect — but part is real: a run on
real savings is simply deeper than a run on random noise, and that is a true property of
the feature, reported rather than tuned away.

### 9. Cost

| Row      | step ms/day | save day 9 | save day 60 |
| -------- | ----------- | ---------- | ----------- |
| main-off | 269         | 751 KiB    | 1,017 KiB   |
| new-off  | 105         | 747 KiB    | 1,090 KiB   |
| main-on  | 518         | 780 KiB    | 1,022 KiB   |
| new-on   | 359         | 785 KiB    | 1,075 KiB   |

Step time falls substantially — 61% with current accounts off, 31% with them on — because
the sim no longer walks 40-70 random holder customers through the branch every day. The
midnight money arithmetic is cheap next to customer pathing. Saves grow about 5% at day 60
(1,022 to 1,075 KiB with current accounts on): the per-resident money state is small next
to the register itself, and pay schedules are derived from the resident and the calendar
rather than stored.

### The insolvency-consistency fix this measurement forced

The measurement's most important output was not a number. Recalibrating the bank-run chain
test exposed a zombie-bank loophole: once unpaid staff had all quit, a cashless bank had no
wages to miss and no counter services to fail, so the insolvency warning lifted itself and
the bank limped on. Withdrawal attempts then failed at spawn — before ever reaching a
counter — and crucially did not count as missed withdrawals, so the two clear midnights
arrived even though the bank could not pay anyone. The fix makes a withdrawal or closure
visit that fails before service count as a missed withdrawal whenever the bank's total cash
is below the withdrawal amount — the same standard the counter itself applies — while door,
logistics and wrong-place-cash failures stay out of it. `tests/insolvency.test.ts` pins the
case and was red-verified against the revert; `tests/bankRunChain.test.ts` passes 3/3 with
its original calibration. The harness rows were re-measured afterwards and are bit-for-bit
unchanged on survival and deposits, because well-run harness banks never enter the zombie
state.

## Follow-up: repayment budgeting, saving pay-ins, drop-ins and the careful player

Method: same harness and flags as the section above, seeds 1-100, 120 days, three frozen code
states — `main` (pre-#134), `#134` (the branch as first measured), and `follow-up` (the final
branch code). Two players: the documented sensible player, and the careful-cash player, who
adds exactly what a careful human does with the game's own tools — withdrawal notices on at
the threshold the Bank panel suggests, and the standing cash rule's band set from the busy-day
withdrawal figure the same panel shows (minimum one busy day, maximum twice that, £500 steps,
never below £3,000-£6,000, never more than the vault holds), both re-read weekly. Neither
player hires extra tellers in the main rows; the staffed variants are called out where they
matter. All follow-up rows were measured on the final code including the repayment-reserve
fix described below; the `#134` and `main` rows are unaffected by that fix by construction.

### Survival — the careful player answers the brief's question

Survivors of 100 seeds at day 120 (regulator closure or administration ends the run):

| State                          | sensible off | sensible on | careful off | careful on |
| ------------------------------ | ------------ | ----------- | ----------- | ---------- |
| main                           | 70           | 66          | 80          | 64         |
| #134                           | 93           | 49          | 98          | 76         |
| follow-up                      | 47           | 49          | 75          | 81         |
| follow-up, staffed for traffic | —            | —           | 95          | 50         |

The careful-cash player survives big withdrawals about as often after the follow-up as the
careful player did before #134 — 75 against 80 with current accounts off, and 81 against 64
with them on — and median refused withdrawals are zero
in every careful row: the notices-plus-adaptive-band policy handles the cash side of big
withdrawals completely. The failures that remain are not liquidity failures. In the
current-off row all 25 are run-driven administrations; the trigger chain is visible in the
telemetry: service-driven leavers average 98 per run against 5 in the #134 row, because the
restored counter traffic queues at the measurement player's single teller, leavers close
accounts, a visible closing queue costs trust nightly, and the worry-spiral does the rest.
That is the sim working as designed — a busier bank needs more counter staff — amplified by
the measurement player's refusal to hire. The staffed variant of the same player (one teller
per 30 visitors a day, up to the branch's counters) is the control, and it settles the
question in both directions. With current accounts off, staffing for the traffic turns 75
survivors into **95** — service-driven leavers collapse from a mean 98 per run to 8, the
runs vanish entirely (40 affected runs to 0), and survival comes out ahead of the pre-#134
careful rate of 80: the restorations are not inherently deadly, they simply require the
counter staff the traffic warrants, exactly as a real bank's would. With current accounts on,
the same control cuts survival from 81 to **50** — because the traffic's teller cost at that
volume (~2.5 tellers, ~£200 a day) exceeds what the deposit side earns at this scale, and the
extra wages bleed reserves to zero. Both halves are the design-target miss made flesh, and
they frame the player's real trade-off honestly: understaffing costs trust and accounts,
staffing costs money the deposits do not yet cover.

Two honest warnings accompany the table. First, the sensible-off collapse (93 to 47) is real
and expected: everyday cash demand in the follow-up world exceeds the default £3,000-£6,000
vault band on busy days, so a player who never touches the cash policy eats constant small
refusals. Whether the default band should scale with the town is a design question, flagged
rather than answered here. Second, the careful-on rows in both #134 and follow-up show a
cluster of closures without runs or warnings (17-19 per row). These are not a mystery and
not a regression: the failed banks reach zero reserves with deposit-side earnings positive
but far too small to cover teller wages, loan-officer wages and the write-off rate — silent
profitability death, concentrated in the current-on configuration in every code state
(main-on shows it even more strongly, 36 closures). The follow-up slightly _reduces_ it
against both predecessors. It is the expected consequence of the deposit-side gap measured
below: at this scale the bank's earnings do not cover its cost base, and only careful players
who watch the money survive.

### Big withdrawals, refusals and notices

Median per run over 120 days. Big withdrawals are counter withdrawals of £1,000 or more;
booked means the withdrawal was deferred under a notice period:

| Row                    | big withdrawals | refused | booked under notice |
| ---------------------- | --------------- | ------- | ------------------- |
| main careful off       | 310             | 0       | 51                  |
| #134 careful off       | 150             | 0       | 16                  |
| follow-up careful off  | 350             | 0       | 28                  |
| follow-up careful on   | 388             | 0       | 28                  |
| follow-up sensible off | 1,301           | 354     | 0                   |

Big withdrawals are more than twice as frequent in the follow-up as in #134 — savings
balances are real and growing, so the same rules produce larger and more frequent events.
The careful player refuses none of them; most are simply paid, because they are smaller than
the notice threshold or because the band already holds the cash. The sensible player's
1,301 median count is inflated by churn (its banks fail and restart depositor trust cycles),
but its 354 refusals are the direct measure of what happens without notices or an adaptive
band. The careful-off notice count (28 of 350) looks small and is correct: the threshold
sits at the 90th-percentile balance, so only genuinely large withdrawals are ever deferred,
and most big withdrawals are big without being exceptional.

### The deposit side against the tellers the traffic needs

Same method as section 3 above (earnings positive), but the brief's harder question: not one
teller at the median, but the tellers the restored traffic actually needs, at the harness's
one-teller-per-30-visitors staffing rule and £80 a day each. Survivors-only medians:

| Row           | window     | deposit-side earnings | traffic/day | tellers needed | teller wages |
| ------------- | ---------- | --------------------- | ----------- | -------------- | ------------ |
| follow-up off | around 60  | +£40                  | 35          | ~1.2           | £94          |
| follow-up off | around 120 | +£69                  | 37          | ~1.2           | £98          |
| follow-up on  | around 60  | +£85                  | 75          | ~2.5           | £201         |
| follow-up on  | around 120 | +£102                 | 71          | ~2.4           | £188         |

Honest negative result: the design target is missed by roughly a factor of two at this
scale. Errand traffic is exactly what the brief asked for — passbook pay-ins, drop-ins,
balance checks — and it costs teller time while moving little money; the deposit side, even
growing, does not yet pay for the counter it creates. The trend is upward (earnings roughly
double from day 60 to day 120 while traffic is flat), so a longer horizon narrows the gap,
but at day 120 a well-run bank's deposits pay for about half of the counter the traffic
needs. This is reported, not tuned away: the drop-in rates and pay-in sizes are already
modest, and the alternative — making small errands free of teller time — is a design
decision for a future brief. Note the yardstick is strict: lending income funded by these
deposits is counted on the loan side, not here.

### Loan book stability

Median at day 120, sensible player with current accounts on:

| State     | deposits | loans outstanding | write-offs (120d) |
| --------- | -------- | ----------------- | ----------------- |
| main      | £198,609 | £40,388           | £10,203           |
| #134      | £302,241 | £68,278           | £12,207           |
| follow-up | £269,448 | £75,160           | £11,918           |

Loan demand and write-offs are where they were — the follow-up does not move them. Deposits
in the follow-up sit slightly below #134's level for the same reason the leaver count is
high: service-attrition churn at a single-teller counter costs accounts.

### Counter traffic — restoration confirmed

Median visitors per day in a ±7-day window, sensible player, current accounts off:

| State     | day 35 | day 60 | day 120 |
| --------- | ------ | ------ | ------- |
| main      | 49.6   | 55.8   | 49.8    |
| #134      | 13.4   | 14.2   | 5.9     |
| follow-up | 27.6   | 36.6   | 35.8    |

Traffic no longer decays to nothing: the follow-up roughly triples the #134 figures and holds
them to day 120. It does not reach main's density — main's traffic was random holder visits
with no economic meaning, and the follow-up's traffic is errand-driven and therefore spiky
(payday mornings dominate). With current accounts on, the follow-up is busier than main ever
was (59-75/day), because cash-draws for weekly spending join the mix. The day-60 composition
in the off row: leavers 58%, saving pay-ins 17%, joiners 9%, balance-checks 6%, drop-in
pay-ins 6%, loans 2%, savings withdrawals 1.5%. The leaver share is the service-attrition
churn described above, not a separate problem.

### Repayment shortfalls — the honest negative result

The repayment-budgeting fix is correct, tested, and worth keeping, but it does not make
shortfalls rare, and the reason is structural rather than a budgeting defect. A scan of 64
loans in one seed found the median repayment obligation is 202% of the borrower's income
(minimum 42%, maximum 959%; one loan in 64 at or below 50%). Loan proceeds are credited to
the borrower and spent the same day, so principal never provides repayment liquidity; the
loan book as sized cannot be repaid from income no matter how carefully borrowers budget.
Measured over 120 days with current accounts on, the follow-up row shows a median of 66
shortfall events (of a median 156 repayment obligations due) worth £11,563, against 90 events
worth £15,556 in #134 — the improvement comes from the budgeting, but the floor is the loan
book. Making shortfalls rare means revisiting loan sizing or proceeds-spending, which is
calibration the brief put out of scope; the evidence is recorded here for that future work.

What the fix does do: borrowers now protect the repayments remaining until their next payday,
not just tonight's, before spending or drawing cash. The regression test steps a borrower
across a fortnight and asserts the account never empties ahead of schedule; it was
red-verified by mutation (the mutated failure reads `expected 1995 to be +0`). Behavioural
honesty matters independently of the aggregate outcome — a borrower who cannot afford the
loan should run out of money, but a borrower who can afford it should not default mid-period
because they spent tonight's repayment on Tuesday.

### New visit traffic — sizes and rates

Cash-saver pay-ins land on payday or one of the two days after, on a stable per-resident
offset so the whole town does not queue on the same Friday. They are sized from the cash
saving plan — spare income after period outgoings, scaled by the personality's saving share
and the rate appeal, times the livelihood's cash-pay share — and that cash portion is
deliberately excluded from standing orders so the counter sees it. Drop-ins are a 1-in-40 daily chance per saver (a resident with a savings account), split evenly between a small cash pay-in
(£5-£50 in whole pounds) and a balance check; measured in the sensible-off row, a median
run sees 326 drop-in pay-ins and 308 balance checks per 120 days. Chosen values are
deliberately modest: the restoration target was everyday busyness, and the measurement shows
the errand mix above — drop-ins are texture, not the dominant flow.

### Rerunning this measurement

Seeds are independent, so these serial seeds-1-100 commands produce the same run data as the
ten parallel ten-seed shards actually used (the sharding is wall-clock only). For the
follow-up state, run in this tree; for the `#134` and `main` states, run in a worktree or
clone of those commits — the harness flags exist in all three:

```
# follow-up careful-cash row, current accounts on:
node scripts/leanBank.ts --seeds 1-100 --label fu-care-on --json   --target-pence 3670000 --careful on --careful-cushion-bps 1500   --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000   --careful-cash on --current on > row.json

# the staffed variant adds: --tellers-by-traffic on
# sensible-player rows drop: --careful-cash on
# current-off rows drop: --current on
```

Row names: `<state>-<player>-<current>` for states `mainfz`, `pr134`, `fu`, players `sens`,
`care`, current `off`/`on`; `fu-staffed-*` for the staffed variants. The frozen copies of
each state's scripts and built sim used for the measurement live under the gitignored
`.artifacts/`; rebuilding the working tree does not disturb a measurement in flight.

## Cash rule keeps up: the auto band measured against careful hands

Method: same harness, seeds 1-100, 120 days, current accounts off and on, on the frozen
branch code. Five cash-management rows per the brief: sensible manual (fixed £3,000-£6,000
band, no notices — the pre-change harness player, rerun as a sanity check), sensible auto
(the new default, harness sends no cash commands at all), sensible auto band only (auto
band, notices disabled), careful (a human applying the same formula by hand weekly, now
calling the shared `autoCashBandPence`), and untouched (rule and notices off entirely — a
brand-new game as it was before this change, where the player never opens the cash rule).

### The measurement

Survivors of 100; median refused withdrawals per run; median big withdrawals booked under
notice per run; median band (minimum/maximum) at days 60 and 120; median idle vault cash
over days 101-120 and what it would earn per day in reserves; median transit fees per day;
median shipments per run; median lending book and money at day 120:

| Row           | survivors | refused | booked | band 60 £k | band 120 £k | idle £k | forgone £/d | fees £/d | ships | loans 120 £k | money 120 £k |
| ------------- | --------- | ------- | ------ | ---------- | ----------- | ------- | ----------- | -------- | ----- | ------------ | ------------ |
| manual-off    | 47        | 354     | 0      | 3.0/6.0    | 3.0/6.0     | 1.4     | 0.99        | 27.75    | 70    | 121          | 30           |
| manual-on     | 47        | 16      | 0      | 3.0/6.0    | 3.0/6.0     | 11.5    | 8.23        | 26.36    | 53    | 75           | 11           |
| auto-off      | 74        | 0       | 28     | 7.0/14.0   | 9.8/19.5    | 19.5    | 13.95       | 22.25    | 66    | 132          | 31           |
| auto-on       | 74        | 0       | 27     | 11.0/22.0  | 13.8/27.5   | 25.1    | 17.92       | 16.00    | 36    | 89           | 12           |
| bandonly-off  | 63        | 4       | 0      | 7.0/14.0   | 10.5/21.0   | 17.7    | 12.62       | 22.06    | 65    | 124          | 31           |
| bandonly-on   | 77        | 0       | 0      | 11.5/23.0  | 13.0/26.0   | 24.9    | 17.80       | 16.25    | 36    | 87           | 12           |
| careful-off   | 74        | 0       | 28     | 7.0/14.0   | 9.5/19.0    | 19.3    | 13.80       | 22.00    | 66    | 136          | 32           |
| careful-on    | 81        | 0       | 28     | 10.5/21.0  | 12.5/25.0   | 25.1    | 17.92       | 15.25    | 35    | 84           | 11           |
| untouched-off | 97        | 786     | 0      | 3.0/6.0    | 3.0/6.0     | 0.2     | 0.12        | 0.00     | 0     | 124          | 27           |
| untouched-on  | 83        | 1155    | 0      | 3.0/6.0    | 3.0/6.0     | 0.1     | 0.09        | 0.00     | 0     | 76           | 10           |

(The manual-off refusal count reproducing the brief's expected 354 exactly is the sanity
check that the harness measures what it measured before.)

### Targets — both met

1. **Sensible auto within 10 survivors of careful in both states.** Off: 74 against 74.
   On: 74 against 81, a gap of 7. Met in both states. Per the brief's framing, absolute
   survival is not the judge here — the failures that remain in the current-on rows are
   the teller-cost and profitability deaths documented in the follow-up section, not cash
   failures: median refused withdrawals are zero.
2. **Median refused withdrawals under 10, against 354 for sensible manual.** Auto rows
   show **zero** median refusals in both states, matching careful exactly. What remains
   is the tail, and it is worth stating precisely: in the current-off rows 38 of 100 auto
   runs refuse at least one withdrawal and the mean is 50 — but careful-off shows the same
   tail (40 runs, mean 51), and the maxima match (280). The tail is the signature of runs
   already in progress — a dying bank refuses masses of withdrawals whatever its cash
   policy, because the policy cannot order cash with money the bank no longer has. It is
   not a cash-management failure the auto rule could prevent, and the identical careful
   numbers are the control that proves it. In the current-on rows the tail nearly vanishes
   (9 auto runs, mean 3). The brief's question was whether refusals remain a
   cash-management failure for a player who never thinks about cash; at median zero in
   both states, they do not.

The untouched rows are the control that makes the change's value visible. A bank that
never touches cash survives more often (97 off, 83 on) — but it does so by refusing a
median **786** withdrawals per run with current accounts off and **1,155** with them on,
because refusals only count as missed withdrawals (and therefore run triggers) when the
bank's total cash cannot cover them, and a reserve-rich bank with an empty vault never
triggers the run it deserves. Its customers are simply turned away at the counter for a
hundred days. That is the slow failure the brief describes, measured: the old untouched
game did not close, it just never worked. The auto rows trade some of that hollow survival
for a bank that actually serves its town.

### Does the band need the notices? Yes in one state, nearly not in the other

With current accounts **off**, the band alone is not enough: bandonly-off refuses a median
4 withdrawals per run and loses 11 survivors against auto-off (63 against 74), because a
single withdrawal bigger than any of the last seven days cannot be foreseen by any band —
exactly the brief's reasoning. With current accounts **on**, the everyday traffic is
smaller and the band covers it nearly always: bandonly-on matches auto-on on refusals
(zero) and survives fractionally better (77 against 74, within noise). The notices are
what close the big-withdrawal hole, and they cost nothing measurable when they are not
needed — so both stay on.

### Does deferring a big withdrawal by a day cost anything? No

In the existing mechanics a booked withdrawal is explicitly not a refusal: the customer
is served, the town sees an orderly bank, no trust moves and no leaver driver is tied to
booking — zero by construction. The measurements corroborate the construction: service-
driven leavers are statistically identical between bandonly-off (median 100 per run) and
auto-off (96), so adding the notice deferral on top of the band costs no attrition at all,
while eliminating the last cash refusals. Meanwhile the worry-leaver collapse shows what
the change is really worth: manual-off loses a median 148 customers to worry across a run;
auto-off loses 5.

### The price of safety, honestly

Auto is safe, not optimal. It holds more idle vault cash than the fixed manual band in the
current-off state — a median £19,500 against £1,400 over days 101-120, at a forgone-reserve-
interest cost of about £14 a day against £1 — because the band is sized for the busiest
recent day, not the average one. In the current-on state the gap against manual narrows
(£25,100 against £11,500, about £18 against £8 a day) because the manual band is already
holding more. Transit costs go the other way: auto ships no more often than manual in the
off state (66 against 70 shipments a run) and pays materially less in fees in the on state
(£16 a day against £26), because the wider band means fewer emergency corrections. Net,
the auto bank ends day 120 with the same money as the careful one (£31-32k off, £11-12k
on — medians across all runs including failures) and a lending book at least as large:
the safety is bought with idle cash, not with the business.

Rerun: `scripts/leanBank.ts` with `--cash auto|auto-band|manual|off` and `--current on|off`,
seeds 1-100, plus `scripts/carefulCash.ts` for the careful rows; the shard runner shape is
the same as the follow-up section above.

## One clock: a measurement study

This section answers the one-clock brief: what happens if interest runs on the
real 365-day year, loans run for months and are sized to income, while the
shipped game stays exactly as it is. The prototype sim lives on the
[`one-clock-prototype`](https://github.com/Alby2007/reserve/tree/one-clock-prototype) branch (never to merge), switched on by a flag that
is off by default; nothing in this section changes how the game plays. The
measurement harness gained `--horizon-days` and an extended sample-day grid —
sim-agnostic changes that land in this PR — plus `--one-clock` and lever flags
that exist only on the prototype branch, where the rerun commands below are
meant to be executed.

### 1. What the 28-day year touches

**Per-year rates that must change.** All of these price interest through
`INTEREST_DENOMINATOR = 10_000 x DAYS_PER_YEAR` (280,000) and would silently
become thirteen times cheaper or dearer in real terms if the year length moved
without them:

- Savings interest accrual (`banking.ts`) — savings rate bps per annum.
- Reserve interest accrual (`banking.ts`) — the central bank's 200 bps.
- Emergency borrowing interest (`banking.ts`) — reserve rate plus 600 bps
  penalty. The player-facing text ("for 14 days at a time ... 6 points above
  the reserve rate", `bankPanelModel.ts`) quotes the term and the margin but
  never the year length, so text survives; the economics do not.
- Loan interest accrual (`loans.ts`) — the core of the study.
- The Castlegate mirror arithmetic: `rivalLoanDailyInterestPence` (`wages.ts`)
  and the repayment affordability budgeting in `dailyRepaymentsByBorrower`
  (`wages.ts`), which estimate a day's interest per loan.
- Deposit carry and idle-cash figures: `dailyCarryPence` and the unlent-deposit
  storage split (`depositSelectors.ts`), plus the panel's daily cost display
  (`bankPanelModel.ts`, "what idle vault cash costs per day").
- Castlegate's advertised rates are annual rates by construction — the numbers
  themselves (550-1150 bps) need no rescaling, but their _meaning_ changes with
  the year, and the competitive balance against the player's rates must be
  re-judged, not recomputed.
- The interest-remainder validation in `serialization.ts` bounds remainders by
  the denominator and must follow it.

**Durations that are already real days and can stay** — checked one by one;
these pace real-world relationships rather than interest-time:

- Regulator notice periods (`REGULATOR_NOTICE_DAYS` 14,
  `REGULATOR_REPEAT_NOTICE_WINDOW_DAYS` 14, `REGULATOR_REPEAT_NOTICE_DAYS` 7).
- The emergency loan term (14 days) and call window (3 days) — real emergency
  lending is overnight-to-weeks, so these read as real already.
- Borrower cooling-off periods: repayment 90 days, defaulter 730 days, rate
  refusal 14 days, and the high-risk memory window of 90 days.
- Recovery delay (7-42 days).
- Insolvency warning (5 days) and staff quit-after-unpaid (3 days).
- Staff candidate expiry and refill jitter (2-8 days).
- Livelihood shock duration (28 days) — ambiguous at first glance but reads as
  a month of hardship in real terms; a year-long pay shock would be
  catastrophic by any real-world standard.
- Resident pay cadence itself (weekly Friday / monthly month-end), pay
  wobble, spending and everything in `wages.ts` — the real calendar since
  #134, marked deliberate by `WAGE_CALENDAR_IS_NOT_THE_INTEREST_YEAR`.

**Durations that are compressed and must change.**

- Loan terms: `LOAN_TERM_CHOICES_DAYS = [28, 56, 84]` — one, two and three
  interest-years compressed into days. The whole point of the study.
- Daily principal repayment (`amount / termDays` per night in
  `processLoansMidnight` and its Castlegate mirror) — compressed because the
  terms are. Monthly instalments replace it in the prototype.
- Castlegate's seasonal review: `RIVAL_RULES.reviewPeriodDays = 7`, documented
  in the constants as "one game season" — a quarter of the compressed year.
  A real building society reprices quarterly at fastest; on a real clock this
  is a compressed duration and must stretch (the prototype leaves it at 7 for
  measurement continuity and says so).
- Underwriting memory window (90 days) is borderline: as a real duration it
  is three months of memory, plausible; as compressed design it was three-plus
  interest-years. Classified real, flagged for the build brief to confirm.

**Default chances.** `LOAN_DEFAULT_CHANCE_LOW/MEDIUM/HIGH` (2%, 6%, 18%) are
per-loan _lifetime_ probabilities, not per-night or per-year: each loan draws
one uniform trouble day within its term plus possible shock-driven extra
checks, and the stress test fires once per trouble day. If terms become 12-36
months with the values unchanged, lifetime default probability per loan stays
fixed while the exposure window stretches 6-13x, so annual write-off frequency
per book mechanically falls by the same factor — an artefact, not a realism
win. The prototype scales lifetime chance by term/24 (12 months halves the
base, 36 months takes 1.5x), keeping the 24-month choice neutral: crude,
linear, slightly conservative for longer terms, and documented as a choice
the build brief must revisit with proper hazard data.

**Hard-coded 28s in tests and scripts.**

- `scripts/stress.ts` line 31: its own copy `INTEREST_DENOMINATOR = 10_000 * 28`.
- `scripts/idleSplit.ts` imports `DAYS_PER_YEAR` for the carry split.
- `tests/idleDepositSplit.test.ts` and `tests/wagesAndSpending.test.ts` use
  `DAYS_PER_YEAR` in expectation arithmetic — correct usage that follows the
  constant, but any change must re-derive the pinned expectations.
- The idle-deposit study's replay tooling (`scripts/economyReplay*.ts` family)
  reproduces interest arithmetic per the findings of #129 and would need the
  same denominator audit.

### 2. Do loan sizes fit incomes?

Measured with `scripts/incomeAndAffordability.ts` over the town register as it
stands (seeds 1-10, no stepping; the register has 2,000 residents per town, of
whom about 301 would ever borrow — roughly 15% in every livelihood group).

**Annual pay by livelihood** (at each resident's own means; spread across
residents):

| livelihood       | residents | mean annual | median  | p10     | p90     |
| ---------------- | --------- | ----------- | ------- | ------- | ------- |
| trades-and-works | 900       | £22,352     | £22,447 | £18,388 | £26,087 |
| public-jobs      | 303       | £22,835     | £22,890 | £18,803 | £26,649 |
| farming          | 297       | £20,424     | £20,484 | £16,921 | £23,867 |
| shops-and-market | 500       | £18,706     | £18,793 | £15,426 | £21,816 |

The means match the brief's reference arithmetic almost exactly
(£22.4k/£22.8k/£20.4k/£18.7k). The spread is narrow by construction: pay is
livelihood base times (0.75 + 0.5 x means), so p10/p90 sit about ±17% around
the median in every group.

**Comparison with published UK earnings.** Against ONS ASHE 2024 (Annual
Survey of Hours and Earnings, April 2024, provisional): UK median full-time
gross annual pay £37,430 (£728/week); the South West — the region chosen, as
Ashcombe reads as a small west-country market town — median workplace-based
full-time weekly pay £689.9, roughly £35,900/year gross. Net of income tax and
employee National Insurance at 2024 rates the UK median is about £30,000 and
the South West median about £29,000 take-home. Ashcombe's pay figures are
take-home (residents live on them directly), so the comparison is net-to-net:
the town's livelihoods at £18.7k-£22.8k mean sit 20-35% below the regional
full-time median. That is plausible-to-low for a small market town — shops at
£18.7k net (about £23-24k gross) fit retail and market work, farming at
£20.4k fits farm employment, and trades/public at £22-23k are a little low
for full-time skilled work but within a small-town discount. What is not
plausible is the _spread_: ASHE's full-time distribution has the 90th
percentile at roughly treble the 10th within most occupations, not ±17%.

**Two spreads tried.** The current one above, and a wider right-skewed
proposal: pay multiplier `0.3 + 2.25 x means^2`, which is mean-preserving
against the register as it stands (E[means^2] measures 0.31, so the town's
total pay is unchanged at 0.3 + 2.25 x 0.31 = 1.0 — pay moves across people,
it is not invented). The shape follows the ASHE decile ratio: bottom 30% of
base, median earner about 86%, top 2.55x base.

**Affordability** — the largest loan whose first-month instalment (a termth
of principal plus a month of interest on the full amount, the heaviest month)
is no more than 35% of take-home, per would-be borrower, at the 35% main case:

| spread   | rate | 12 months      | 24 months       | 36 months       |
| -------- | ---- | -------------- | --------------- | --------------- |
| current  | 7%   | £6,900 / £2.1m | £13,000 / £3.9m | £18,400 / £5.5m |
| current  | 10%  | £6,700 / £2.0m | £12,300 / £3.7m | £17,100 / £5.2m |
| proposed | 7%   | £6,100 / £2.1m | £11,500 / £4.0m | £16,300 / £5.6m |
| proposed | 10%  | £5,900 / £2.0m | £10,900 / £3.8m | £15,100 / £5.2m |

(each cell: median maximum per borrower / whole-town total capacity if every
one of the ~301 borrowers borrowed their maximum at once; capacity scales
with income so the totals are mean-driven and sit above 301 x the median).
Sensitivities at 10%/24 months on the current spread: 25% share gives median
£8,800/total £2.7m, 45% gives £15,900/£4.8m. Every borrower can afford at
least the minimum loan at every grid point.

**The hypothesis holds.** The brief's reference arithmetic — about £6,600 over
12 months, £12,600 over 24, £18,000 over 36 at 10% on £1,700 a month — matches
the measurement within a few percent. Today's central asks run at means of
about £10,300 (low risk), £7,800 (medium) and £5,800 (high) per town. Read
against the affordability table: a 24-month term at 10% puts the median
borrower's maximum at £12,300 — above what most borrowers even ask for. Loan
sizes are roughly right already; the term is what's wrong, not the amount.
The wider spread lowers the median capacity a little (poorer typical borrower)
while leaving the town total unchanged or higher — borrowing capacity
concentrates in fewer, richer people, which is exactly what a right-skewed
income distribution does in reality.

### 3. Can Ashcombe carry a branch on a real clock?

**No. In every measured configuration — the untuned prototype, every single
lever, and the strongest combination of levers — the bank's income does not
cover even its wage bill by the end of year 1, and no bank in any row
survives to day 365.** The gap is not close: in the best measured
combination, gross income of about £108/day (loan interest, arrangement
fees, reserve interest and recoveries together) faces a wage bill of
£139/day — underwater before write-offs, savings interest or cash shipment
costs are counted at all. What follows is the measurement behind that
sentence.

The prototype (branch `one-clock-prototype`) puts interest on the 365-day
year, terms at 12/24/36 months with instalments collected on payday, asks
capped at the 35% affordability rule, and lifetime default probability scaled
by term/24 months. Everything sits behind `--one-clock` and the behaviour of
the default game is untouched — the determinism suite's hashes do not move
with the flag off.

Measured with `scripts/leanBank.ts`, seeds 1-30, 730-day horizon, the
documented sensible player and the careful-cash player, current accounts on
and off. Because no run in any row reaches day 365, the day-365 and day-730
columns are uniform: zero survivors, and the trajectory columns stop where
the banks die. Day-120 figures are medians across seeds; income and cost
figures are per-elapsed-day means across the runs' whole lives (books build
fast in month 1, so these are close to steady-state values):

| row (30 seeds each)                      | surv d120 | surv d365 | median end day | money d120 | book d120 | deposits d120 | loan int/day | wages/day | net/day |
| ---------------------------------------- | --------- | --------- | -------------- | ---------- | --------- | ------------- | ------------ | --------- | ------- |
| sensible, current off                    | 6         | 0         | 101            | £13,445    | £183,098  | £178,195      | £25          | £198      | -£241   |
| sensible, current on                     | 0         | 0         | 78             | £2,469     | £92,790   | £276,239      | £13          | £199      | -£224   |
| careful-cash, curr. off                  | 16        | 0         | 128            | £12,738    | £178,204  | £499,877      | £28          | £200      | -£240   |
| careful-cash, curr. on                   | 0         | 0         | 82             | £2,445     | £89,807   | £303,099      | £13          | £201      | -£225   |
| +arrangement fee 2% (cc)                 | 17        | 0         | 126            | £18,067    | £202,821  | £465,638      | £30          | £198      | -£184   |
| +officer wage half (cc)                  | 20        | 0         | 140            | £20,322    | £188,980  | £499,029      | £28          | £139      | -£170   |
| fee + wage half (cc)                     | 18        | 0         | 136            | £25,346    | £210,950  | £435,145      | £30          | £139      | -£133   |
| fee + wage + borrow 2x + savings 2x (cc) | 13        | 0         | 103            | £27,296    | £225,816  | £227,615      | £34          | £139      | -£111   |

(cc = careful-cash player; net = interest + reserve interest + fees +
recoveries − wages − savings interest − write-offs − delivery fees, per
elapsed day.) Rerun one shard with, on the prototype branch:
`node --experimental-strip-types scripts/leanBank.ts --seeds 1-5 --horizon-days 730 --one-clock on --target-pence 3670000 --careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000 --careful-cash on --current off --oc-fee-bps 200 --oc-officer-wage-scale 0.5`.

Three structural findings sit underneath the table.

**(a) The wage floor against the achievable book.** One teller plus one loan
officer cost £200/day — £73,000 a year. Gross loan interest at 10% on a
£500,000 book is £137/day, and the measured books never sustain even that:
they peak around £180,000-£225,000 and then decay, for the reasons in (c).
Interest income in every row is £13-34/day. The brief's arithmetic — a
thirteenth of the compressed yield against an unchanged wage bill — is
exactly what the measurement shows.

**(b) Write-offs eat half the interest that does exist.** Measured over the
day-60+ window of the longest-lived rows, write-offs run at a median of
8.8% of the outstanding book per year gross, about 6.9% net of recoveries —
against nominal rates of 7-10%. The figure is inflated by the measurement
window (young books show their early trouble days first) and by the
prototype's crude term-scaling of default chances, both documented in
section 1 — but even at half the measured rate, credit losses consume the
entire realistic net interest margin. In the strongest combination
write-offs still cost £36/day against £34/day of loan interest.

**(c) Two one-clock-specific dynamics cap the book and kill the bank, and
neither is about tuning.** First, the demand side changes shape: with loans
running 12-36 months, the town's ~300 would-be borrowers are a _stock_, not
a flow. Applications to the player's bank run at about two a day for the
first month and then stop almost entirely — declined borrowers carry a
persistent setback toward Castlegate, trust and service erosion push the
logit choice the same way, and everyone who took a loan is out of the market
for years. Castlegate's application flow continues throughout (its book is
the default destination). The player bank's book therefore peaks in month
one and amortizes down; nothing replaces it inside year 1. Second, maturity
transformation becomes real: the book is illiquid for months while deposits
are overnight, and the first heavy withdrawal week produces a vault-cash
collapse, refusals, a trust cascade and a bank run — median first-run day
83-98 across the careful-cash rows, administration about a fortnight later,
with £25,000-£66,000 of _money still in the bank_. In the compressed game
the loan book self-liquidated within weeks and refilled the vault; on the
real clock liquidity management is a survival skill the current player
tooling (a static or weekly-re-read cash band) does not support. Both
dynamics are game-design findings in their own right, independent of the
economic tuning question: they are what the build brief must design for.

The levers, measured one at a time at realistic starting money (15 seeds
each, sensible player): raising loan rates is self-defeating — at 15% the
advertised rate repels the whole market and the book is zero; at 12% two of
fifteen banks with a £100k start reached day 365, still bleeding. The
arrangement fee is the single most effective lever (2% of principal at
approval nets £42-54/day in the combinations — a quarter to a third of the
wage bill — because it is paid up front on the full principal). Halving the
officer's wage saves £60/day. Doubling borrower participation or savings
balances did not materially change survival — demand-side volume is not the
binding constraint — and starting money only buys runway: at £100,000 the
banks still die, later, to the same runs. No smallest combination exists
within realistic bounds: even stacking the two cost levers and both volume
levers leaves a burn of £111/day, and closing that by arithmetic alone would
need something like trebled fees, a halved total wage bill and a halved
write-off rate simultaneously — numbers that stop looking like a small-town
bank long before they start looking like a viable one. The honest reading is
the brief's alternative hypothesis: a 2,000-person town with a competitor
carrying half the lending stock cannot support a two-member-of-staff branch
on real-clock economics — which is true of real towns, and is what branches
in real towns were for: they were loss-leaders of networks, or they closed.

### 4. The early game

On the real clock a new bank starts with about £36,700 and a first month
that is almost pure cost. Measured on the careful-cash baseline row (medians
across 30 seeds): money is £29,645 at day 30, £23,936 at day 60, £18,408 at
day 90 and £12,738 at day 120 — a steady burn of about £170/day once wages,
shipment fees and savings interest are netted against the trickle of
interest. Income never covers wages in any measured row, in any month —
the best combination rows close the gap to about £111/day of burn by
day 120 but never reach zero, and the banks die before their first loan
matures. In the strongest-combination rows money at day 120 is actually
_higher_ than the baseline (£25,000-£27,000 against £12,738) — the
arrangement fees arrive up front — but the trajectory is still downward and
the runway arithmetic is simple division: at a £111/day burn the starting
money is gone inside year 1 whatever the player does.

The existing target — a well-run bank reaches about £60,000 by day 120 —
cannot survive the clock change: it was calibrated on compressed interest
that no longer exists, and no configuration measured here comes anywhere
near it (the best day-120 figure is £27,296, in a row whose bank is dying).
The brief's placeholder — income covers wages by the end of year 1, money
roughly doubles by end of year 2 — is unreachable in Ashcombe as measured:
the first half never happens in any row, so the second cannot. The honest
restated target depends on the design decision the recommendation below
poses. If the build proceeds in Ashcombe at all, the measurements support
only a survival-anchored target: **money at day 120 no lower than £25,000
(income plus fees covering at least two-thirds of the wage bill), income
covering wages plus credit losses by the end of year 2, and the first
profitable month before the first 12-month loans mature** — achievable, if
at all, only with the full retuning package and liquidity tooling that does
not yet exist. If the answer instead is that Ashcombe is a deposit-and-agency
town and the lending bank opens in Stourton Mills, the early-game target
should be written against that town's arithmetic, which this study does not
measure.

### 5. How slow does it feel?

One tick is one game minute (1,440 per game day) at 5 ticks per real second at
speed 1. The overnight accelerator multiplies the effective speed by 8 when
nobody is on the plot, covering the 930 minutes from 17:00 to 08:30; the 510
daytime minutes run at the selected speed whenever anyone is around. Cost per
game day is therefore about (510/5 + 930/40)/speed = 125/speed real seconds:

| speed | real seconds per game day | real time per game year (365 days) |
| ----- | ------------------------- | ---------------------------------- |
| 1     | ~125 s                    | ~12.7 hours                        |
| 2     | ~63 s                     | ~6.3 hours                         |
| 4     | ~31 s                     | ~3.2 hours                         |

The same arithmetic in the compressed game: a full 28/56/84-day loan life cost
about 1/2/3 hours at speed 1. On the real clock the _first instalment_ of a
12-month loan lands at about day 30-37 — roughly one hour at speed 1 — so the
feedback the player gets in one sitting today becomes the first instalment
only, and a loan repaying in full at 12 months costs a game year: 3-13 hours
depending on speed. What a player sees in the first year, measured on the
baseline rows above: first loans complete nothing before day 365 except the
rare 12-months-and-survived cases; first write-offs typically arrive in months
1-3 (the trouble day is uniform over the term but early trouble days are the
only ones a young book can show); the first regulator check that could bite is
a reserve-ratio matter that arises with the first cash strain, not the
calendar. What becomes invisible on the long clock: the loan book's cause and
effect. Today a player watches a loan from approval to repaid or written off
in one evening and learns the risk shape; on the real clock a year-one player
sees instalments and write-offs but essentially never watches a loan complete,
and the 24/36-month books are multi-evening commitments. The instalment ledger
and the write-off notices carry the feedback instead — the build brief must
make those legible, because the "watch one loan" learning loop is gone.

### 6. Wider means: a proposal, not a build

Today each resident carries one hidden number — `means` in [0,1] — and it does
everything: it scales pay (by ±25%), it sizes loan asks, it drives recovery
when they default, and it is the whole of who is rich and who is poor. The
measurements above show the cost of that compression: pay varies by ±17%
where real earnings vary threefold, loan asks cluster in a narrow band, and
recovery after default is the same arithmetic for a farmer with land and a
shop worker with nothing. One number cannot express a household. What follows
is what each group should carry instead, and how it would feed the three
things the game actually reads: starting savings, what they can repay, and
what is recovered when they default. None of this is built.

**Trades-and-works** — the lumpy earners. A tradesperson's means are mostly
income variance and the van: some weeks are fat, some are empty, and the
buffer is whatever they did not spend in the fat weeks. They should carry a
pay-variance parameter separate from wealth (today's wobble is the same for
everyone), a small savings cushion drawn against it (lumpier earners hold
more precautionary cash), and in many cases a second household income — a
partner in steady work whose pay is what the mortgage actually sits on. For
starting savings: modest, a few hundred to a few thousand, skewed by whether
the household is one or two earners. For repayment capacity: the instalment
test should read household income, not the worker's own week, which is what
makes a £7,000 van loan survivable on paper that a single-income read
declines. For recovery: thin — the van is worth something but it is also
their living; a realistic model recovers little and slowly, and the game
should be honest that trades recoveries are small.

**Shops-and-market** — the thinnest pay with the widest hidden spread. The
market trader doing well is a different species from the part-time shop
worker, but today they share one multiplier. This group most needs the
right-skewed spread: a minority running genuinely profitable little
businesses (several times the base pay, with business stock behind them) and
a majority on barely-above-minimum wages. Some households here are
benefit-topped-up rather than two-earner — the second income is small but
reliable. For starting savings: the least of any group at the bottom, but
the tail should reach real money. For repayment capacity: the bottom half
honestly cannot service much — this is where the 35% test should bite, and
where in reality credit unions and the like do the lending. For recovery:
nothing at the bottom; at the top, business assets that are illiquid but
real — the recovery delay should be long and the fraction small but
non-zero.

**Public-jobs** — steady pay, thin savings, pensions doing the saving for
them. The defining feature is not wealth but certainty: the pay arrives on
the month-end whatever happens, which is exactly why lenders like them.
Their means should read as: reliable income, small buffer (they have never
needed one), a pension they cannot touch — invisible to everything except
as a reason their savings look oddly thin for their pay. For starting
savings: small and steady, no tail. For repayment capacity: the most
bankable in town — the instalment test can read their own pay directly
because it never wobbles; they are the 24-36 month borrowers. For recovery:
no assets but garnishable in effect — the most predictable income is the
easiest to collect against — recovery should be slow but unusually complete.

**Farming** — asset-rich and cash-poor, the group one number fails worst.
A farmer's wealth is land and stock they cannot spend; their cash income is
seasonal to the point of feast-or-famine, and their year is made or lost in
the autumn. They should carry assets separately from income: real recovery
value that exists but takes months to realize, and a cash position that is
seasonally negative — overdrawn in spring, flush after harvest. Second
incomes are common and patchwork (a spouse doing several part-time things).
For starting savings: bimodal — long periods near-empty punctuated by the
post-harvest flush, so the account balance should breathe with the season.
For repayment capacity: annual or seasonal affordability, not monthly — a
farmer can service a loan from the year's take that no month-by-month test
would pass, and the prototype's payday-instalment machinery already hints at
the right shape (instalments that follow the money, not the calendar). For
recovery: the only group with real collateral — slow, partial, but large —
and defaulting farmers should look different in the ledger from defaulting
shop workers, because they are.

**Retired people** — not in the game today, but the register will eventually
need them, and they are the deposit side of a real small-town bank. They
live on pensions (state plus a spread of occupational ones) and draw down
savings rather than building them. They never borrow — but they hold most of
the town's savings stock, which means the deposit base of the branch in
section 3 is substantially their money. For starting savings: the largest in
town, right-skewed by lifetime occupation. For repayment capacity: none —
out of the loan market entirely. For recovery: moot. What one number cannot
express here is direction: savings that only fall, income that cannot rise.

What `means` cannot express, in one list: the difference between income and
wealth (the farmer); the difference between variance and level (the
tradesperson); a second earner (half the town); money you cannot touch (the
pension); money that only arrives in one season (farming cash); the
direction of travel (the retired drawing down). The affordability measurement
in section 2 shows the pay spread alone moves town borrowing capacity by a
quarter; a build brief for wider means should expect to re-tune asks,
deposits and recoveries together, because all three read the same richer
model.

### Recommendation

**Do the clock change — it is right, and none of this argues otherwise — but
do not expect Ashcombe to carry a lending branch on it, because the
measurement says it cannot, under any combination of the tested levers that
still resembles a small-town bank.** The recommendation is therefore the
brief's own alternative: treat Ashcombe's economics honestly, and let the
build brief decide whether the answer is a retuned small operation that
survives as a one-member-of-staff agency, or the Stourton Mills opening it
points at. The numbers below are the retuning this study would start from in
either case, because they are what the measurements support:

- **Rates and spread.** Loan rates around 8-10% against savings at 1.5-3%.
  Higher loan rates are self-defeating — at 15% the advertised rate alone
  empties the application queue — and the spread over savings is what the
  margin actually lives in. Do not chase margin with rate; chase it with
  fees and cost.
- **Terms.** 12/24/36 months as measured, instalments on payday, asks capped
  at 35% of take-home (25%/45% sensitivities barely move the town totals;
  35% is fine). Loan sizes need no change — the term was what was wrong.
- **Fees.** An arrangement fee of about 2% of principal at approval is the
  single most effective lever measured — £42-54/day on realistic volumes,
  paid up front, no rate-visibility cost. It is also honest: real small
  lenders lived on fees, not margin.
- **Wages and staffing.** The two-member-of-staff floor (£200/day) is the
  single largest cost and the reason nothing works. The measurements say a
  viable Ashcombe operation has to be smaller than the current minimum —
  one person doing both jobs, or part-time hours — and that is a design
  question about what a branch _is_, not a tuning knob. Halving only the
  officer's wage still left a £111-133/day burn.
- **Starting money.** Runway, not a fix: even £100,000 only delays death
  when the operations burn £100+/day. Whatever the build does, the starting
  money should be set against the measured year-1 burn of the final tuning,
  not against the compressed game's calibration.
- **Credit.** The write-off rate measured (8.8% of book per year gross) must
  come down toward real-world consumer figures (2-4%) or nothing else
  matters — which means the build brief must specify the default model
  properly (hazard over the term, shock-driven, severity by means group)
  rather than inherit the prototype's crude linear scaling.

Whether Ashcombe carries a branch with these numbers: **no** — not as a
two-staff lending branch. The arithmetic ceiling is structural: realistic
demand at asks (~301 borrowers, mean ask about £8,000, amortizing to half
that on average) split with Castlegate puts the achievable book at roughly
£200-500k, where 10% gross interest is £55-137/day against a £139-200/day
wage bill — before write-offs, savings interest and cash logistics. Closing
the gap requires the staffing model itself to change. That is a real-world
truth the game can use rather than fight: towns this size had agencies,
sub-branches open two days a week, or nothing at all.

The build brief must cover, in order of measured importance:

1. **The clock move itself** — the per-year inventory in section 1, the
   instalment machinery, affordability-capped asks, and a proper default
   hazard model to replace the per-loan lifetime chances.
2. **A liquidity game** — the single largest surprise of the study. On the
   real clock the loan book is illiquid for months, deposits are overnight,
   and solvent banks die to runs inside a fortnight of the first heavy
   withdrawal week. The vault band mechanics, cash ordering lead times,
   lending pace limits and any reserve-ratio regulation need designing for
   maturity transformation, because today the player has no tools for it.
   Whatever else ships, a well-run bank must be able to _see_ its liquidity
   position weeks ahead — the information exists in the sim and is not
   surfaced.
3. **The demand stock** — applications to the player's bank end after month
   one as the borrower pool locks into multi-year loans and early declines
   poison the rest toward Castlegate. The build must decide what year-1
   lending looks like when nobody new walks in: re-entry after setbacks,
   top-up loans, the arrival flow, and what a fair fight with Castlegate
   means when loans are sticky.
4. **What a branch is** — staffing minimums, wages, opening hours, and the
   Stourton Mills question, against the arithmetic above.
5. **Wider means** — section 6, feeding starting savings, repayment capacity
   and recovery; with the income-spread correction (`0.3 + 2.25 x means^2`
   or better) validated as mean-preserving before use.
6. **Re-stated early-game targets** — section 4's survival-anchored versions,
   re-measured after the tuning lands.
7. **The legibility problem from section 5** — instalment ledgers and
   write-off notices must carry the feedback that watching whole loans used
   to carry, because on the real clock the player never sees a loan
   complete inside a session.

## One clock, second study: a viable small bank

This section answers the second one-clock brief: with the first study's two
artefacts repaired (borrower arrival compressed, default model crude), can an
Ashcombe bank that starts small and charges fees be profitable, and how far
up the staffing ladder does the town carry it. The prototype continues on the
[`one-clock-prototype-2`](https://github.com/Alby2007/reserve/tree/one-clock-prototype-2)
branch (never to merge, flag off by default, determinism snapshots unmoved);
what lands here is docs, scripts and tests, as before.

### 1. The prototype's artefacts, repaired

#### a. Borrower arrival on the real clock

The first study left the compressed arrival in place: every in-market borrower
rolled a flat 2.7%/day chance of applying, so the whole town entered the
market inside a month and then stopped — the "demand is a stock" artefact.
The repair is a need process: each would-be borrower develops a need for a
loan as a Poisson process at a per-livelihood annual rate, implemented as the
same per-tick draw with a livelihood-keyed threshold, so the draw sequence is
unchanged and only the rates move.

**The rates chosen and why.** UK households do not borrow often. FLA consumer
finance statistics put new credit-card and personal-loan lending at roughly
£59-64bn a year across about 28 million households, and the Bank of England's
consumer credit statistics consistently show unsecured borrowing concentrated
in a minority of households — roughly a third of adults hold unsecured credit
at any time. Within that credit-active population, the arithmetic of stock
and flow (most unsecured personal loans run 2-5 years, and most borrowers
carry one at a time) implies a new borrowing need roughly once every 2-4
years. The game's would-ever-borrow population is already the credit-active
subset, so the need rates are set inside that range and differentiated by the
shape of each livelihood's finances: trades-and-works 0.40/year (lumpy income,
tools and vans — the most frequent borrowers), shops-and-market 0.35,
public-jobs 0.30 (steady pay, fewer emergencies), farming 0.25 (the least
frequent; farm finance proper is out of scope for Ashcombe). Re-entry after a
repayment follows the same process — there is no separate cooling-off beyond
the existing 90 days — and a borrower turned down or priced-out can be back
within months, since the need process has no memory.

**The persistent-setback question.** Checked against the first study's data
and the mechanism: the coded setback (`lastLoanSetback`) moves exactly one
application to the other lender and is then consumed — it is not persistent
in itself. What the first study observed was a side effect of the compressed
clock, not the setback rule: with terms of 12-36 months, a borrower lost to
Castlegate left the market for years, and with the whole town borrowing in
month one there was no renewal flow to mask it. The home-bank bias in the
lender choice (most of the town banks with Castlegate at the start) did the
rest. On the repaired arrival process the demand flow renews continuously;
the measured lender shares are in section 1a's results below.

#### b. A proper default model

The first study scaled the per-loan lifetime default chance linearly by term
and said so was crude. The replacement is a hazard model: at creation each
loan draws the same stress value as before but stores the hazard quantile
`-ln(1-u)`; every night the loan accrues hazard at a rate depending on its
band, the borrower's livelihood, the local economy and any livelihood shock,
and it defaults the night the accumulated hazard crosses the quantile. This
is the exact inversion method for a time-varying hazard — downturns and
shocks accelerate defaults with no extra draws, and the draw count per loan
is unchanged from the default game. The shock's band-worsening enters through
the ratio of the shocked to the base nightly chance, reusing the existing
`loanNightDefaultChance` arithmetic, so the #110 lesson holds: reckless
lending (high-band approval) carries the high hazard throughout, and shocks
hit worse bands harder.

**Calibration.** The Bank of England's write-off statistics for consumer
credit put write-off rates at roughly 1-1.5% of outstanding balances a year
in calm times (2016-2019), around 2.5-3% in the 2009 stress, and the 2017
PRA review cites credit-card write-offs of about 3% with unsecured personal
loans lower. The calm-economy hazard targets are set so a well-run book —
mostly low and medium band at normal strictness — nets a few percent of the
book a year: low band 1.2%/year, medium 3.5%, high 9%, modified by livelihood
(public-jobs x0.7 for steady pay, trades and farming x1.2 for lumpiness and
seasonality, shops x1.0) and by the existing local-economy factor (x0.75
strong to x1.8 slump). Recovery depends on the borrower's means through the
existing recovery machinery, unchanged. Measured results are in section 5.

#### c. A steady state we can read

Economics rows run with the bank-run trigger switched off
(`--oc-runs-off on`, which gates the leaver-wave and closing-queue triggers
in `town.ts` — the leaver arithmetic itself still runs) and £200,000 of
post-build starting money (`--target-pence 20000000`), so liquidity accidents
cannot kill the measurement. These rows are labelled economics-only
throughout; section 4 measures the liquidity behaviour separately with runs
on.

### 2. Does demand now renew? Yes — and it is thin

The repaired arrival process is validated against the first study's artefact.
In the economics-only base row (`r1-base`, seeds 1-15, runs off), applications
to the player bank run 0.12-0.19 a day in every window of the three years —
there is no month-one burst and no silence after it. Counting Castlegate's
share, the whole town's demand is a median 0.32 applications a day — about
112 loan applications a year in a town of 2,000 — consistent with the
need-rate calibration (a credit-active minority borrowing once every 2-4
years) and the right order of magnitude for a real small town.

This thinness is the study's central economic fact. At the measured year-2
market shares (the player bank sees 60-70% of applications), the bank writes
perhaps 40-60 new loans a year. Everything else follows: arrangement-fee
income is a small flow no matter the rate, because it is a percentage of a
trickle; the loan book turns over slowly; and fixed costs dominate
everything.

The persistent-setback worry from the first study does not reproduce: with
demand renewing, the player bank's share of applications holds at 60-70%
through year 2 in the base row rather than decaying, and declined borrowers
re-enter. What the first study saw was the compressed-arrival artefact, as
section 1a argues.

### 3. The default hazard, calibrated

Measured over year 2 (day 365-730) in the base row, write-offs run at a
median 5.3% of the average book a year gross and 4.2% net of recoveries —
against a target of 2-4% net in calm times. The spread across seeds is the
model working as designed, not noise: calm-seed years run 1.6-3.2% net
(inside the target), and the hot seeds (3, 5, 11 at 6-8% net) are years where
livelihood shocks land and clustered defaults follow — in seed 3 the write-off
dates bunch within days of the shock events. Recovery rates vary 0-47% by
seed because recovery depends on the borrower's means and lags the default by
weeks, so year-windowed nets slightly overstate the true steady-state net.
The calibration is honestly a touch hot at the median — within range in calm
periods, above it in shock years, which is the shape the brief asked for
(raised by downturns) even if the level could come down a notch in the build.

The #110 property holds by construction and was sanity-checked in the data:
high-band loans carry their high hazard throughout, so approving worse credit
raises write-offs faster than it raises interest income.

### 4. Fees measured net of lost volume

Arrangement-fee income is small in the steady state because it is a
percentage of new advances, and new advances are a trickle (section 2). In
year 2 the 1% arrangement fee earns £9.5 a day and the 2% fee £19.3 a day.
The volume cost, measured as the player bank's share of year-2 applications
with the fee visible in the borrower's cost-of-credit comparison: 70% median
without a fee, 63% at 1%, 57% at 2%. Castlegate is assumed to charge no
arrangement fee (its loan terms in the game carry none — stated as an
assumption in the prototype); the fee therefore shows in every comparison a
borrower makes.

Net of lost volume, the year-2 windows across the four-point curve tell a
simpler story than the share arithmetic feared. Shares: 70% median without a
fee, 65% at 0.5%, 63% at 1%, 57-58% at 2% — visibility does cost volume, and
the control row (`r1-fee1nv`, 1% charged but invisible) holds a 67% share,
confirming the mechanism is the comparison and nothing else. But the measured
net-profit-per-day moves the other way and keeps moving: -£204 at no fee,
-£192 at 0.5%, -£187 at 1%, -£176 at 2%. The fee income outweighs the lost
volume at every measured point — and the reason is the study's most quoted
arithmetic in miniature: the marginal loan is barely profitable (net interest
margin after write-offs of 2.5% a year), so losing one costs almost nothing,
while the fee is money up front. The ceiling is the flow, not the price: even
at 2% the entire arrangement-fee business is worth under £20 a day against a
£120-200/day wage bill, and extrapolating beyond the measured range is not
honest — at some fee level the share loss accelerates, and the measurements
do not say where. The honest summary: charge the fee, it helps, the help is
small.

The current-account fee is the decisive fee measurement. At the default
£1/month — which matches Castlegate's £1 exactly — the player bank's
current-account business is worth £22.8 a day in fees on average balances
around £148k: the largest single fee income measured anywhere in this study,
and it costs no volume because it is price parity with the competition.
Raising it to £3/month (the game's maximum) does not triple it — it collapses
it to £6.7 a day, because the balances collapse with it (£12k average, down
from £148k): Ashcombe's residents can get the same account at £1 down the
road, and at three times the price they do. The demand for current accounts
at the player bank is strongly price-elastic across the £1-3 range, so the
existing default is already at the revenue-maximising end of the sensible
territory; there is nothing to gain within the allowed range and much to
lose. (Both figures are lifetime averages over economics-only rows; the £1
row's income is the larger the longer the run lives.)

The missed-instalment fee, measured at £15 flat against the control rows on
the same seeds, adds £6-9 a day across the book in the steady state — the
second-largest fee income after the parity current-account fee, and it costs
no measurable volume because the borrower never sees it in the comparison;
it is a charge on hardship, not on borrowing. It is also the most fragile
income in the study: it scales with distress, so a bank that needs it is a
bank whose borrowers are struggling, and it ties directly into the
missed-payment default work the brief reserves for later. Treat it as real
but small, and do not build a business plan on it.

Anything else a real small lender charges: honestly, little that fits the
game. Early-settlement charges exist on some UK personal loans but are small
and rare enough that measuring them is not worth a lever; valuation and
arrangement fees on secured lending belong to the mortgage world Ashcombe
does not have; insurance add-ons are the discredited PPI world nobody should
rebuild. The fee set measured here — arrangement, account, missed-instalment
— is the honest envelope of small-lender fee income.

### 5. Year-2 economics at full staffing — the gap the ladder must close

Steady-state year-2 per-day figures for the economics-only base row (median
across 13 surviving runs; income positive, costs negative):

| flow                                    | per day     |
| --------------------------------------- | ----------- |
| loan interest                           | +£58.2      |
| reserve interest                        | +£22.7      |
| recoveries                              | +£10.8      |
| arrangement + current fees              | +£0.0       |
| write-offs                              | -£48.3      |
| savings interest                        | -£36.2      |
| delivery fees                           | -£11.6      |
| wages (teller + officer, 7-day opening) | -£200.0     |
| **net**                                 | **-£204.4** |

Three observations before the ladder arithmetic. First, net interest margin
after write-offs is thin but real: £58 of interest against £48 of write-offs
on a book of £300-400k — the lending itself is a marginal business even
before a single wage, because the hazard calibration runs hot in shock years
and the risk-free reserve rate (2%) pins the savings cost. Second, the
savings side is roughly carry-neutral: deposits cost 2% and idle balances
earn 2% at the central bank, so the deposit-growth story is not the problem.
Third, the wage bill is more than double the gross income — the entire
question the ladder answers is how much of that £200 the town can actually
pay for, which is round 2's measurement, below.

### 5b. The staffing ladder, measured against the traffic

The counter traffic, measured in the calibration pilot over days 400-700:
a median 35 counter-and-desk visits a day (p90 60), Fridays busier (44.8 vs
36.2 other days), about 6 visitors a day giving up unserved at full staffing
on the busiest days. Service times: a counter visit takes 4-11 ticks, a loan
interview 20-41 ticks. In a 480-tick open day, one counter seat is therefore
about 60% occupied at the median — busy but not saturated — and the loan desk
is nearly idle as a share of time even while it is the bank's whole income:
at the measured 0.2-0.5 interviews a day, interview work is 6-15 ticks of the
day. The hybrid question — one person doing both jobs — is therefore not
really about whether one person can do both: they obviously can, since the
desk work is minutes a day. It is about what the town loses when the counter
is unmanned during an interview, and the measurement rows' distortion (two
bodies serving for one body's wage) overstates service by at most those few
minutes a day.

The arithmetic that prices the ladder, from the valid year-2 windows of the
base row. The player bank's book earns a median 6.7% a year gross and 2.5%
net of write-offs and recoveries — the spread across seeds is wide (net -1.3%
in the worst shock year to +5.2% in the calmest), which itself matters for
how coverage should be planned. Net margin of 2.5% on the book is £6.84 a day
per £100,000 outstanding. Covering each staffing step from net margin alone
therefore needs a book of:

| step                                | daily cost | book that covers it |
| ----------------------------------- | ---------- | ------------------- |
| step 2: teller + officer, full-time | £200       | £2.9 million        |
| step 1: hybrid, full-time           | £120       | £1.75 million       |
| step 0: hybrid, 3 days a week       | £51        | £0.75 million       |
| step 0: hybrid, 2 days a week       | £34        | £0.50 million       |

Set against the steady-state book the town actually supports at the player
bank's measured market share — a median £306,000 in year 2 — even the
cheapest rung misses by half again, before any other cost. Fees move the
target, not the conclusion: the fee stack that survives the volume tests in
section 4 is worth £35-40 a day, which brings the hybrid full-time coverage
requirement down to a book of about £1.2 million — still four times what the
town lends. This is the arithmetic version of the first study's conclusion,
now with the artefacts repaired: it is not the compressed arrival, and it is
not the crude default model. The town is too small for the wage bill, full
stop, and every remaining question is about how much smaller than one full
branch the operation can get.

The ladder steps measured in round 2 — economics-only rows, seeds 1-9, the
1% arrangement fee visible in lender choice, no missed-instalment or
current-account fee (both are measured separately in section 4 and add
roughly £6-9 and £23 a day respectively at full-time scale, scaling down
with the franchise), hybrid costing: one officer wage for the open days,
service measured at two bodies and corrected by the utilization arithmetic
above. Year-2 per-day figures:

| step                  | wages/day | income ex-wages | net/year-2 day | year-2 book | year-2 deposits |
| --------------------- | --------- | --------------- | -------------- | ----------- | --------------- |
| 2-day opening, hybrid | £34.5     | +£8.2           | **-£26.3**     | £60k        | £8k             |
| 3-day opening, hybrid | £51.6     | +£9.8           | **-£41.8**     | £88k        | £11k            |
| full-time hybrid      | £120.0    | +£13.3          | **-£106.7**    | £278k       | £662k           |
| two staff, full-time  | £200.0    | ~+£9            | **~-£191**     | £313k       | £660k           |

(Year-2 windows, seeds 1-9 for the hybrid rows; the two-staff row is the
section-5 base with the 1% fee's worth added for comparability. The hybrid
rows carry the 1% arrangement fee visible; no missed-instalment or
current-account fee — those add perhaps £5-8 a day at full-time scale,
less at part-time.)

Four findings fall out of the corrected ladder measurement, none of them
comfortable:

**Part-time opening scales the loss down but never flips the sign — and the
income does not scale with the opening at all.** Ex-wage income is £8.2 a
day at two-day opening, £9.8 at three-day, £13.3 full-time: nearly flat
across a 3.5× range of staffing. The operation's gross scales with opening,
but so do write-offs, savings interest and cash logistics, and the net of
all of them barely moves. There is no rung of the ladder where income
crosses costs — only smaller absolute losses for smaller operations. The
smallest measured loss, £26 a day at two-day opening, is still a loss every
single day of year 2.

**The deposit franchise does not survive part-time opening.** Savings
balances flatline at £8-11k at 2-day and 3-day opening against £660-700k
full-time — a 98% collapse, measured with the counter fully staffed and
working (an earlier measurement round that showed literally zero deposits
was tracing a prototype bug, since fixed; the corrected collapse is still
near-total). Residents will not hold savings at a branch that is shut most
of the week when a full-time competitor sits down the road. Lending volume
scales the same way — the year-2 book is £60k at two days, £88k at three,
£278k full-time — because a borrower who finds the door shut goes to
Castlegate and nothing queues. A part-time Ashcombe branch is not a smaller
bank; it is a lending office with no deposit franchise, funded by its own
capital.

**Books are still growing at the horizon, but the arithmetic caps what
growth can do.** The part-time books roughly triple from day 120 to day 730
and are still rising at day 1095 (£93k at two-day, £117k at three-day) —
but loan interest is 7% gross and 2.5% net of write-offs, so even doubling
the measured year-2 book adds only £4-8 a day of net margin, against a wage
bill of £34-52. Growth bends the loss curve; nothing in the measured
dynamics crosses zero.

**The upside-down corollary**: since deposits are roughly carry-neutral in
this economy (2% cost, 2% reserve yield), losing them costs the bank almost
nothing directly — but it removes the funding multiplication a real bank
depends on, and it removes the current-account fee income measured in
section 4. What remains is the thinnest business in the study: the owner's
capital lent out at a slim margin over write-offs.

### 5c. Liquidity, observed: what the weeks before a run look like

Runs-on matrix rows record the position 28, 14 and 7 days before each first
run, measured across the full matrix (81 run-events, four configurations,
thirty seeds). The median first-run day is 98-122 depending on the player's
cash management — later than the first study's day 83-98 in some rows,
because the deposit stock takes longer to build when the bank starts with
less.

The measurements dismantle one expectation and confirm another. What does
**not** move beforehand: the liquidity-coverage ratio. Twenty-eight days
before the run the median bank holds reserves-plus-vault equal to 98% of its
entire deposit stock; seven days before, 96%. A position any real regulator
would call comfortable, and it barely deteriorates as the crisis approaches —
a player watching the ratios has no warning, because the ratios are not where
the crisis lives. The known-inflow side is not the story either: contractual
loan instalments due over the coming 28 days are a median £1,600-£2,300 on a
deposit stock approaching £450,000. The instalment schedule, expected to be
the meaningful known inflow, is noise at the book sizes Ashcombe supports.

Where the crisis lives instead: the vault, and the throttle on converting
reserves into cash. The same banks hold a median £14,000-£16,000 of actual
cash — 3.0-4.4% of deposits — and in the first week of the run the withdrawal
wave pulls a median £27,000 a day across the counter, peaking at £48,000.
The vault therefore empties inside the first morning of a heavy wave, and the
cash-ordering pipeline (order, delivery fee, next-day-or-slower arrival,
shipment caps) cannot convert the ample reserves into counter cash at run
speed. The deaths are cash-logistics failures at solvent, liquid-in-every-
regulatory-sense banks: withdrawals refused because the drawer is empty,
trust collapsing as the refusals spread, the leaver arithmetic doing the
rest. The positional truth a player would need is not the coverage ratio but
the withdrawal-wave velocity against the cash-conversion velocity — and on
the measured numbers a prepared player has perhaps a fortnight's grace: a
vault stocked deliberately to £50k+ over the quiet weeks would cover the
median wave for two days, which is long enough for emergency ordering to
matter; a vault left to the automatic policy band is a morning's cash.

### 6. What the early game looks like on the real clock

The profitability matrix — realistic starting money (£36.7k post-build, the
mean of the first study's documented configurations), runs enabled, the
hybrid one-person full-time configuration with the 1% arrangement fee
visible and the £15 missed-instalment fee in force, thirty seeds, both
player archetypes (static cash band versus careful cash management), the
£1/month current account on and off. The answer is uniform:

**No bank in any of the 120 matrix runs survives to day 365.** Median end of
life: day 144-160 with the static cash band, day 171-232 with careful cash
management — the player-skill difference is measurable and large (careful
cash management buys two months), and it does not change the ending.
Survival to day 120 is 24-27 of 30 in every row; the second quarter is where
the town kills the bank. The current-account fee improves the early income
noticeably (£28-29 a day of combined fee income with it on, £8.3-8.5 with it
off) and survival barely moves — because the deaths are not slow-motion
insolvency, they are the liquidity crisis of section 5c arriving while the
bank is still small.

The founding-months shape of the business, measured over days 14-120: loan
interest £5-6 a day (the book is young and small), reserve interest £13-20,
fees £8-29, against wages £120, savings interest £8-22, cash delivery
£13-25, write-offs £0-10 — net burn of £95-140 a day depending on
configuration. Cash logistics cost more than the entire loan book earns in
the founding quarter: delivery fees of £13-25 a day are the price of keeping
any vault at all against a fast-growing deposit stock, and they fall hardest
on the smallest banks. Against the £36.7k starting capital, the burn alone
— never mind the runs — exhausts the bank in 260-380 days. The measured
deaths come sooner, because the runs arrive at day 98-122.

The deposit franchise, for contrast, is the one thing that works
spectacularly: from a standing start the bank is holding £370-450k of the
town's savings within four months — the town has far more demand for a safe
home for savings than for loans. That imbalance is the structural shape of
the whole study: deposits arrive fast, cost 2%, earn 2%, and multiply the
liquidity risk; loans arrive at a trickle, earn little net, and cannot be
converted back to cash inside a year. The early game on the real clock is a
liquidity-tightrope walk across a year of negative income, and the measured
outcome is that nobody finishes the walk.

When, if ever, would income first cover costs in the measured rows? Never,
within the data — the best year-2 economics-only windows are still negative
at every staffing level (section 5b), and the realistic-money rows are dead
before their books mature. The trajectory evidence is in section 5b: books
triple over year 2 and are still growing at day 1095, but the income cap
the town's demand imposes sits below every staffing rung's cost. The honest
answer to the build brief's scheduling question is not a date but a shape:
income approaches its ceiling asymptotically over three-plus years, and the
ceiling is under the floor.

### 7. The recommendation

**Can an Ashcombe bank that starts small and charges fees be profitable within
two years? No — not at any measured combination, and the gap is structural
rather than tunable: the town's entire lending demand, at the player bank's
best measured share, supports a net interest margin of about £21 a day, and
the cheapest rung of the staffing ladder costs £34. What the measurements
support honestly is a smaller and more specific statement: a hybrid one-person
operation open two or three days a week, charging the full fee stack, loses
money slowly enough (£26-42 a day in year 2) that the starting capital carries
it well past the second anniversary with the book still growing — a going
concern the player is investing in, not a profitable one, and a statement
arithmetically supported by the economics rows rather than measured end-to-end
with realistic money — and whether that is acceptable is a design question
about what the early game is for, not a measurement question.**

The numbers the build brief should work from:

- **Borrower arrival**: the need rates as prototyped (trades 0.40, shops 0.35,
  public-jobs 0.30, farming 0.25 per borrower-year) produce a town-wide 0.3
  applications a day, roughly 110 a year — validated against FLA/Bank-of-
  England magnitudes for UK unsecured borrowing. No cooling-off beyond the
  existing 90 days; the first study's persistent-setback worry was the
  compressed-arrival artefact, not the setback mechanism.
- **Default hazard**: the prototyped hazard model with band bases 1.2/3.5/9%
  a year and the livelihood and economy multipliers, which measured 1.6-3.2%
  net in calm years against the 2-4% target and up to 7-8% in shock years.
  Consider shaving the medium band if the calm-years figure should sit lower;
  do not touch the shock multiplier — the clustering is the realism.
- **Ladder steps**: cost them as measured — £34/day two-day, £51/day
  three-day, £120/day full-time hybrid, £200/day two staff — and expect that
  part-time opening costs most of the deposit franchise (measured: balances
  fall ~98% at three-day opening even with the counter fully staffed) and a
  proportional share of loan flow, because a shut door sends the customer to
  Castlegate and nothing queues.
- **Fees**: arrangement 1-2% — measured net profit improves monotonically
  across the whole tested range because the marginal loan barely pays for
  itself, so the fee income beats the lost volume at every measured point;
  current-account fee at the £1 default — do not raise it, demand is
  strongly elastic; missed-instalment fee £10-15 is £6-9 a day of income that
  costs nothing measurable in volume, with the caveat that it is income from
  hardship and ties to the missed-payment default work to come.
- **Starting money**: at £36.7k the measured deaths come at day 144-232 —
  the capital barely outlasts the first run season. The measured burn of
  £95-140 a day in the founding quarter means the founding capital question
  is really the question of how long a losing operation the player is meant
  to finance: £50k buys a year at the hybrid burn rate, £100k two years.
  Since no measured configuration turns profitable, starting money is a
  runway choice, not a viability lever.
- **The liquidity tools the later brief needs**: the crisis is not coverage —
  measured banks die holding reserves-plus-vault of 96-98% of deposits — it
  is cash-conversion velocity against withdrawal-wave velocity (median wave
  £27k/day against a £14-16k automatic-policy vault), and the positions a
  player needs to see are those two numbers, not the ratios.

What the build brief must cover, in order:

1. The ladder itself: what a part-time or one-person operation actually is in
   game terms, what it costs, and how the town reads a shut door — the
   deposit-franchise collapse at part-time opening is measured but the
   mechanism is the build's choice to shape.
2. The deposit-franchise question honestly: if a small bank cannot hold
   deposits while part-time, the early game is lending the owner's capital,
   which caps the book at tens of thousands and the income at single digits
   a day. The build should decide whether that is the intended opening act.
3. Liquidity tooling: visibility of withdrawal-wave versus cash-conversion
   velocity, and the ordering pipeline's capacity under stress.
4. The restated early-game target: the measurements support a game in which
   the player finances a loss-making micro-operation for two-plus years as
   the price of building the franchise — if that is the intended experience,
   the honest target is 'survive to the scale where the numbers can change'
   (a larger town, a merger, a second income line), not 'profit within two
   years', which no measured configuration achieves or approaches.
5. The write-off calibration decision: the calm-year band level, knowing it
   is worth more than every fee combined.

**Rerunning these measurements.** On the `one-clock-prototype-2` branch:

```
# economics-only steady state (round 1):
node --experimental-strip-types scripts/leanBank.ts --seeds 1-15 --label r1-base --json   --target-pence 20000000 --careful on --careful-cushion-bps 1500 --careful-cash on   --current off --one-clock on --oc-runs-off on --horizon-days 1095
# add for the fee rows: --oc-fee-bps 100 --oc-fee-in-choice on   (1% visible)
#                       --oc-fee-bps 200 --oc-fee-in-choice on   (2% visible)
#                       --oc-fee-bps 100                         (1% invisible control)
#                       --oc-fee-bps 50 --oc-fee-in-choice on    (0.5% visible)
# current-account rows use --current on, plus --current-fee-pence 300 for the maximum-fee row
# and --oc-missed-fee-pence 1500 for the £15 missed-instalment row
# ladder rows add: --oc-teller-wage-scale 0 --oc-officer-wage-scale 1 [--oc-open-days 3 or 2]
# profitability matrix (round 3, runs on, realistic start, full-time hybrid):
node --experimental-strip-types scripts/leanBank.ts --seeds 1-30 --label r3x-care-con --json   --one-clock on --horizon-days 1095 --oc-fee-bps 100 --oc-fee-in-choice on   --oc-missed-fee-pence 1500 --oc-teller-wage-scale 0 --oc-officer-wage-scale 1   --target-pence 3670000 --careful on --careful-cushion-bps 1500   --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000 --careful-cash on --current on
# the other three matrix rows vary: --current off, and for the static-band player drop the
# careful/savings-cut flags and keep only --target-pence 3670000
```
