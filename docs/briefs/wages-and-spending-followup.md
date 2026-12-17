# Brief: wages and spending, follow-up

Same PR as `wages-and-spending.md` (#134). Push to the `wages-and-spending` branch; don't open a new PR. Read `AGENTS.md` and the "Resident money" section of `docs/lean-bank-findings.md` first.

Thanks for #134. The core is right: the random holder visit is gone, deposits pay for their tellers, and the D5 fix stays. Four things before it merges.

## Keep as it is

**Big withdrawals from savings stay as cash at the counter**, with their current chance, size and shock multipliers (`bigWithdrawalDailyChance` and the rest of `RESIDENT_MONEY_RULES`). This is deliberate. A saver walking in to take out a large sum is a pressure the player should have to plan for with the tools they already have. Don't move these to transfers and don't soften them.

## 1. People budget for their loan repayments

In the median current-on run, £6,072 of repayments came from current accounts and £15,556 arrived from outside as 90 shortfalls. Repayments are taken every day, but spending is sized as if the loan didn't exist, so accounts are nearly empty between paydays. A later brief will make missed payments lead to defaults, and with today's behaviour nearly every borrower would miss.

- A resident with a loan, at either bank, spends less by the amount of their repayments. Their loan comes first, then their normal spending, then saving.
- Keep repayments daily, as now. If you think collecting them on payday is clearly better, say why and do that instead.
- Shortfalls should become rare for borrowers with a current account with you. Report the count and value, before and after.
- Loan demand, interest and write-offs must stay where they are.

## 2. Bring the counter traffic back

With current accounts off, the branch had about 14 visitors a day at day 60 and 6 at day 120, mostly joiners. That's too quiet. Do all three of these:

### a. Cash savers pay in at the counter

Residents who are partly paid in cash (trades, shops and farming, per `cashPayShare`) and save with you bring the cash part of their saving in at the counter, passbook-style, instead of sending it by standing order. The rest still moves by standing order. This applies whether or not they have a current account with you. Visit when the amount is worth a trip (`minVisitPence`). If small amounts build up, they can bring several weeks' worth at once.

### b. Current accounts on from the start

New games open with current accounts switched on, at the default fee. The player can still switch them off in Services. Existing saves keep whatever they have.

- Update the opening checklist and any new-game text that says current accounts start off.
- The playtests on 16 December found that current accounts and loans starting off wasn't explained anywhere. Loans stay off by default. Make sure the checklist says so.

### c. Savers drop in now and then

Savers sometimes come in for small things: paying in a little cash, or checking their balance and asking a question with no money moving. These add people to the queue and use teller time without moving much money. Choose how often and how much, and say what you chose.

### Targets

With current accounts off, aim for about 30 to 40 visitors a day around day 60, and no fall-off to single figures by day 120. Report the current-on figures as well, since that's now the default. Keep the design target: **at a well-run bank, deposits still roughly pay for the tellers they need**, counting the tellers the extra traffic actually needs, not one teller at the median.

## 3. Every visitor shows their errand on hover

The cash-draw and cash-payin hover text from #134 is right. Extend it so **every customer** heading to the bank, waiting, being served or leaving shows why they're there. For example:

- "Opening a savings account"
- "Closing her current account"
- "Applying for a £4,000 loan"
- "Moving some of his savings to Castlegate"
- "Collecting £2,500 booked on 03/02/26"
- "Paying in £120 of savings"
- "Checking her balance"
- "Withdrawing £6,200 from savings"

Keep it to one short line with the real amount, using the person's pronoun and dates in the dd/mm/yy format from #132. If the hover already shows other lines (name, status), put the errand directly under the name.

## 4. Measure survival fairly

The current-on rows went from 66 survivors in 100 to 49, mostly from runs after counter refusals. Big cash withdrawals are staying, so the question is whether a careful player can handle them with the tools they already have. The design says a careful player should be able to stop the failure chain.

The documented sensible player can't. It never turns on withdrawal notices, and its cash band is fixed at £3,000 to £6,000, a size set when withdrawals were small and random. Add a **careful-cash** option to `scripts/leanBank.ts` that does what a sensible human would:

- Turns withdrawal notices on, with a threshold a sensible player would pick. Say what you picked.
- Sets the standing cash rule's band from the branch's own recent withdrawals (the history the Bank panel already shows) and moves it as the bank grows, for example once a week.

Then rerun 100 seeds, 120 days, for `main`, #134 as it was, and #134 with this follow-up, with current accounts on and off. Use both the documented sensible player and the careful-cash one. Report:

1. Survivors, regulator closures and administrations, and how many failures involved a run.
2. Counter refusals and big cash withdrawals per run, and how many big withdrawals came in under notice.
3. Visitors per day around days 35, 60 and 120, split by errand.
4. Deposit side against the wages of the tellers actually employed, around days 60 and 120.
5. Repayment shortfalls, count and value.
6. Deposits, loans made, loan interest and write-offs, to show nothing else moved.

If the careful-cash player still fails far more often than `main`'s sensible player did, say what's killing it and suggest options, but don't change the big-withdrawal rules to fix it.

## Tests

Follow the test rules in `AGENTS.md`. For each test, say how you made it fail.

- A borrower's spending drops by their repayment. In a long run with real repayments, shortfalls for borrowers with a current account with you are rare. Prove repayments happened.
- A cash-paid saver pays the cash part of their saving in at the counter, and the rest arrives by standing order.
- A new game starts with current accounts on and loans off. An older save keeps its setting.
- Drop-in visits happen at the chosen rate over many days, and a balance check moves no money.
- Every visit type has a non-empty errand line on hover. In a long run, assert every visit type actually occurred and each one's hover text matched.
- The careful-cash player turns notices on and moves its cash band as withdrawals grow.

## Out of scope

- Changing big cash withdrawals.
- Defaults caused by missed payments.
- Taking repayments from savings (set-off).
- Making the standing cash rule adjust itself in the game. That's a separate brief; this follow-up only teaches the measurement player to do it by hand.

## Done when

- Borrowers budget for repayments, and shortfalls are rare.
- A savings-only branch is busy again, current accounts start on, and every visitor shows their errand on hover.
- The survival comparison with the careful-cash player is in `docs/lean-bank-findings.md`, under the #134 section.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is still open and not merged.

## Report back

Comment on #134 with:

- the tables and rerun commands;
- the values you chose: drop-in rate and amounts, cash saver pay-in rule, notice threshold and how the careful-cash band is set;
- what you tuned and why;
- screenshots from `pnpm dev:sandbox` of the hall around day 30 with current accounts on, and hover text for four different errands. If the canvas makes selecting people hard, say exactly what got in the way.

Say plainly whether a careful player can now survive big withdrawals about as often as before #134, and how you made each key test fail.
