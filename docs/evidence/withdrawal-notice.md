# Withdrawal notice — evidence

Harnesses: `scripts/noticeEvidence.ts` (three mandated configurations),
`scripts/noticeEvidenceIsolate.ts` (mechanism isolation),
`scripts/noticeEvidenceSensitive.ts` (£2,000 sensitivity), and
`scripts/firedTellerEvidence.ts` (Part 1 fired-teller rerun).
Scenario: the PR #89 prevention crisis — a healthy pace-built bank (trust 80+,
~370 accounts, loan book in place) whose vault floor is dropped below a busy
day at day 45, so the first refusals arrive from high trust. The realistic
responder from the trust-recovery evidence acts in every configuration:
checked every 30 game minutes during opening hours, borrowing when reserves
are short and rushing `capacity − vault` capped by reserves-after-fee.
Seeds 11/23, natural economy and forced slump, 30 days.

## Headline answers

**Does notice keep trust above 30 in the prevention scenario? The scenario
cannot say — at the suggested threshold, notice never engages.** Zero bookings
in every notice-enabled cell, including cells with full panic cascades and
hundreds of refusals. The suggested threshold is 5% of vault capacity — £5,000
for the pace bank's single £100k safe — while the average account balance at
the trigger is **£892**, and even mid-cascade closure withdrawals never reach
£5,000 anywhere in 30 days. The mechanism is calibrated out of this economy.

**What the evidence does show, plainly:**

1. **The standing cash rule was the hidden killer in the PR #89 prevention
   evidence — not the absence of notice.** The crisis floor (£2,000–£4,000)
   means the 08:00 rule _sweeps everything above £4,000 out of the vault every
   single morning_, ejecting the very cash the responder rushed in the day
   before. With the rule on, every configuration fails identically (min trust
   0, 61–83 refusals, ~280 of 372 accounts lost). With the rule off and the
   same responder, the bank is _completely_ defended: 0 first-day refusals on
   seed 11, minimum trust 81, trust 100 by day 30, accounts grow.
2. **Notice contributes nothing measurable at the suggested threshold** —
   the isolation is exact: `notice-off + rule-off` and `notice-on + rule-off`
   produce identical rows in every cell (same refusals, same trust curves,
   same everything). With zero bookings there is no mechanism.
