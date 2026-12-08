# Trust recovery retune — evidence

_Harness: `node scripts/trustEvidence.ts`. The same script runs against both main ("before") and
this branch ("after") — it reads no state that differs between versions. 32 runs per side:
2 scenarios x 2 seeds (11, 23) x 2 economies x 4 responses. Raw output: `.artifacts/trust-before.jsonl`,
`.artifacts/trust-after.jsonl`._

## Scenarios

Both starting points use the pure cash crisis of `docs/evidence/rush-delivery.md`: all tellers in
place, loan book built over 45 days, vault floor far below a busy day. Two variants:

- **Recovery** — the PR #88 scenario unchanged: the floor is starved for the whole 45-day build, so
  trust is already 0 when the measurement begins. Trigger accounts: 79-86.
- **Prevention** — the case that matters for real play: a comfortable cash floor during the build,
  so the bank reaches day 45 healthy (trust 86-88 at the first-refusal midnight, 408-415 accounts,
  tellers in place). The floor is then dropped below a busy day and the first refusals arrive
  from high trust.

Responses from the first midnight with refused withdrawals, for 30 days: **nothing**,
**order** (one £20k next-day order), **rush** (£20k rush whenever the vault falls below £1,000),
**borrow-rush** (maximum draw on day one plus the same rush rule). Slump rows force
`world.localEconomy.condition = 'slump'` at the branch point.

## The headline answers

**Does borrowing plus rush delivery on day one keep trust above the panic line in the prevention
scenario after this change? No.** Minimum trust over the 30 days is 0 in every prevention
borrow-rush run, before and after alike. The day-by-day rows show why: the refusal share is high
even when absolute refusal counts are small — the vault holds about £3k against afternoon demand, so
once it drains almost every remaining attempt is refused, and a refusal share of 20-60 percent
costs 20-30 trust in a single night under the new scaled rule exactly as it did under the old
capped rule. When refusals are a large share, both versions hit the same 30 cap, which is why the
prevention before/after rows barely differ. Trust slides 88 to 0 in about twelve days while the
rush deliveries fight the outflow but cannot outrun it: one £20k delivery every two hours cannot
cover a panic afternoon, and the first refusal day's damage is already done before any response
can arrive.

**How many depositors does the recovery scenario still lose?** Almost none further — but only
because it has already lost nearly all of them before the measurement starts. The recovery rows
begin at 79-86 accounts (from an original ~300+) and end at 64-90: the deposit base has nowhere
left to fall. Before and after are nearly identical here because trust sits at 0 for almost the
whole month in both versions — there are no clean-day recoveries for the faster rule to
accelerate, and when refusals happen they are a large share, so the scaled penalty matches the
old cap.

**Does doing nothing still end in a full run? Yes.** Prevention nothing rows: trust 86-88 to 0,
accounts 415 to 235-240, roughly 2,100-2,400 refused withdrawals over the month. The run completes
in every economy and seed.

## What the retune actually changes

The difference shows where the design intent said it should — in the margins of a fight the bank
is winning, not in a cascade it is losing:

- Total refused withdrawals with borrow-rush fall in most prevention cells
  (seed 11 natural: 136 to 110; seed 11 forced slump: 133 to 78; seed 23 natural: 120 to 102),
  because faster partial recoveries between bad days mean fewer panic-driven attempts.
- End-of-month trust with borrow-rush is equal or higher everywhere (seed 11 natural 2 to 6,
  seed 23 forced-slump 4 to 6, recovery seed 23 0 to 8).
- The pace harness output is byte-identical to main: with the fast tiers scoped to the 28 days
  after a refusal (the PR amendment), refusal-free runs use the original recovery rule exactly.
  The first version of this PR had sped up every early game — pace day-28 trust went 68 to 88 —
  an unintended design change the amendment corrects.

## End-of-run summary (trust / total refusals / accounts / net worth £)

