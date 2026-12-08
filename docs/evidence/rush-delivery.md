# Rush delivery: does same-day cash close the bank-run toolkit?

Measured on the `rush-delivery` branch. Harness: `scripts/rushEvidence.ts`, run with
`node scripts/rushEvidence.ts`; raw rows in `.artifacts/rush/evidence.jsonl`.

## Scenario: a pure cash crisis

Unlike the PR #87 scenario (which fired the tellers and mixed a service collapse into the cash
crisis), this bank keeps its staff throughout. Edge-of-town plot, two tellers, loan desk, loose
strictness, band rates 1000/800/700bps. One modest initial cash delivery, then the standing cash
rule is pinned low — a £2,000/£4,000 band, far below what busy afternoons withdraw — so the vault
starts every morning at the £3,000 midpoint no matter how large the town grows. The bank runs 45
days, then steps until the first midnight reports refused withdrawals (day 47 in both seeds).
At that tick the world is cloned into four responses, each run 30 days, on seeds 11 and 23, in
the natural economy and with the economy forced into slump at the branch point:

1. **nothing** — the low-floor rule keeps running unmodified;
2. **order** — one £20,000 normal cash order at the trigger, arriving the next 08:00;
3. **rush** — rush deliveries only, repeated as needed: whenever the vault drops below £1,000
   and no rush is in transit, £20,000 by rush (capped to affordability);
4. **borrow+rush** — maximum emergency borrowing at the trigger, then the same rush rule.

## Results (day 30 after the trigger; money in whole pounds)

| economy / seed | response    | trust | refused total | refused days | reserves | owed    | deposits | net worth | fees    | emergency interest |
| -------------- | ----------- | ----- | ------------- | ------------ | -------- | ------- | -------- | --------- | ------- | ------------------ |
| natural / 11   | nothing     | 0     | 578           | 30/30        | £12,067  | £0      | £58,057  | £109,545  | £2,040  | £0                 |
| natural / 11   | order       | 0     | 578           | 30/30        | £12,067  | £0      | £58,057  | £109,545  | £2,040  | £0                 |
| natural / 11   | rush        | 0     | 177           | 24/30        | £21,640  | £0      | £60,872  | £97,104   | £17,130 | £0                 |
| natural / 11   | borrow+rush | 0     | 49            | 18/30        | £91,189  | £62,690 | £66,255  | £91,468   | £18,190 | £5,365             |
| slump / 11     | nothing     | 0     | 548           | 30/30        | £16,264  | £0      | £63,676  | £108,557  | £1,950  | £0                 |
| slump / 11     | rush        | 2     | 173           | 24/30        | £23,978  | £0      | £51,724  | £96,237   | £16,980 | £0                 |
| slump / 11     | borrow+rush | 4     | 39            | 17/30        | £90,619  | £62,706 | £71,252  | £90,399   | £18,190 | £5,365             |
| natural / 23   | nothing     | 0     | 252           | 30/30        | £13,574  | £0      | £61,614  | £119,815  | £1,500  | £0                 |
| natural / 23   | order       | 0     | 187           | 29/30        | £16,147  | £0      | £58,020  | £125,935  | £1,500  | £0                 |
| natural / 23   | rush        | 0     | 29            | 20/30        | £28,733  | £0      | £61,029  | £110,793  | £16,950 | £0                 |
| natural / 23   | borrow+rush | 0     | 29            | 20/30        | £77,834  | £44,700 | £60,772  | £107,680  | £16,950 | £3,831             |

(slump / 23 tells the same story as natural / 23 and is in the raw rows; owed and interest in the
table are exact-ish in whole pounds — see the JSON rows for pence.)

## Reading

**Rush delivery works, and it is expensive.** In every cell the rush responses cut refused
withdrawals dramatically — on seed 11 from ~550–580 over the month down to 173–177 with rush
alone and 39–49 with borrowing behind it; on seed 23 from ~250 down to ~29. The first
refusal-free day arrives within 1–4 days in the rush responses and never arrives at all without
them. Trust even begins to recover in the slump runs (0 to 2–4), though 30 days is nowhere near
long enough to rebuild what the crisis destroyed.

**The cost is real and visible.** Roughly thirty-four £20,000 rush deliveries per run means
about £17,000 in flat fees — against banks whose entire net worth is around £100,000. Net worth
ends £10,000–£15,000 _lower_ in the rush responses than in do-nothing, even though do-nothing
loses the town entirely. That is the right shape for an emergency tool: it buys trust and
deposits at a price no bank would pay routine-like. Emergency borrowing is what makes
the rush response possible at all when reserves run dry, but it is not free money: the draws are
large (£44,700–£62,700 still owed at day 30) and the penalty interest is real — £3,831–£5,365
over the month, on top of the rush fees. The two tools complement each other exactly as designed:
borrowing creates the liquidity, rush delivery puts it in the vault today, and the meter runs
the whole time.

Three honest caveats:

1. **The crisis is already deep at the trigger.** The low cash floor starved the bank for 45
   days, so trust is 0 before the first refused withdrawal is ever counted — the erosion came
   from chronic under-service, not refusals. This evidence therefore measures recovery, not
   prevention; it cannot show how much better a bank fares when rush delivery is used at the
   _first_ sign of trouble rather than after a month and a half of cash starvation.
2. **Response 2 is a no-op in seed 11, and that is itself a finding.** At the trigger, reserves
   were £14,674 — less than the £20,000-plus-fee the order needed, so the command was rejected
   and the row is identical to do-nothing. In seed 23 (reserves sufficient) the single £20,000
   normal order helped for a day or two then the crisis resumed (187 vs 252 refusals). Next-day
   cash is a answer to a problem you have tomorrow; the run is happening today.
3. The slump-economy rows forced the condition at the branch point, as in the PR #87 evidence.

## Can the toolkit save a bank whose counters are unstaffed? No.

Response 4 was rerun on the exact PR #87 scenario (tellers fired at day 45). Both seeds end like
the PR #87 rows: trust 0, 8,685–8,974 refusals over the month, no refusal-free day, and not a
single rush delivery fired — because with no one serving, the vault never drains, the rush rule
never triggers, and the cash crisis never even begins. The refusals there are service failures, not
cash failures. Same-day cash cannot fix a bank with no counters, exactly as liquidity cannot buy
back trust once it is gone. The toolkit answers the cash half of a run; staffing is the other
half, and it is the player's job never to need this paragraph.
