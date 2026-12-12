# Brief: bank runs

Start from `main` **after PR #109 (the emergency lender) is merged**. Stop if `processEmergencyLenderMidnight` is not on `main`. Read `AGENTS.md`, `packages/sim/src/town.ts` and `docs/lean-bank-findings.md` first.

## Why

Half of a bank run already exists. Refused withdrawals cut town trust (`processTownMidnight`), low trust raises each account's chance of leaving (the `panic` term in `accountLeaverChance`, stronger for worriers and weaker for loyal customers), and leaving means withdrawing the whole balance. But only refusals feed trust, and a bank with a sensible cash rule rarely refuses anyone, so the loop never starts.

Real runs mostly start with news and spread by people seeing others queue. This brief adds both. The aim:

- A well-run bank should almost never see a run.
- A bank that has had bad news and keeps thin cash should be in real danger.
- A bank that kept a healthy cash buffer should usually survive the first wave.

There is **no deposit protection**. Customers run without that reassurance. That is deliberate, to keep the game dramatic.

A run ends the bank only through existing systems. Cash runs out, withdrawals are refused for lack of cash, and the insolvency warning and administration follow. Or reserves drain, the bank borrows, and the lender calls. Add no new game-over.

## 1. Bad news costs trust

When these happen, take trust off straight away (clamped at 0):

| Event                                               | Starting trust cost |
| --------------------------------------------------- | ------------------- |
| Regulator notice served (`regulator.notice-served`) | 8                   |
| Emergency loan called (`lender.called`)             | 10                  |
| Central bank takes loans (`lender.loans-taken`)     | 15                  |
| Insolvency warning (`insolvency.warned`)            | 20                  |

Keep the existing trust cost for opening an emergency borrowing episode as it is.

These are starting values for the tuning in section 5. Put them in `constants.ts`. With the regulator off, notices never happen, so that row simply never fires.

## 2. Queues spread fear

A visible queue of people taking money out makes the town nervous.

- During the day, track the most withdrawal and account-closing customers waiting at once in each branch, counting only those inside or queuing to get in.
- At midnight, if yesterday's peak reached the queue threshold, take trust off in proportion to how far over it was. Starting values: a threshold of 6 waiting at once, and a cost of 2 trust per person over it, up to 15 a night. Put these in `constants.ts`.
- Customers who come to deposit, or to ask for a loan, don't count.

A bank that serves withdrawals quickly, with enough tellers, open counters and cash in the drawers, keeps the queue short. That is the intended way to calm a run.

## 3. Runs can move fast

The daily cap on accounts deciding to leave (15% of staying accounts in `leaverChances`) stops a run from moving at real-life speed. Raise the cap when trust is very low. Starting values: 15% normally, rising evenly to 30% at trust 0 from trust 20. Put these in `constants.ts`.

Leave the panic terms and personalities as they are, unless the tuning in section 5 shows they must change. If they must, say why.

## 4. What the player sees

- When news costs trust, add a line to that event's existing card, in words, for example: "Word has got around town, and some customers are nervous."
- **Run card**, the first day at least 10% of accounts decide to leave, or the queue threshold is passed: "Customers are queuing to take their money out." Follow it with plain ways to respond: get cash in (a rush delivery), staff more counters, raise the savings rate, or set a daily withdrawal limit (which itself worries people).
- **Status bar** item while a run is under way: "Run on the bank". Clear it after two days in a row below both triggers.
- Describe trust only in words in any new text, never as a number.

## 5. Measure and tune

Extend `scripts/leanBank.ts` with options for the cash rule (minimum and maximum vault) and with these figures for each run:

- whether a run happened (a day when at least 10% of accounts decided to leave);
- the lowest trust reached;
- closures by the regulator and by administration;
- median "Your money" on day 120.

Fifty seeds, day 120. Targets:

| Scenario                                                                               | Target                                                                                       |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Well-run player (as in `bad-loan-tuning.md`), £36,700, regulator on, default cash rule | Runs in no more than 2 of 50                                                                 |
| Hands-off, £36,700, regulator on, default cash rule                                    | Closures and median day-120 money within about 5% of the current findings (8 of 50, £38,426) |
| Reckless, £15,000, regulator on, **thin** cash rule (vault £1,000 to £2,000)           | Runs in at least 15 of 50                                                                    |
| Reckless, £15,000, regulator on, **healthy** cash rule (vault £10,000 to £20,000)      | Clearly fewer runs and fewer administrations than the thin row                               |
| Reckless, £15,000, Free run, thin cash rule                                            | Report only. Administrations should now occur.                                               |

Tune only the values named in sections 1 to 3. Search on seeds 1 to 50 and confirm on seeds 51 to 100. Report both, and say plainly if the second set misses a target. If the targets can't all be met, ship nothing that fails them. Report the closest result and which targets conflict.

## Revisions after the first measurement

These replace the parts of sections 2, 4 and 5 they cover.