3. **At the £2,000 minimum the mechanism fires and works end-to-end**:
   seed 11 books 13 withdrawals and collects 12 of them over the month (the
   responder's rushed cash pays the collections), still with zero refusals.
   The machinery is sound; the suggestion arithmetic is what misses.
4. **Part 1 transforms the fired-teller scenario.** On main (PR #87/#88
   evidence) the fired-teller bank ended at trust 0 with ~8.7–9k refusals —
   every one a service failure miscounted as a cash refusal. On this branch:
   **zero refusals, 8,206–8,441 turned away, trust flat at 85, accounts
   stable** in both seeds. Unstaffed counters are now honestly a service
   problem, not a trust-destroying cash crisis.

## Mandated comparison table

30-day totals/minima, both seeds and both economies. `notice-on` disables the
standing cash rule to isolate the manual response; `notice-and-rule` keeps it.

| seed | economy | config          | day-1 refused | total refused | bookings | collected | min trust | day-30 trust | accounts end (of 372) | fees   | interest |
| ---- | ------- | --------------- | ------------- | ------------- | -------- | --------- | --------- | ------------ | --------------------- | ------ | -------- |
| 11   | natural | notice-off      | 0             | 66            | 0        | 0         | 0         | 18           | 88                    | 16,680 | 5,653    |
| 11   | natural | notice-on       | 0             | 0             | 0        | 0         | 81        | 100          | 390                   | 1,280  | 0        |
| 11   | natural | notice-and-rule | 0             | 66            | 0        | 0         | 0         | 18           | 88                    | 16,680 | 5,653    |
| 11   | slump   | notice-off      | 0             | 61            | 0        | 0         | 0         | 0            | 75                    | 16,680 | 6,001    |
| 11   | slump   | notice-on       | 0             | 0             | 0        | 0         | 81        | 100          | 370                   | 1,280  | 0        |
| 11   | slump   | notice-and-rule | 0             | 61            | 0        | 0         | 0         | 0            | 75                    | 16,680 | 6,001    |
| 23   | natural | notice-off      | 6             | 83            | 0        | 0         | 0         | 6            | 76                    | 16,620 | 8,745    |
| 23   | natural | notice-on       | 6             | 6             | 0        | 0         | 66        | 99           | 378                   | 1,220  | 1,843    |
| 23   | natural | notice-and-rule | 6             | 83            | 0        | 0         | 0         | 6            | 76                    | 16,620 | 8,745    |
| 23   | slump   | notice-off      | 6             | 63            | 0        | 0         | 0         | 23           | 99                    | 16,620 | 8,789    |
| 23   | slump   | notice-on       | 6             | 6             | 0        | 0         | 51        | 94           | 388                   | 1,220  | 1,843    |
| 23   | slump   | notice-and-rule | 6             | 63            | 0        | 0         | 0         | 23           | 99                    | 16,620 | 8,789    |

(Fees and interest in pounds. `notice-and-rule` is identical to `notice-off`
in every cell because notice never engages — the bookings column is zero
throughout. Seed 23's six day-one refusals land before any configuration can
act: the crisis trigger is the first refusal, so the first damage always
precedes the response.)

## Isolation and sensitivity

| seed | economy | config                        | total refused | bookings | collected | min trust | day-30 trust |
| ---- | ------- | ----------------------------- | ------------- | -------- | --------- | --------- | ------------ |
| 11   | natural | notice OFF, rule off          | 0             | 0        | 0         | 81        | 100          |
| 11   | slump   | notice OFF, rule off          | 0             | 0        | 0         | 81        | 100          |
| 23   | natural | notice OFF, rule off          | 6             | 0        | 0         | 66        | 99           |
| 23   | slump   | notice OFF, rule off          | 6             | 0        | 0         | 51        | 94           |
| 11   | natural | notice on at £2,000, rule off | 0             | 13       | 12        | 81        | 100          |
| 11   | slump   | notice on at £2,000, rule off | 0             | 10       | 10        | 81        | 100          |

The first block is byte-for-byte the `notice-on` rows of the mandated table:
notice at the suggested threshold adds nothing over simply not sweeping the
vault empty each morning. The £2,000 rows show the machinery itself working
when the threshold is within reach of real balances — bookings happen,
collections are paid from the rushed cash, and no refusal is ever needed.

## Day-by-day shape (seed 11, natural economy)

### seed 11 natural, notice-off

| day | refused | booked | collected | trust | accounts | reserves | owed |
| --- | ------- | ------ | --------- | ----- | -------- | -------- | ---- |
| 50  | 0       | 0      | 0         | 81    | 372      | 2977671  | 0    |
| 51  | 0       | 0      | 0         | 77    | 372      | 10628856 | 0    |
| 52  | 0       | 0      | 0         | 78    | 378      | 11603096 | 0    |
| 53  | 1       | 0      | 0         | 75    | 379      | 12484919 | 0    |
| 54  | 2       | 0      | 0         | 69    | 380      | 13506654 | 0    |
| 55  | 3       | 0      | 0         | 62    | 377      | 14157773 | 0    |
| 56  | 1       | 0      | 0         | 59    | 376      | 14477352 | 0    |
| 57  | 0       | 0      | 0         | 62    | 371      | 14746896 | 0    |
| 58  | 0       | 0      | 0         | 65    | 368      | 15369228 | 0    |
| 59  | 1       | 0      | 0         | 62    | 366      | 16026945 | 0    |
| 60  | 0       | 0      | 0         | 65    | 362      | 16017202 | 0    |
| 61  | 3       | 0      | 0         | 56    | 362      | 16619023 | 0    |

### seed 11 natural, notice-on

| day | refused | booked | collected | trust | accounts | reserves | owed |
| --- | ------- | ------ | --------- | ----- | -------- | -------- | ---- |
| 50  | 0       | 0      | 0         | 81    | 372      | 2980671  | 0    |
| 51  | 0       | 0      | 0         | 82    | 371      | 3711611  | 0    |
| 52  | 0       | 0      | 0         | 83    | 378      | 4676790  | 0    |
| 53  | 0       | 0      | 0         | 84    | 382      | 5798901  | 0    |
| 54  | 0       | 0      | 0         | 85    | 383      | 5271742  | 0    |
| 55  | 0       | 0      | 0         | 86    | 382      | 5676455  | 0    |
| 56  | 0       | 0      | 0         | 87    | 378      | 5218927  | 0    |
| 57  | 0       | 0      | 0         | 88    | 376      | 5530680  | 0    |
| 58  | 0       | 0      | 0         | 89    | 371      | 6122143  | 0    |
| 59  | 0       | 0      | 0         | 90    | 369      | 4493489  | 0    |
| 60  | 0       | 0      | 0         | 91    | 370      | 4102010  | 0    |
| 61  | 0       | 0      | 0         | 92    | 374      | 2361580  | 0    |

### seed 11 natural, notice-and-rule

| day | refused | booked | collected | trust | accounts | reserves | owed |
| --- | ------- | ------ | --------- | ----- | -------- | -------- | ---- |
| 50  | 0       | 0      | 0         | 81    | 372      | 2977671  | 0    |
| 51  | 0       | 0      | 0         | 77    | 372      | 10628856 | 0    |
| 52  | 0       | 0      | 0         | 78    | 378      | 11603096 | 0    |
| 53  | 1       | 0      | 0         | 75    | 379      | 12484919 | 0    |
| 54  | 2       | 0      | 0         | 69    | 380      | 13506654 | 0    |
| 55  | 3       | 0      | 0         | 62    | 377      | 14157773 | 0    |
| 56  | 1       | 0      | 0         | 59    | 376      | 14477352 | 0    |
| 57  | 0       | 0      | 0         | 62    | 371      | 14746896 | 0    |
| 58  | 0       | 0      | 0         | 65    | 368      | 15369228 | 0    |
| 59  | 1       | 0      | 0         | 62    | 366      | 16026945 | 0    |
| 60  | 0       | 0      | 0         | 65    | 362      | 16017202 | 0    |
| 61  | 3       | 0      | 0         | 56    | 362      | 16619023 | 0    |

## Fired-teller rerun (Part 1)

PR #87 scenario, both tellers fired at day 45, no response, 30 days:

| seed | total refused | total turned away | day-30 trust | accounts end |
| ---- | ------------- | ----------------- | ------------ | ------------ |
| 11   | 0             | 8,206             | 85           | 362          |
| 23   | 0             | 8,441             | 85           | 358          |

On main these rows read ~8.7–9k refusals, trust 0, and a collapsing deposit
base. Every one of those "refusals" was a customer who never even reached a
counter. They are now counted as what they are — turned away — and the trust
cascade miscounted in all the earlier evidence disappears. Note the flip side,
stated plainly: a bank with no tellers now suffers _no trust damage at all_
for it. Whether turned-away should carry its own trust cost is a design
question this PR deliberately does not answer.

## Caveats

- The balance distribution that makes the suggested threshold irrelevant is
  itself a sim economy fact: 45-day-old organic banks hold ~£900 per account.
  Older banks with compounding interest would have larger tails. The
  calibration question — 5% of vault capacity versus what customers actually
  hold — is a genuine design finding of this evidence, not a harness artifact.
- The responder acts at 30-minute grain and borrows/rushes without limit
  beyond the sim's own caps; it is a best-case manual player.
- Slump rows force the condition at the branch point, as in the earlier
  evidence docs.
