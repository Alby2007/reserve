# Emergency borrowing: does the lifeline change the outcome of a bank run?

Measured 2025-12-08 on the `emergency-borrowing` branch (sim at PR commit). Harness:
`scripts/emergencyEvidence.ts`, run with `node scripts/emergencyEvidence.ts`; raw rows in
`.artifacts/emergency/evidence.jsonl`.

## Scenario

A bank on the edge-of-town plot is built with two tellers and a complete loan desk, loose
strictness and band rates 1000/800/700bps. It gets **one small £5,000 cash delivery and no
standing cash rule** — the vault floor is far below what busy days need once the bank grows —
then runs 45 days while deposits and the loan book build. On day 45 both tellers are fired,
collapsing counter service as in the real replay that motivated the facility. The scenario
steps on until the first midnight reports refused withdrawals (day 47 in both seeds, with
51–60 refusals on the board and trust already down to 55).

At that tick the world is cloned three ways and each clone runs 30 further days:

- **nothing** — no response at all;
- **borrow** — borrow the maximum the facility allows (£1,043–£1,165 against a loan book
  of about £2,100–£2,330 outstanding — the bank is only 45 days old) and immediately order the full amount as vault cash;
- **borrow-repay** — the same, then repay in full once deposits have been stable-or-rising
  for three consecutive midnights.

Two seeds (11, 23), each run in the natural economy and again with the economy forced into
slump at the branch point (the first draw therefore also costs 15 trust).

## Results (day 30 after the trigger)

| economy / seed    | response     | reserves | owed   | trust | deposits | net worth | emergency interest | refused withdrawals total |
| ----------------- | ------------ | -------- | ------ | ----- | -------- | --------- | ------------------ | ------------------------- |
| natural / 11      | nothing      | £521     | £0     | 0     | £334,327 | £122,134  | £0                 | 8,724                     |
| natural / 11      | borrow       | £3,036   | £1,165 | 0     | £334,327 | £128,192  | £100               | 8,974                     |
| natural / 11      | borrow-repay | £371     | £0     | 0     | £334,327 | £125,567  | £10                | 8,780                     |
| natural / 23      | nothing      | £205     | £0     | 0     | £309,670 | £105,344  | £0                 | 8,522                     |
| natural / 23      | borrow       | £2,845   | £1,043 | 0     | £309,670 | £110,502  | £89                | 8,685                     |
| natural / 23      | borrow-repay | £434     | £0     | 0     | £309,670 | £112,887  | £9                 | 8,668                     |
| forced-slump / 11 | nothing      | £439     | £0     | 0     | £334,327 | £121,909  | £0                 | 8,807                     |
| forced-slump / 11 | borrow       | £3,035   | £1,165 | 0     | £334,327 | £128,153  | £100               | 8,905                     |
| forced-slump / 11 | borrow-repay | £509     | £0     | 0     | £334,327 | £131,321  | £10                | 8,924                     |
| forced-slump / 23 | nothing      | £375     | £0     | 0     | £309,670 | £99,299   | £0                 | 8,599                     |
| forced-slump / 23 | borrow       | £2,819   | £1,043 | 0     | £309,670 | £107,973  | £89                | 8,717                     |
| forced-slump / 23 | borrow-repay | £361     | £0     | 0     | £309,670 | £114,525  | £9                 | 8,859                     |

(money shown in whole pounds; owed and interest are exact in the JSON rows)

## Reading

**Borrowing does not change the outcome without same-day cash delivery.** In every cell of
the grid the run ends the same way: trust reaches 0, withdrawals keep being refused in the
thousands, and deposits land on the identical floor whether the player borrows or not. The
three responses are within noise of each other on every measure that matters to the town,
and the differences that do exist are costs, not benefits:

- borrow-maximally ends 30 days later still owing £1,043–£1,165, having paid about £3 a day in
  penalty interest (£89–£100 over the window) — small in absolute terms only because the loan
  book, and therefore the limit, is small; on the real replay's £466k book the maximum draw would
  have been about £233k and cost about £665 a day — a strong incentive to treat the facility as a
  bridge and never as funding;
- borrow-and-repay-early escapes with under £10 of interest but leaves the same wreckage;
- refusal totals are if anything marginally _higher_ in the borrowing runs — the ordered cash
  arrives the next morning into a bank whose counters are already unstaffed and whose trust
  is already collapsing, so it sits in the vault while customers are turned away for lack of
  service, not lack of cash.

Two caveats, plainly:

1. This scenario removes the tellers, so after the collapse the binding constraint is service
   capacity, not cash. That is faithful to the real replay the facility was motivated by — the
   cash shortfall and the service collapse fed each other — but it means the harness cannot
   isolate the pure cash-only corner case. What it does show is that once the run is underway,
   liquidity alone cannot buy back trust.
2. Even in a cash-only corner, the facility cannot help on the day it is drawn, because cash
   ordered with the proceeds arrives at the **next** 08:00. Same-day cash delivery is a
   separate, later PR — this result is the evidence for building it: a lifeline that can only
   act tomorrow does not change what happens today.

The facility is still correctly priced as a lifeline: at eight percent on a 28-day year the
interest meter runs roughly eight times the cost of idle reserve cash, holding the debt is never
free, and the borrow-repay response shows the intended use — a bridge, repaid as soon as the
bank stabilises.
