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