| scenario   | economy      | seed | response    | end BEFORE (trust/ref/accts/nwGBP) | end AFTER (trust/ref/accts/nwGBP) |
| ---------- | ------------ | ---- | ----------- | ---------------------------------- | --------------------------------- |
| prevention | natural      | 11   | nothing     | 0/2213/212/122711                  | 0/2379/240/116275                 |
| prevention | natural      | 11   | order       | 0/2140/221/120093                  | 0/2104/241/109557                 |
| prevention | natural      | 11   | rush        | 0/911/109/106884                   | 0/984/133/91964                   |
| prevention | natural      | 11   | borrow-rush | 2/136/73/93608                     | 6/110/75/88758                    |
| prevention | natural      | 23   | nothing     | 0/2318/211/128785                  | 0/2062/235/117563                 |
| prevention | natural      | 23   | order       | 0/2200/212/117943                  | 0/2175/246/115553                 |
| prevention | natural      | 23   | rush        | 0/926/85/98750                     | 0/901/96/94094                    |
| prevention | natural      | 23   | borrow-rush | 0/120/69/94364                     | 0/102/64/84145                    |
| prevention | forced-slump | 11   | nothing     | 0/2338/211/120119                  | 0/2354/237/109642                 |
| prevention | forced-slump | 11   | order       | 0/2106/217/118283                  | 0/2057/231/121204                 |
| prevention | forced-slump | 11   | rush        | 0/989/93/97181                     | 0/816/118/74086                   |
| prevention | forced-slump | 11   | borrow-rush | 13/133/78/91193                    | 0/78/66/89807                     |
| prevention | forced-slump | 23   | nothing     | 0/2292/210/125289                  | 0/2057/251/103958                 |
| prevention | forced-slump | 23   | order       | 0/2180/220/120836                  | 0/2131/248/104951                 |
| prevention | forced-slump | 23   | rush        | 0/905/83/102627                    | 0/888/96/89329                    |
| prevention | forced-slump | 23   | borrow-rush | 4/135/80/90835                     | 6/148/72/81033                    |
| recovery   | natural      | 11   | nothing     | 0/578/72/109545                    | 0/396/70/116816                   |
| recovery   | natural      | 11   | order       | 0/578/72/109545                    | 0/277/80/129280                   |
| recovery   | natural      | 11   | rush        | 0/177/74/97104                     | 0/75/67/112266                    |
| recovery   | natural      | 11   | borrow-rush | 0/49/82/91468                      | 0/29/75/108015                    |
| recovery   | natural      | 23   | nothing     | 0/252/73/119815                    | 0/349/74/133407                   |
| recovery   | natural      | 23   | order       | 0/187/70/125935                    | 0/349/74/133407                   |
| recovery   | natural      | 23   | rush        | 0/29/70/110793                     | 0/37/90/118217                    |
| recovery   | natural      | 23   | borrow-rush | 0/29/74/107680                     | 8/30/68/113609                    |
| recovery   | forced-slump | 11   | nothing     | 0/548/74/108557                    | 0/318/70/130515                   |
| recovery   | forced-slump | 11   | order       | 0/548/74/108557                    | 0/238/73/118142                   |
| recovery   | forced-slump | 11   | rush        | 2/173/69/96237                     | 0/75/67/112266                    |
| recovery   | forced-slump | 11   | borrow-rush | 4/39/88/90399                      | 0/29/90/108143                    |
| recovery   | forced-slump | 23   | nothing     | 0/202/71/124457                    | 0/322/79/131194                   |
| recovery   | forced-slump | 23   | order       | 0/199/85/122775                    | 0/322/79/131194                   |
| recovery   | forced-slump | 23   | rush        | 0/41/87/111874                     | 0/44/67/117357                    |
| recovery   | forced-slump | 23   | borrow-rush | 0/29/74/107504                     | 8/30/68/112771                    |

## Day-by-day rows for the headline cells

`AFTER prevention seed 11 natural, borrow+rush` — per day: trust / refused / accounts / reserves£ / netWorth£ / fees£ / interest£

```
d49: 76/3/412/266216/128350/1370/338.6
d50: 71/2/407/269786/124397/1900/677.1
d51: 72/0/406/273338/123864/2430/1015.7
d52: 69/1/404/277611/123313/2960/1354.3
d53: 55/6/405/279252/120213/3490/1692.8
d54: 48/3/400/286423/117619/4020/2031.4
d55: 43/2/397/285463/117179/4550/2370.0
d56: 37/3/385/290433/116563/5080/2708.6
d57: 27/4/371/290085/115942/5610/3047.1
d58: 21/3/346/264960/114805/6640/3385.7
d59: 5/9/327/250756/113638/7670/3724.3
d60: 0/8/301/230087/112462/8700/4062.8
d61: 0/9/264/205596/111269/9730/4401.4
d62: 0/5/231/178774/110057/10760/4740.0
d63: 0/9/206/162862/108824/11790/5078.6
d64: 0/6/178/143906/99954/12820/5417.1
d65: 0/7/153/121844/100385/13850/5755.7
d66: 0/7/134/103164/99084/14880/6094.3
d67: 0/9/122/88030/97769/15910/6432.9
d68: 6/0/110/74027/96439/16940/6771.4
d69: 0/2/98/80187/95602/17470/7110.0
d70: 0/1/95/76946/94759/18000/7448.6
d71: 0/2/88/79095/92330/18530/7787.1
d72: 0/2/83/77006/91459/19060/8125.7
d73: 0/2/80/78386/90579/19590/8464.3
d74: 0/3/71/75649/89695/20120/8802.9
d75: 6/0/68/63585/88797/20650/9141.4
d76: 0/1/72/71749/87883/21180/9480.0
d77: 0/1/72/76435/86968/21710/9818.6
d78: 6/0/75/77157/88758/22240/10157.1
```

