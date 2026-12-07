# Standing cash rule evidence

Harness: `pnpm cashrule` (`scripts/standingCashRule.ts`). It uses the balanced economy-harness player (2 tellers, 1 loan officer, savings 200 bps, flat 700 bps loans, normal strictness, current accounts on), the pace bank plus two extra safes, seeds 1–3 on both plots, through the end of day 56 (80,160 ticks per run). Each seed/plot is run twice: rule off, and rule on with **min £40,000 / max £120,000** (midpoint £80,000). Both runs keep the harness's own manual cash-order routine, so the rule is the only difference in each pair.

**Three safes, not four.** The brief suggested four safes. The pace-bank vault room holds at most three reachable safes (every four-safe placement in that room was tested and leaves one unreachable), so capacity here is £300,000. The band sits well inside it, so the comparison is unaffected.

Reserve interest is the sum of the daily reserve-interest figure for days 1–56. Transit fees are the change in the ledger `transit-fees` account after opening. Mean vault and reserves are averaged over every tick. Net worth uses `getNetWorthBalance`, the same selector the HUD and `pnpm economy` use.

I ran a second grid with personal loans switched off as a control, so the rule's direct cash-management effect can be seen without lending.

## Control: personal loans off

| Plot         | Seed | Δ mean vault cash | Δ reserve interest | Δ transit fees | Δ interest − Δ fees | Δ net worth day 56 |
| ------------ | ---: | ----------------- | ------------------ | -------------- | ------------------- | ------------------ |
| edge-of-town |    1 | -£125,779.69      | £4,859.44          | £240.00        | £4,619.44           | £4,619.44          |
| edge-of-town |    2 | -£128,356.10      | £4,954.56          | £240.00        | £4,714.56           | £4,714.56          |
| edge-of-town |    3 | -£128,749.21      | £4,989.05          | £240.00        | £4,749.05           | £4,749.05          |
| high-street  |    1 | -£137,271.25      | £5,353.21          | £210.00        | £5,143.21           | £5,143.21          |
| high-street  |    2 | -£139,991.67      | £5,421.83          | £240.00        | £5,181.83           | £5,181.83          |
| high-street  |    3 | -£139,759.18      | £5,422.18          | £240.00        | £5,182.18           | £5,182.18          |
| median       |      | -£133,010.23      | £5,171.13          | £240.00        | £4,946.13           | £4,946.13          |

With the rule off, vault cash builds up to about £220k–£235k on average and earns nothing. With the rule on, it stays near the band (about £90k–£95k on average) and the excess earns the reserve rate. The rule made 6–7 collections and 1 order (8–9 shipments) against 1 harness shipment without it. That is £210–£240 of extra fees against roughly £4,900–£5,400 of extra reserve interest over 56 days. **Without lending, the rule clearly pays: about +£4,946 net worth by day 56 (median), roughly £88 per day, in every one of the six pairs.** The gain in net worth equals Δ interest − Δ fees to the penny, which is the expected accounting identity.

## Main scenario: balanced player with personal loans on

| Plot         | Seed | Rule | Mean vault cash | Mean reserves | Reserve interest | Transit fees | Amount lent | Written off | Net worth day 56 |
| ------------ | ---: | ---- | --------------- | ------------- | ---------------- | ------------ | ----------- | ----------- | ---------------- |
| edge-of-town |    1 | off  | £223,557.58     | £14,343.52    | £570.52          | £30.00       | £92,900.00  | £0.00       | £131,850.02      |
| edge-of-town |    1 | on   | £94,001.23      | £26,055.13    | £829.58          | £270.00      | £523,400.00 | £7,592.90   | £142,017.26      |
| edge-of-town |    2 | off  | £227,698.15     | £15,010.59    | £594.06          | £30.00       | £133,500.00 | £10,767.87  | £124,758.99      |
| edge-of-town |    2 | on   | £92,022.94      | £30,143.94    | £1,004.93        | £270.00      | £488,000.00 | £62,535.46  | £89,283.56       |
| edge-of-town |    3 | off  | £220,242.50     | £12,888.03    | £513.43          | £30.00       | £74,200.00  | £0.00       | £131,818.16      |
| edge-of-town |    3 | on   | £90,219.30      | £25,788.49    | £822.25          | £270.00      | £499,900.00 | £23,105.85  | £128,132.58      |
| high-street  |    1 | off  | £230,477.72     | £10,713.81    | £435.45          | £30.00       | £105,500.00 | £0.00       | £130,645.06      |
| high-street  |    1 | on   | £92,422.74      | £30,873.96    | £1,039.57        | £270.00      | £462,700.00 | £32,085.98  | £112,840.21      |
| high-street  |    2 | off  | £224,824.75     | £10,265.43    | £419.12          | £30.00       | £92,700.00  | £6,700.00   | £124,341.47      |
| high-street  |    2 | on   | £94,037.37      | £27,753.39    | £920.46          | £240.00      | £444,200.00 | £32,777.17  | £119,488.44      |
| high-street  |    3 | off  | £227,287.90     | £10,304.29    | £422.86          | £30.00       | £81,000.00  | £0.00       | £130,657.03      |
| high-street  |    3 | on   | £89,951.67      | £23,959.83    | £784.79          | £240.00      | £408,200.00 | £13,043.02  | £136,195.56      |