**What counts as a run.** A run is a night when at least 10% of accounts **and at least 5 accounts** decide to leave. Use this for the run card, the status bar and the measurement. One closure in a small new bank is not a run.

**Queue fear counts only people leaving.** Count only customers waiting to **close their accounts**. Routine withdrawals, deposits and loan visits don't count. A busy normal day must never start a run by itself. Queue fear should only make an existing wave of leavers worse. Sweep threshold 3, 4 and 6 against cost 1, 2 and 3 per person.

**Revised targets** (seeds 1 to 50, confirmed on 51 to 100):

| Scenario                                                        | Target                                                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Well-run, £36,700, regulator on                                 | Runs in no more than 2 of 50                                                                                       |
| Hands-off, £36,700, regulator on                                | Regulator closures plus administrations no more than 10 of 50, and median day-120 money within about 5% of £38,426 |
| Free run, £36,700, thin cash rule (vault £1,000 to £2,000)      | Runs in at least 10 of 50                                                                                          |
| Free run, £36,700, healthy cash rule (vault £10,000 to £20,000) | Clearly fewer administrations than the thin Free run row. Runs need not be fewer.                                  |
| Reckless, £15,000, regulator on, thin and healthy               | Report only                                                                                                        |
| Free run, £15,000, thin                                         | Report only                                                                                                        |

The well-run player is `--careful on --careful-cushion-bps 1500 --savings-cut-rate-bps 150 --savings-cut-deposits-pence 25000000`.

For every row also report runs, banks that survived a run, and closures split by whether a run came first.

## Second revision: a shock test

The first revision's Free run rows can't work. With no regulator, and a test player who never borrows, a Free run bank never gets bad news, so nothing ever starts a run. A growing bank also recycles deposits through its drawers, so a thin vault alone never bites. These rows replace the Free run rows above. The well-run and hands-off rows stay.

**A controlled shock, for the test only.** Add a debug command that sets town trust to a given level, like `debug.spend`. It stands in for a major piece of bad news. Players never see it.

**Cash is measured as total cash, not the vault.** Reserves are the real buffer.

- **Thin:** Loose strictness, £0 minimum reserve, vault £1,000 to £2,000.
- **Healthy:** Normal strictness, a minimum reserve of £60,000, vault £10,000 to £20,000. If £60,000 is out of proportion to these banks' deposits, use about a fifth of their typical deposits and say what you chose.

**Shock rows** (Free run, £36,700, trust set to 15 at the start of day 40, seeds 1 to 50 then 51 to 100):

| Scenario             | Target                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| Thin, shocked        | A run in at least 30 of 50, and administration in at least 15 of 50                               |
| Healthy, shocked     | Administration in no more than half as many as the thin row, and most banks still open on day 120 |
| Thin, not shocked    | Report only                                                                                       |
| Healthy, not shocked | Report only                                                                                       |

Use the well-run and hands-off rows to pick the queue setting, then run the shock rows at that setting. If both sets of targets are met, ship the change. If the shock rows miss, report by how much before tuning the news costs or the leaver cap.

## 6. Saves

Store the new daily queue figures and any run state. Save, load and validate them, bump `SAVE_VERSION` with no conversion, and include them in the world hash. Fixed-seed and replay results will change, because trust now moves on news and queues. Re-capture them, note why in each, and show that the old results still reproduce with the new trust costs set to zero and the cap rule turned off.

## Tests

- The trust shock debug command sets trust and is only reachable as a debug command.
- Each news event takes off its trust cost once, clamped at 0.
- A queue under the threshold costs nothing. Over it, the cost scales and is capped.
- Deposit and loan visitors don't count towards the queue.
- The leaver cap rises as trust falls below 20 and reaches 30% at 0.
- **The whole chain:** bad news, then a long queue, then trust falls, then a wave of leavers, then cash runs out, then refused withdrawals for lack of cash, then the insolvency warning, then administration.
- **A survivor:** the same news with a healthy cash buffer and enough tellers, and the bank survives.
- The run card and status bar appear and clear as described.
- Saves round-trip, and contradictory saves are rejected.

## Out of scope

- Deposit protection.
- Rival banks reacting, or customers moving straight to a rival.
- Any other balance number, regulator, insolvency or lender rule.

## Other work running

The bad-loan tuning job, if still open, also changes `scripts/leanBank.ts`, `SAVE_VERSION` and the fixed-seed results. Whichever merges second should rebase and re-capture.

## Done when

- News and queues move trust, runs can happen and they end banks only through the existing systems.
- Targets met, or the PR records why they can't be met and ships no change to behaviour.
- Results added to `docs/lean-bank-findings.md` under a new heading. `docs/ARCHITECTURE.md` updated.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include the final values, the target table for both seed sets, the whole-chain test's day-by-day events, a screenshot of the run card, and any fixed-seed or replay changes with the reason.

## Status

- [x] News costs trust
- [x] Queue fear
- [x] Faster runs at low trust
- [x] Run card and status bar
- [x] Measurement and tuning, both seed sets
- [x] Saves and hash
- [x] Full tests, check and build pass
