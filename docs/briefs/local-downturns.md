# Brief: local downturns hit groups of borrowers, not everyone a little

Start from `main` **after PR #111 (bank runs) is merged**. Stop if `BANK_RUN_RULES` is not in `constants.ts`. Read `AGENTS.md`, `packages/sim/src/localEconomy.ts`, `packages/sim/src/borrowers.ts`, `packages/sim/src/loans.ts` and `docs/lean-bank-findings.md` first.

## Why

Ashcombe already has an economy cycle (strong, steady, soft, slump) that scales default chances by ×0.75 to ×1.8. It is not realistic yet:

- **Nothing causes it.** The town drifts into a slump with no story and no warning.
- **It hits everyone a little.** Real downturns hit one group hard. When a factory closes, its workers default in numbers and the dentist carries on.
- **Safe borrowers barely feel it.** A low-risk loan goes from 2% to 3.6%. In real life, a steady job is only steady until the employer shuts.
- **It is diluted.** Each loan has one trouble day, so a week-long slump touches only the loans whose trouble day falls in it.
- **Savings don't feel it.** In a real downturn people draw on savings at the same time as loans go bad.

This brief gives borrowers and savers a livelihood, and adds shocks that hit one livelihood hard, usually with a rumour first. It runs through the lending system that already exists. A good loan officer reads the risk, strictness turns risky applicants away, and the danger lives in loans already made. **Add no new lending controls.**

Keep the existing cycle. Shocks sit on top of it.

## 1. Livelihoods

Each person (borrowers and savers) gets a livelihood, drawn once when they are created and fixed for life. Four groups:

| Group            | Who                                                       | Ashcombe share |
| ---------------- | --------------------------------------------------------- | -------------- |
| Trades and works | Builders, cleaners, gardeners, factory hands at the works | 45%            |
| Shops and market | Shopkeepers, market traders, pub and café staff           | 25%            |
| Public jobs      | School, council, surgery, post office                     | 15%            |
| Farming          | Farms and farm workers around the town                    | 15%            |

Ashcombe is a working town, so the blue-collar group is the largest. This matches the sprites, where everyday people outnumber suits about 10 to 1 at the counter.

- **Put the mix in town data,** keyed by town id, not hard-coded. Only Ashcombe is playable now. When new towns unlock they will have their own mixes. Stourton Mills, for example, would be mostly trades and works. Don't build other towns' mixes now, but make adding one a data change.
- Draw the livelihood from its own seeded stream, so adding it does not reshuffle any existing randomness. Use the same approach as `LOCAL_ECONOMY_SEED_XOR`.
- Where the game picks a sprite for a person, it may use their livelihood (workwear for trades and works) as long as the existing ratios of everyday people to suits hold. If that is fiddly, leave sprites as they are and say so.

## 2. Shocks

**How often.** On average one serious shock per 120 days. Some games get none, some get two. A nightly chance of about 1 in 120 does this. Put it in `constants.ts`.

**Which group.** Pick the group with odds in proportion to its share of the town, so trades and works is hit most often in Ashcombe.

**Examples** of the news line, one set per group, chosen at random:

- Trades and works: "Ashcombe Works is cutting shifts", "Building work in the area has dried up"
- Shops and market: "A supermarket has opened on the bypass", "Market trade has collapsed this season"
- Public jobs: "The council has announced budget cuts", "The surgery is merging with Kingsford's"
- Farming: "A wet summer has ruined the harvest", "Farm prices have crashed"

**Rumour first, usually.** About three in four shocks are preceded by a rumour 3 to 7 days earlier, for example "Talk in the market that the works may be cutting shifts." On top of that, some rumours come to nothing: about one rumour in three should be a false alarm. Put these numbers in `constants.ts`.

## 3. What a shock does

For a set period after the shock (start with 28 days, one game year):

1. **Borrowers in the hit group really are riskier.** Treat their creditworthiness as one band worse (low to medium, medium to high). High stays high but with a raised default chance (start ×1.5). This is the hidden truth. The bank does not see it directly.
2. **Loans already made can go bad soon.** Each active loan to someone in the group gets one extra chance to default on a random day within the next 14 days, at its worsened band's chance with the economy factor. This is on top of its normal trouble day, so the shock isn't diluted. The normal recovery rules apply.
3. **New applicants are assessed on the worsened truth,** through the existing `drawAssessment` with the officer's accuracy. A good officer reads it well, an average one misses some, and strictness then decides as now. Do not add any rule that rejects a group outright.
4. **Savers in the group draw on their savings.** For 14 days, raise their chance of making a withdrawal and its size. Start with twice as likely and half as large again. Put these in `constants.ts`.
5. **The town's mood tips.** Strong or steady goes to soft. Soft goes to slump. Slump stays slump.

