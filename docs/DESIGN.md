# Reserve design context

Reserve (working title) is a 2D top-down management game about running a bank, inspired by
Prison Architect's building style. The player starts with a flat plot and a small budget,
draws buildings, and fills them with items to make valid rooms.

The player runs a small regional bank in a fictional British town. They choose accounts and
rates, lend out deposits, and try to survive bank runs if cash runs short. Later milestones may
add a regulator with licence tiers, a rival bank, a limited local population, and expensive
plots in busier areas. All branches share one balance sheet.

The intended tone is light tycoon on top with believable banking underneath. The simulation
should therefore remain legible and deterministic even when the presentation becomes more
playful.

## Current banking rules as built

The current milestone implements one savings product. The bank starts with £150,000 in
central-bank reserves. Reserves earn 1% annually; savers are paid the player-controlled savings
rate. That rate starts at 2%, can move from 0% to 10% in 0.25% steps, and is compared with a
fixed 2% rival rate. Interest uses exact integer pence with remainders and posts at midnight for
the day that has just ended. The bank's money is reserves plus vault cash minus savers'
deposits.

Vault cash is physical cash available for withdrawals in one branch. Each branch has its own
vault cash account, and each reachable safe in a valid vault in that branch holds �100,000. Cash
above that branch's capacity moves back to reserves. Ordering cash uses reserves and is delivered
at the next 08:00 in branch list order, subject to remaining reserves and free space in that
branch's vault; one order per branch is pending at a time and can be replaced or cancelled.
Deposits enter the customer's branch vault, and withdrawals and closures are paid only from that
vault. Wages and construction spend reserves first and the relevant branch's vault cash second;
debug spending uses reserves then vaults in branch list order, while refunds go to reserves.

Savings accounts need filing capacity: 100 accounts per filing cabinet in a valid office, up to
the town limit of 2,000 and any player-set limit. Applicants are attracted by the savings rate
and make first deposits of £100 to £2,000. Existing holders visit occasionally, pay in or
withdraw amounts fixed on arrival, and may close below the rival rate. Withdrawals and closures
are refused in full when the vault lacks cash. These are placeholder systems, not final economic
balance: fees, confidence, bank runs, winning and losing are still out of scope.

A chair never serves two workstations at once: the counter or desk placed first keeps a shared
chair, and the other one does not work — the same goes for queue floor tiles, which each belong to
one desk line at most.

Loan officers work at loan desks in valid offices: a desk with a chair behind for the officer
and a chair in front for the applicant. The waiting line runs from the front chair straight back
through free floor tiles, one applicant per place, so offices with short lines turn applicants
away once full. Applicants never walk through or wait on chairs other than the front chair of the
desk they are heading for, and they enter offices only while those offices have a working loan
desk. They visit during opening hours, queue separately from savings customers, and sit through a
20–40 minute interview.

At the end of each interview the bank decides the application. The amount (£1,000–£15,000 in
whole hundreds), term (28, 56 or 84 days) and risk (low, medium or high) are drawn for each
applicant. Strict lending approves only low risk, normal adds medium and loose approves
everything; any strictness declines the loan if central bank reserves, minus any pending cash
order, would drop below the player's minimum reserve. Approved loans move money from reserves
into a loans asset account at the current loan rate, fixed for the life of that loan — vault
cash is never lent. Every midnight afterwards the loan repays interest on the outstanding
balance plus an equal daily share of the principal, with the final day taking the remainder.
Some loans are secretly drawn to default on a day of their term — riskier borrowers far more
often — and on that day there is no payment and the outstanding balance is written off. The
player sets the loan rate (which also drives how many applicants arrive, relative to the rival
rate), the strictness and the minimum reserve. Early repayment, player decisions on individual
applications and other loan types are still out of scope.

## Planned design (not built yet)

This section records the intended multi-branch design direction. None of it is implemented yet.

### Agreed

- The player starts on a region map. The starter town is open; bigger areas are visible but out
  of reach. Each area has residents (the most customers it can give), wealth, rival share and
  plot prices. The starter town has about 2,000 residents, most with the rival. Customers are a
  limited pool, won and lost on rates, service and trust.
- A branch cannot open until it has a banking hall (front door, counter, chair, queuing space),
  a vault (vault door, safe), a records office (desk, chair, filing cabinet) and a teller. The
  player then presses Open for business.
- Services are switched on individually, each with a rate or fee. Local level: current accounts,
  savings accounts, personal loans. Town level: fixed-term savings, business accounts, safe
  deposit boxes. Regional level: mortgages.
- Growth: fill the first branch, then open more once the town is saturated or the next licence
  is earned.
- Shared by the bank: money, rates, products, trust, licence. Per branch: building, staff,
  vault cash, queues, customers. Cash moves by van. Trouble in one town can spread.
- The player designs branches, can reuse a saved layout, and can hire a branch manager for daily
  running. All branches keep running while the player views one.
- No final win screen. Licence levels (local, town, regional) are the goals.

### Agreed county design, not built

Names and numbers are placeholders. None of this is implemented in the current milestone.

- The start screen is a county map. Ashcombe is the start town (about 2,000 people, a market
  town with a bit of everything); Saltby-on-Sea has about 5,000 retired people with many savers
  and little borrowing; Stourton Mills has about 6,000 working people who want loans and are
  riskier; Hartwell Park has about 3,000 wealthy residents, mortgages and fussy customers;
  Kingsford city has about 40,000 people, needs a regional licence, and has big money and big
  rivals.
- Towns differ so branches can do different jobs: one town's deposits can fund another's loans,
  with cash moved by van.
- Each town's people are a fixed pool split between the player and the rival Castlegate Building
  Society. Each day a few switch based on rates, queue times and trust. Visitors come from the
  player's share.
- Start flow: see the county, click Ashcombe, see its people, the rival's share and two plots �
  a small, pricey High Street plot with more passers-by, or a big, cheap, quieter edge-of-town
  plot � then pick one and build.
- Locked towns stay visible and show the licence needed.
- First version: only Ashcombe playable, the other towns shown, shared population, one simple
  rival and two plots. Second branches come later.

### Proposed, may change

- Playing well means balancing cash, cushion (own money compared with money lent) and trust.
- Losing: a bank run (fast) or the regulator (slow), each with a warning, time to act and a way
  out. Luck can start trouble; the player's earlier choices decide whether it ends the bank.
- Money will be retuned so sensible play earns steadily and a first expansion comes within the
  first hour.
