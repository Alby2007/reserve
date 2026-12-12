# Brief: Castlegate becomes a living rival

Start from `main` (at least `1a4a60e`, which has local downturns merged). Read `AGENTS.md`, `packages/sim/src/town.ts` (joining and leaving) and `docs/lean-bank-findings.md` first.

## Why

Castlegate Building Society is already where your customers go and where new ones come from. Each night, leaving and joining depend on your price against Castlegate's, your service, trust and the customer's mood. But Castlegate itself never does anything:

- **Its rates never move.** Savings stay at 2% and the current account fee at £1 a week forever, so a player can work out once how far below Castlegate to sit and never think about it again.
- **People leave all at once or not at all.** Real savers are mostly lazy, and a few rate-chasers move part of their money to the best deal first.
- **You can't see why people come or go.** Customers just appear or vanish.

This brief makes Castlegate a sleepy building society that reviews its rates, runs the odd offer, and pulls money from rate-chasers a bit at a time. It also adds a log that says why people joined or left. The aim is a slow squeeze that a watchful player notices and answers, and that leaves a careless bank thinner when bad news lands.

Castlegate is Ashcombe's rival only. Each town will get its own rival when it is developed. Put the rival's name and starting terms in town data, keyed by town id, as with the livelihood mix.

**Keep the reserve rate fixed at 2%.** Castlegate is a competitor, not the central bank.

## 1. Castlegate reviews its rates

Castlegate reviews its terms once a game season (7 days). At each review it looks at the season just gone:

- **Losing savers to you:** if more people joined you than left you that season, by at least 3 people or 2% of your accounts, whichever is larger, it may **raise** its savings rate by 0.25 points.
- **Comfortable, in a weak economy:** if it wasn't losing to you and the town's economy is soft or slump, it may **cut** its savings rate by 0.25 points.
- **Otherwise it holds.**

It is a sleepy building society, so when a trigger is met it acts only some of the time (start with a 50% chance). It moves at most once a review, and its savings rate stays between 1% and 3.5%.

Its current account fee follows the same rules, judged on current account joiners and leavers: a 25p cut when losing, a 25p rise when comfortable in a weak economy. It stays between 50p and £2 a week.

Use a dedicated random stream for Castlegate's decisions, so nothing else's randomness changes. Put every number above in `constants.ts`.

## 2. Offers

About once every 60 days, Castlegate runs an offer for new savers: its savings rate plus 1 point, for 14 days. For example: "Castlegate: 3% for new savers until day 54."

- While an offer runs, **your customers** compare your savings rate with the offer rate when deciding whether to leave or move money (sections 3 and 4).
- Castlegate's existing customers don't get the offer, so joining you is judged against its normal rate as now.
- **Show the offer, but don't alert the player.** No card, no notice, no pause. It appears in the Town panel's Castlegate section and as a log line (section 5). A player who keeps an eye on the town will see it. One who doesn't will just notice customers drifting.

## 3. Rate-chasers move part of their money

Bargain-hunting savers move part of their balance before they close their account.

- When the rate they can get at Castlegate (including any offer) beats your savings rate by at least 0.5 points, each bargain-hunter has a nightly chance (start 2%) of moving part of their money.
- A part move is a withdrawal visit at the counter for 25% to 50% of their balance, drawn at random. They keep the account open.
- An account makes at most one part move every 14 days.
- The existing chance of closing the account is unchanged, so a rate-chaser may still leave outright.

This is a counter withdrawal like any other. It needs cash in the drawers, and if it is refused, the normal refusal and trust rules apply.

## 4. Nothing new for runs

No new rule links this to bank runs. Money leaving drains the vault and drawers, so a squeezed bank is thinner when bad news arrives, and the existing run rules do the rest. Section 5 makes the drain visible.

## 5. The town log

Add a log at the bottom of the Town panel, styled like the "Recent applications" list in the Lending panel. Each line is one event, newest first, with the day:

- **Joined:** "Day 31: Mary Webb opened a savings account. Your rate beats Castlegate's."
- **Left:** "Day 33: Tom Price closed his savings account. Castlegate's offer is better."
- **Moved money:** "Day 34: Ann Hale moved part of her savings to Castlegate."
- **Castlegate:** "Day 35: Castlegate raised its savings rate to 2.25%." and "Day 40: Castlegate is offering 3% to new savers until day 54."

