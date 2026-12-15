# Brief: Castlegate lends too

Start from `main` (at least `cb1dbad`, after PR #127). Read `AGENTS.md` (including the test rules), `packages/sim/src/residents.ts`, the application flow in `packages/sim/src/loans.ts` and `packages/sim/src/borrowers.ts` (including the 90-day memory from PR #125), Castlegate's reviews in `packages/sim/src/rival.ts` and `packages/sim/src/town.ts`, `scripts/leanBank.ts`, and the town register section of `docs/lean-bank-findings.md` first.

This is step 2 of the town residents plan (see the end of this brief). Build only this step.

## Why

Since PR #127, every resident banks with you or Castlegate, and Castlegate's customers can borrow from you. But Castlegate itself never lends. Every resident who wants a loan comes to you, so there's no competition for borrowers, and your loan rates face no rival at all.

This brief makes Castlegate a lender: a sleepy, cautious building society that reviews its loan rates each season. Residents choose between the two banks the way people really do. Most stick with their own bank, bargain-hunters shop around, and some pick the dearer bank anyway.

## 1. Castlegate's lending

- **Cautious.** Castlegate lends to people its interview reads as low or medium risk, and turns away anyone read as high. It also uses the same 90-day memory of its own high ratings as you do (PR #125). Its interviews are about as accurate as an average officer (accuracy 50). Castlegate keeps its own records: you never see its assessments, and it never sees yours.
- **Its own rates by band:** low and medium. Start them in town data, keyed by town ID, at a sensible normal level. Suggest values and say why. A building society usually prices low risk at or slightly below a high-street bank.
- **The same loan terms as yours:** ask amount, term, default chance from the borrower's hidden true risk, and adverse selection. Castlegate takes the same cap per band as your default caps.
- **Castlegate never fails and never runs out of money to lend.** Its losses don't affect it, for now.

Store Castlegate's loans: who borrowed, the amount outstanding, the term and the band. While a resident has a loan with either bank, they're out of the loan market, as now. Repaying or defaulting a Castlegate loan gives the same cooling-off as with you.

## 2. Seasonal rate reviews

Castlegate reviews its loan rates each season, at the same review as its savings rate, mirroring those rules:

- **Losing borrowers to you on price:** if more of its customers borrowed from you this season than the reverse, by the same threshold the savings review uses, **and** your advertised rate is lower than its own, it may cut that band's rate by one step (0.25 points).
- **Easing back:** if it isn't losing and its rate is below its normal rate, it raises one step towards normal.
- **Weak economy:** if it isn't losing and the economy is soft or slump, it may raise one step, to lend more carefully.
- Same sleepy chance of acting, same "at most one move per review". Set bounds, for example normal plus or minus 2 points, in town data.

Log Castlegate's loan rate moves in the town log like its savings moves, for example "Day 35: Castlegate cut its loan rate to 6.75%".

## 3. How residents choose a lender

When a resident decides to apply for a loan (the existing daily chance while they're in the market), they choose a bank first. Each bank gets a score, and the resident picks with probabilities from those scores (a logit choice), so the higher score usually wins but not always:

- **Rate:** each bank's advertised rate, meaning its lowest band rate, the figure a resident would see. Your Lending panel already shows yours as "from".
- **Home bank:** a bonus for the bank they already bank with.
- **Trust:** the town's trust in your bank counts for or against you. Castlegate is steady.
- **Personality** changes the weights:
  - **Bargain-hunters:** weigh rate heavily and home bank lightly. They shop around.
  - **Loyal:** weigh home bank heavily. They rarely leave it.
  - **Worriers:** weigh trust heavily.
  - **Impatient:** favour the bank they've been served faster at, using your service record against a steady figure for Castlegate.
  - **Ordinary:** in between.
- **A personal preference term**, drawn each time, so some people pick the dearer bank anyway. That group should be clearly smaller than the group following price and home bank.

**Turned down or rate refused.** A resident turned down on risk, or who refuses the rate quoted, may try the other bank on a later visit. Bargain-hunters are likely to, loyal people less so. Set the chances in constants.

Applications to you work exactly as now: a visit to your branch, your officer's interview, your strictness and memory. Applications to Castlegate are decided off-screen at the moment of choosing.

Put every weight in town data or constants. Use dedicated random streams for the lender choice and for Castlegate's lending, so no existing stream changes because of them.

## 4. Show it

- **Lending panel:** next to the existing "To Castlegate customers" line, add "Castlegate lends to your customers: 5 loans, £28,400."
- **Town panel, Castlegate section:** its loan rates by band, next to its savings rate and fee.

**Repayments don't move money yet.** Residents have no income until wages and spending exist (step 3). Taking Castlegate repayments out of your customers' current accounts now would just drain them. For now, the figure is shown and nothing moves. Step 3 decides how all loan repayments, to either bank, come out of current accounts.

## 5. Measure

Use `scripts/leanBank.ts`, seeds 1 to 50, confirmed on 51 to 100, `main` against this change, at Normal strictness with officer accuracy 50:

| Check                                                        | Target                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Loan applications to you, days 1 to 120                      | Report, early and late. At your default rates, no more than 25% below `main` |
| Share of all town loans made by you, by day 30, 60 and 120   | Report                                                                       |
| Players at Castlegate's rate minus 1 point, and plus 1 point | Lower rates win clearly more borrowers, higher clearly fewer                 |
| Borrowers who chose the dearer bank                          | Report the share. It should be a minority                                    |
| Castlegate loan rate moves per 120 days                      | Typically 1 to 4. Sleepy, not static                                         |
| Day-120 money, well-run bank                                 | Report both, and explain any move over 10%                                   |
| Closures plus administrations                                | No more than 3 above `main`                                                  |

If you lose more than 25% of applications at default rates, tune Castlegate's normal rates or the home-bank weight until you don't, and say what you changed. Add the results to `docs/lean-bank-findings.md` under a new heading.

## 6. Saves

Store Castlegate's loan rates, review state, loans and records, plus the new streams. Save, load and validate them (for example: a resident with a loan at one bank has none at the other, and every Castlegate loan's resident exists), and include them in the world hash. Bump `SAVE_VERSION` with no conversion.

## 7. Docs

Update `docs/DESIGN.md` and `docs/ARCHITECTURE.md`.

## Tests

Follow the test rules in `AGENTS.md`.

- Castlegate turns away anyone it reads as high, and anyone it rated high in the last 90 days.
- Castlegate never sees your assessments, and you never see its own. Show this with a resident it rated high who then applies to you.
- With equal rates, a resident mostly chooses their home bank. A bargain-hunter follows a rate gap much more than a loyal resident does. Test this over many draws, with assertions on the shares.
- Some residents choose the dearer bank, and they're a minority.
- A resident turned down by one bank can later get a loan from the other.
- A resident with a loan at either bank doesn't apply anywhere until it ends and any cooling-off has passed.
- Castlegate's loan reviews follow the rules in section 2, stay within bounds, move at most once a review, and appear in the town log.
- Both Lending panel figures match the loans in the world.
- Saves round-trip, and contradictory saves are rejected.
- For each, say how you made it fail.

## Out of scope

- Money moving on any loan repayment, and taking money from savings to cover one (step 3).
- Castlegate getting into trouble.
- Castlegate's high-risk band.
- Credit records shared between banks.
- Business lending.

## Done when

- Residents choose between two lenders, Castlegate competes on loan rates each season, and both banks' lending shows in the panels.
- The measurement shows how much lending you keep at default rates, and that price moves borrowers both ways.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include the measurement table, the normal rates and weights you chose and anything you tuned, and screenshots of the Lending panel lines and the Castlegate section. For each key test, say how you made it fail.

## Town residents: the plan

For context only. Don't build these here.

1. **The town register.** Done in PR #127.
2. **Castlegate lends too.** This brief.
3. **Wages and spending.** Wages paid into current accounts on payday, spending through the week, some of it as cash from the counter. Spare money moves to savings. All loan repayments come out of the borrower's current account, so Castlegate repayments by your customers leave your bank. Whether you can use a customer's savings with you to cover a repayment they owe you is decided then.
4. **Knowing your customers.** Officers rate long-standing customers more accurately, never perfectly, using how their account has behaved.
5. **Later:** a screen to look a customer up.