| Plot         | Seed | Δ mean vault cash | Δ reserve interest | Δ transit fees | Δ interest − Δ fees | Δ amount lent | Δ net worth day 56 |
| ------------ | ---: | ----------------- | ------------------ | -------------- | ------------------- | ------------- | ------------------ |
| edge-of-town |    1 | -£129,556.35      | £259.06            | £240.00        | £19.06              | £430,500.00   | £10,167.24         |
| edge-of-town |    2 | -£135,675.21      | £410.87            | £240.00        | £170.87             | £354,500.00   | -£35,475.43        |
| edge-of-town |    3 | -£130,023.20      | £308.82            | £240.00        | £68.82              | £425,700.00   | -£3,685.58         |
| high-street  |    1 | -£138,054.98      | £604.12            | £240.00        | £364.12             | £357,200.00   | -£17,804.85        |
| high-street  |    2 | -£130,787.38      | £501.34            | £210.00        | £291.34             | £351,500.00   | -£4,853.03         |
| high-street  |    3 | -£137,336.23      | £361.93            | £210.00        | £151.93             | £327,200.00   | £5,538.53          |
| median       |      | -£133,231.29      | £386.40            | £240.00        | £161.40             | £355,850.00   | -£4,269.30         |

With lending on, the rule frees about the same £133k of idle vault cash, but that cash mostly does not stay in reserves. Without the rule, this player's reserves sit near the £10,000 loan minimum reserve (mean £10k–£15k), because the vault is holding most of the bank's money, so lending is held back. With the rule, the freed cash is lent out: amount lent rises about 4× (median +£355,850) and write-offs rise with it. The reserve-interest gain therefore shrinks to a median +£386, only a little more than the extra £240 of fees (median +£161 net). Day-56 net worth then mostly reflects the extra lending: a median of **−£4,269**, ranging from −£35,475 to +£10,167 across the six pairs.

## Verdict

- **As a cash-management tool, the rule works and is worth its fees.** When the freed money stays in reserves, it earns about 20× what the extra shipments cost (+£4,946 vs £240 over 56 days).
- **For a player who also lends, the main effect is indirect.** Moving money out of the vault removes a hidden limit on lending, and under the current, loss-making loan economics (see `risk-based-pricing.md` and `staff-stat-value.md`) more lending lowered day-56 net worth in four of six pairs. That is a property of the lending economy, not of shipment fees: fees never exceeded the direct interest gain in any pair.
- The rule should not be sold to players as a guaranteed profit while lending stays unprofitable. It is an honest automation of what a careful player would do by hand.

## Parity with the rule off

- `pnpm pace` output on this branch is byte-identical (`cmp` exit 0) to main's output after stripping shell-wrapper lines.
- The all-50 balanced day-56 operating-profit medians reproduce exactly: Edge of town **−£14,511.78** and High Street **−£19,118.30**.
- `tests/cashPolicy.test.ts` pins twelve world hashes captured on main before the change. They come from a scenario that uses manual `cash.order` and `cash.collect` and are taken with the new `cashPolicy` field removed. All twelve match unchanged.

## Amendment: net worth counts all bank-owned cash

Your money, and therefore net worth, now also counts cash in collection vans, in teller drawers and carried by staff. As a result a collection no longer lowers either figure between the 08:00 pickup and the midnight credit; only the transit fee shows. I re-ran `pnpm cashrule` after this change, and its output was byte-identical to the tables above. Every run's final sample (the midnight that ends day 56) had no cash in drawers, vans or staff hands, so no number in this document moved.