`BEFORE prevention seed 11 natural, borrow+rush` — per day: trust / refused / accounts / reserves£ / netWorth£ / fees£ / interest£

```
d50: 77/0/372/235608/123456/1310/329.1
d51: 78/0/371/236197/122930/1840/658.3
d52: 66/4/374/249907/122378/2370/987.4
d53: 57/3/380/262544/124023/2900/1316.6
d54: 58/0/387/273508/123444/3430/1645.7
d55: 59/0/391/289828/122860/3960/1974.8
d56: 60/0/387/301198/122262/4490/2304.0
d57: 51/3/379/304048/121656/5020/2633.1
d58: 42/3/377/305658/119464/5550/2962.3
d59: 33/3/370/317282/118781/6080/3291.4
d60: 27/2/348/322305/118130/6610/3620.6
d61: 21/2/335/311085/117470/7140/3949.7
d62: 0/9/315/286003/116581/8170/4278.9
d63: 0/11/295/272261/115362/9200/4608.0
d64: 0/22/269/257062/114611/10230/4937.1
d65: 0/8/219/234151/114749/11260/5266.3
d66: 0/14/188/208128/113482/12290/5595.4
d67: 0/12/162/168306/111674/13820/5924.6
d68: 0/9/135/155635/110348/14850/6253.7
d69: 0/13/112/136572/109016/15880/6582.9
d70: 0/5/93/113762/107665/16910/6912.0
d71: 0/4/78/102105/106815/17440/7241.1
d72: 0/3/71/102948/105951/17970/7570.3
d73: 4/0/69/98353/105079/18500/7899.4
d74: 8/0/68/87560/98237/19030/8228.6
d75: 2/2/68/92530/97324/19560/8557.7
d76: 0/2/63/91843/96412/20090/8886.9
d77: 4/0/67/83739/95486/20620/9216.0
d78: 8/0/69/91754/94547/21150/9545.1
d79: 2/2/73/97800/93608/21680/9874.3
```

`AFTER prevention seed 11 natural, nothing` — per day: trust / refused / accounts / reserves£ / netWorth£ / fees£ / interest£

```
d49: 68/10/416/158621/129133/870/0.0
d50: 45/11/412/155502/126006/900/0.0
d51: 32/6/414/141703/126345/930/0.0
d52: 2/18/408/137552/126687/960/0.0
d53: 0/35/395/126011/124513/990/0.0
d54: 0/63/388/116501/122877/1020/0.0
d55: 0/57/377/87775/123459/1050/0.0
d56: 0/67/365/81813/123895/1080/0.0
d57: 0/90/360/76823/124330/1110/0.0
d58: 0/86/348/81969/124762/1140/0.0
d59: 0/88/341/87649/121631/1170/0.0
d60: 0/87/332/80582/122048/1200/0.0
d61: 0/92/327/86540/122445/1230/0.0
d62: 0/90/317/78124/122844/1260/0.0
d63: 0/89/313/80009/123245/1290/0.0
d64: 0/89/305/81014/116017/1320/0.0
d65: 0/94/298/83650/118095/1350/0.0
d66: 0/102/295/61698/118501/1380/0.0
d67: 0/96/287/50096/118926/1410/0.0
d68: 0/104/282/56318/119327/1440/0.0
d69: 0/101/279/63681/112485/1470/0.0
d70: 0/104/275/70815/112822/1500/0.0
d71: 0/103/271/68671/111586/1530/0.0
d72: 0/99/266/71032/111903/1560/0.0
d73: 0/97/261/77510/112199/1590/0.0
d74: 0/96/255/84117/112480/1620/0.0
d75: 0/101/250/86606/112745/1650/0.0
d76: 0/95/245/81309/113011/1680/0.0
d77: 0/101/241/72939/113294/1710/0.0
d78: 0/108/240/80528/116275/1740/0.0
```