Give a reason for each join and leave, in words, worked out from what drove it with no extra random draws. For a leaver, the largest driver among: price (your rate or fee against Castlegate's, including an offer), service (queues, waits, people turned away), worry (low trust), and the customer's own bad experience (mood). For a joiner, the strongest pull among price, service and trust. Keep the wording short, plain and varied.

Above the log, add one summary line for the season so far, for example: "This season: 14 joined, 9 left, 3 moved money. Most who left mentioned Castlegate's better rate."

Keep the last 50 lines. Older lines can drop off.

In the Town panel's Castlegate section, show its current savings rate, its current account fee, and any offer with its end day.

## 6. Measure

Use `scripts/leanBank.ts`, seeds 1 to 50, confirmed on 51 to 100. Report:

| Check                                                | Target                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Castlegate rate moves per 120 days, hands-off player | Typically 2 to 5. Sleepy, not static.                                          |
| Offers per 120 days                                  | Mean about 2                                                                   |
| Player sets savings at 3% from day 1                 | Castlegate raises its rate at least once in most games                         |
| Player sets savings at 1% from day 1                 | Deposits drain faster than at 2%, and the log mostly blames the rate           |
| Well-run, £36,700, regulator on                      | Closures plus administrations no more than 3 above the run without this change |

Report median day-120 money for each row as information only, against the run without this change. Report how much of the deposit drain came from part moves and how much from closures.

Add a measurement option to force an offer on a given day, for the test only.

## 7. Saves

Store Castlegate's terms, offer, review state and random stream, each account's last part-move day, and the log. Save, load and validate them, bump `SAVE_VERSION` with no conversion, and include them in the world hash. Today the save check insists the rival rate is exactly 2%, so replace it with the new bounds. Show with stripped-hash tests that with Castlegate frozen, the game behaves exactly as before.

## Tests

- Reviews happen every 7 days and follow the rules: raise when losing, cut when comfortable in a weak economy, hold otherwise. Moves stay within bounds, at most one per review.
- The reserve rate never changes.
- Offers run for 14 days at the normal rate plus 1 point, affect your customers' leaving and part moves, and do not affect joining.
- An offer produces no card or notice, only the Town panel and a log line.
- Part moves only happen for bargain-hunters when the gap is at least 0.5 points, take 25% to 50% of the balance, keep the account open, and happen at most once in 14 days.
- Each log reason matches the largest driver, and the log keeps 50 lines.
- Saves round-trip, and contradictory saves are rejected.

## Out of scope

- Castlegate getting into trouble of its own.
- Castlegate reacting to your loan rates.
- Rivals for other towns, beyond putting Ashcombe's rival in town data.
- Any change to the regulator, insolvency, lender, bank-run or downturn rules.

## Done when

- Castlegate reviews its rates, runs offers and draws part moves from rate-chasers. The town log and the Castlegate section show it all.
- The measurement is in the PR and added to `docs/lean-bank-findings.md` under a new heading. `docs/ARCHITECTURE.md` and `docs/DESIGN.md` updated.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include the measurement table, a screenshot of the Town panel with the log, the Castlegate section and an offer showing, and any fixed-seed or replay changes with the reason.

## Revision after the first measurement

The first build showed a one-way ratchet: 183 raises against 29 cuts. Castlegate raised whenever it was losing savers, whatever the reason. A bank with good service wins customers even at the same rate, so Castlegate kept raising to the cap and never won them back. A hands-off bank at 2% then died far more often. Replace the review rules in section 1 with these:

- **Raise only when losing on price.** Raise the savings rate by one step only if Castlegate is losing savers to you **and** your savings rate is higher than its own. If it is losing on service alone, it holds.
- **Ease back when not losing.** If it is not losing and its savings rate is above its normal rate (2% in Ashcombe), cut by one step, in any economy.
- **Weak economy.** If it is not losing, is at or below its normal rate, and the economy is soft or slump, it may cut by one step, as before, down to the floor.
- **Current account fee:** the same rules, mirrored. Cut the fee only if losing **and** your fee is lower than its fee. Ease the fee back up towards £1 when not losing. Raise above £1 only in a weak economy.

Bounds stay as they are. Retune the act chance so that moves per 120 days land in 2 to 5 again. With fewer triggers it may need to go back up. Redo the measurement on both seed sets, and add to the report:

- the raise-to-cut ratio;
- the hands-off row (a player who never changes rates), with closures plus administrations against the frozen-Castlegate run;
- the competing-player row, as in the first report.

## Status

- [x] Castlegate in town data, with its own random stream
- [x] Rate reviews
- [x] Offers
- [x] Part moves
- [x] Town log and Castlegate section
- [x] Measurement
- [x] Saves and hash
- [x] Full tests, check and build pass