**During a rumour, before anything is certain,** officers are cautious. Each applicant from that group has a chance (start 30%) of being assessed one band worse than their draw. If the rumour turns out false, nothing else happens, and the bank simply turned some good borrowers away.

After the 28 days, the group's borrowers return to their normal creditworthiness.

A shock costs the bank no trust by itself. It's news about the town, not the bank. Trust only moves through the existing bank-run rules, if refusals or bad news about the bank follow.

## 4. What the player sees

- **Rumour card,** in words: the rumour line, and that people who earn their living that way may struggle if it's true.
- **Shock card:** the news line, that borrowers in that group are likely to struggle for a while, and that savers in that group may draw on their savings. Say this in words. Don't show the numbers behind it.
- **Lending panel:** the loan book split by group, with amount out and share of the book. Mark the group under rumour or shock. The player should be able to see at a glance when most of their lending is to one group.
- **Town panel:** the four groups and Ashcombe's mix, and any current rumour or shock with how long ago it started.
- If a false rumour fades, a short notice: "The talk about the works came to nothing."

## 5. Measure

Use `scripts/leanBank.ts`. Seeds 1 to 50 for any tuning, confirmed on 51 to 100. Report:

| Check                                                      | Target                                                                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Shocks per 120 days, over 1,000 games                      | Mean about 1, with roughly a third of games having none                                                    |
| Rumours that are false alarms                              | About one in three                                                                                         |
| Write-offs from the hit group in the 28 days after a shock | Clearly higher than that group's write-offs in the 28 days before. Report the ratio.                       |
| Well-run, £36,700, regulator on                            | Closures plus administrations no more than 3 more than without shocks, and median day-120 money within 10% |
| Strict against Loose, £36,700                              | Strict approves clearly fewer applicants from the hit group during a rumour or shock                       |

If the well-run row is hit too hard, lower the extra default chance in section 3 point 2 first and report what you chose. If it barely moves, report that too. Shocks are meant to hurt concentrated books, and a careful bank should notice them, not be wiped out.

Add a measurement option to force a shock on a given day to a given group, for the test only, like `--shock-trust`. Use it to show the difference between a book that is heavy in the hit group and one that is mixed.

## 6. Saves

Store each person's livelihood, the current rumour or shock state and the extra default checks scheduled for active loans. Save, load and validate them, bump `SAVE_VERSION` with no conversion, and include them in the world hash. Show with stripped-hash tests, as in earlier PRs, that with shocks switched off the game behaves exactly as before.

## Tests

- Livelihoods follow the town mix over many people, and stay fixed for life.
- Adding livelihoods does not change any existing random draw.
- A shock worsens the hit group's creditworthiness for 28 days, then it returns to normal.
- Active loans in the group get exactly one extra default check within 14 days. Loans outside the group get none.
- New applicants in the group are assessed on the worsened truth, through officer accuracy.
- During a rumour, some applicants in the group are assessed one band worse. A false rumour changes nothing else.
- Savers in the group withdraw more for 14 days.
- The town's mood tips as described.
- Cards, the Lending panel split and the Town panel show and clear correctly.
- Saves round-trip, and contradictory saves are rejected.

## Out of scope

- Other towns, branches and their mixes beyond making the mix data-driven.
- A per-group lending switch. The existing officer and strictness do this job.
- Any change to the regulator, insolvency, lender or bank-run rules.

## Done when

- Livelihoods, rumours and shocks work with the regulator on and off.
- The measurement is in the PR and added to `docs/lean-bank-findings.md` under a new heading. `docs/ARCHITECTURE.md` and `docs/DESIGN.md` updated.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include the measurement table, screenshots of the rumour card, the shock card and the Lending panel split, what you did about sprites, and any fixed-seed or replay changes with the reason.

## Status

- [x] Livelihoods and town mix
- [x] Rumours and shocks
- [x] Shock effects on borrowers, loans, applicants and savers
- [x] Cards and panels
- [x] Measurement
- [x] Saves and hash
- [ ] Full tests, check and build pass