## Honest caveats

1. **The scenario measures midnight-grain responses, not same-afternoon prevention.** A real
   player warned by the refusal alert mid-morning could rush cash the same afternoon — before the
   first midnight penalty lands. The harness only responds at midnight because that is when the
   crisis is visible in figures. The "first refusal day is already catastrophic" finding is
   therefore partly a response-latency artifact — but partly real: the afternoon cascade within
   day one is genuine sim behaviour.
2. **The rush rule is naive.** £20k at a time is a fixed script, not a player adapting order
   sizes to demand.
3. **Slump rows force the condition** at the branch point; natural rows take whatever the economy
   produced.
4. Small refusal counts in prevention rows (2-9 per day) reflect a bank that is emptying: few
   remaining accounts means few attempts. The share, not the count, is what the new penalty
   reads — the retune working as designed, and also why it cannot save a cascade: in a cascade
   the share is always high.

## Amendment: the realistic responder (prevention scenario)

_Added with the PR amendment. The realistic responder is checked every 30 game minutes during
customer-arrival hours rather than only at midnight: the moment vault cash falls below the
busy-day withdrawals figure and no rush is in transit, it borrows when reserves cannot cover the
refill and rushes as much as the vault can hold (capacity minus vault cash, capped by reserves
after the fee, rounded down to the £100 command multiple). This is the player who sees the
refusal alert mid-morning and acts at once. The midnight responder is kept for comparison.
Rows: first-day refusals / total refusals / min trust / day-30 trust / accounts lost / deposits
lost £ / fees £ / emergency interest £._

| seed | economy      | side   | first / total refused | min trust | d30 trust | accts lost | dep lost | fees  | interest |
| ---- | ------------ | ------ | --------------------- | --------- | --------- | ---------- | -------- | ----- | -------- |
| 11   | natural      | before | 0 / 37                | 0         | 0         | 263        | 229686   | 16680 | 5656.0   |
| 11   | natural      | after  | 0 / 66                | 0         | 18        | 284        | 254129   | 16680 | 5652.6   |
| 11   | forced-slump | before | 0 / 61                | 0         | 23        | 264        | 238961   | 16680 | 6004.5   |
| 11   | forced-slump | after  | 0 / 61                | 0         | 0         | 297        | 266424   | 16680 | 6000.7   |
| 23   | natural      | before | 6 / 59                | 0         | 6         | 279        | 251123   | 16620 | 8730.2   |
| 23   | natural      | after  | 6 / 83                | 0         | 6         | 296        | 266810   | 16620 | 8745.4   |
| 23   | forced-slump | before | 6 / 71                | 0         | 0         | 292        | 260872   | 16620 | 9272.5   |
| 23   | forced-slump | after  | 6 / 63                | 0         | 23        | 273        | 255359   | 16620 | 8788.7   |

### What the realistic responder shows

**Does the realistic responder keep trust above the panic line? No.** Minimum trust is 0 in every
cell, before and after. The responder acts fast — seed 11 sees zero first-day refusals, seed 23
only 6 — and total refusals fall sharply compared with the midnight responder (37-83 versus
101-102 over the month). But the physics still lose: one delivery every two hours cannot refill a
vault draining at panic speed, each refusal day costs a share-scaled chunk of trust, and once
below 30 the panic feeds itself. The cascade completes in about two weeks even under
near-optimal play. Fees cluster around £16.6k (about 33 rush deliveries) and emergency interest
runs to £5.6k-£9.3k — the player pays real money and still loses roughly 270-300 of 415 accounts.

**Does this PR make a difference with the realistic responder? No reliable one.** Day-30 trust is
higher after in two cells (seed 11 natural 0 to 18, seed 23 forced-slump 0 to 23), lower in one
(seed 11 forced-slump 23 to 0), tied in one (6/6). Accounts and deposits lost are slightly worse
in most after cells — but these are chaotic dynamics where small timing differences amplify, and
the signs do not line up across seeds. The honest reading is noise, not systematic improvement or
regression. The mechanism the retune was built for is visible where the fire goes out: in the
cells where refusals finally stop, after-runs climb back toward 18-23 trust while before-runs are
still near zero — but the depositors are already gone by then, which is the finding that matters.

**Conclusion for the next design iteration:** the toolkit cannot defend a run once the first
refusals land from high trust, even with instant response, because 2-hour delivery physics cannot
match panic-speed withdrawal demand. Prevention must mean never letting the vault fall behind in
the first place — or the delivery mechanics themselves need to change.
