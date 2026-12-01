# Reserve design context

Reserve (working title) is a 2D top-down management game about running a bank, inspired by
Prison Architect's building style. The player starts on a county map, chooses and buys a
plot, then draws buildings and fills them with items to make valid rooms.

The player runs a small regional bank in a fictional British town. They choose accounts and
rates, lend out deposits, and try to survive bank runs if cash runs short. Later milestones may
add a regulator with licence tiers, richer rivals, more towns, and further kinds of land and
property. All branches share one balance sheet.

The intended tone is light tycoon on top with believable banking underneath. The simulation
should therefore remain legible and deterministic even when the presentation becomes more
playful.

## Current banking rules as built

The bank can offer savings accounts, current accounts and personal loans as separate services.
New banks start with savings on and the other two off; switches prevent only new customers or loan
applicants, so existing products and already scheduled joiners continue. The bank starts with
£150,000 in central-bank reserves. Reserves earn 1% annually; savers are paid the
player-controlled savings rate. That rate starts at 2%, can move from 0% to 10% in 0.25% steps,
and is compared with a fixed 2% rival rate. Savings interest uses exact integer pence with
remainders and posts at midnight for the day that has just ended. Current accounts pay no
interest and charge a weekly fee set from £0 to £3 in £0.25 steps, starting at £1; Castlegate's
fee is fixed at £1. At every seventh midnight after opening, each current account pays the
smaller of the fee and its balance into fee income. The bank's money is reserves plus vault cash
minus all customer deposits.

Vault cash is physical cash available for withdrawals in one branch. Each branch has its own
vault cash account, and each reachable safe in a valid vault in that branch holds £100,000. Cash
above that branch's capacity moves back to reserves. Ordering cash uses reserves and is delivered
at the next 08:00 in branch list order, subject to remaining reserves and free space in that
branch's vault; one order per branch is pending at a time and can be replaced or cancelled.
Deposits enter the customer's branch vault, and withdrawals and closures are paid only from that
vault. Wages and construction spend reserves first and the relevant branch's vault cash second;
debug spending uses reserves then vaults in branch list order, while refunds go to reserves.

Savings and current accounts share filing capacity: 100 accounts per filing cabinet in a valid
office, up to the town limit of 2,000 and any player-set limit. Savings applicants are attracted
by the savings rate and make first deposits of £100 to £2,000; current applicants compare the
weekly fee with Castlegate's and deposit £50 to £800. Existing holders visit occasionally, pay in
or withdraw product-sized amounts fixed on arrival. Account closures come from Castlegate
switching rather than random holder decisions. Withdrawals and closures are refused in full when
the vault lacks cash. These are placeholder systems, not final economic balance: confidence,
bank runs, winning and losing are still out of scope.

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

## Region map and plots as built

A new game opens on a plain-shape county map. No world exists and no game time passes there;
keyboard shortcuts for the game do nothing until the player starts. Five towns are visible:
Ashcombe (2,000 people, a market town with a bit of everything) is open now; Saltby-on-Sea
(5,000 retired people, many savers and little borrowing), Stourton Mills (6,000 working
people who want loans and are riskier) and Hartwell Park (3,000 wealthy residents, mortgages
and fussy customers) require a Town licence; Kingsford (40,000 people, big money and big
rivals) requires a Regional licence. Locked towns can be selected and read, but cannot start.

Only Ashcombe can start. Its details show that Castlegate Building Society initially has all
2,000 people as customers at 2.00%, and that starting cash is £150,000. Ashcombe offers two
permanent plots:

- High Street - 24 x 18, price £30,000, and 30% more expected joiners;
- Edge of town - 40 x 30, price £5,000, and normal expected joiners.

Buying either plot posts a separate `Plot purchase` transfer from central-bank reserves into a
land asset account, leaving £120,000 after High Street or £145,000 after Edge of town. The
branch records the plot permanently and the game starts with that grid size and the same seed
as before. The Town panel shows the plot name and joiner effect.

## Town and rival customers as built

Ashcombe has 2,000 people. Every deposit-account customer banks with the player for either or
both products; everyone else is counted with Castlegate Building Society, whose savings rate is
fixed at 2% and current-account fee at £1. Trust is a
whole number from 0 to 100 and starts at 40. A branch does not trade until the player completes
its opening checklist and presses Open for business: banking hall with a working teller counter,
usable vault, records office with a filing cabinet, and a hired teller. Opening is permanent.
After opening, a branch is trading only while it still has a usable vault, usable counter and
hired teller; the bank trades when at least one branch is trading and it has filing-cabinet
account capacity. Until opening, the branch receives no visitors of any kind. The screen shows a
minimisable opening checklist card, removes it after opening, and reports "Open. Customers can
join from tomorrow." The Services panel switches savings, current accounts and personal loans,
moves the savings-rate control from Bank, and sets the current-account fee.

Each midnight, refused withdrawals reduce trust by 3 each, capped at 30; otherwise a trading bank
gains 1 trust, or 4 below 30. Service pools the last three days with counter visits: unhappiness
is the share who gave up, were turned away or were unserved, and average wait is total waiting
time divided by served customers. Each product's appeal multiplies its price factor by shared
service and trust. Savings keeps its rate factor; current accounts use
`1 + 0.4 x (Castlegate fee - player fee)`, clamped from 0.2 to 2.5. Nightly joiners come from
Castlegate customers only while the corresponding service is enabled. Each product's expected
count is 0.4% of those customers multiplied by its appeal and by the best joiner factor among
trading branches (1.30 on High Street, 1.00 at Edge of town). There are no joiners while no
branch is trading, including when filing-cabinet capacity is zero. Nightly leavers are chosen
from each product's accounts whether that service is on or off, with extra losses while trust is
below 30 and a 15% cap; plot choice does not alter leavers. Fractional people are rounded by
seeded chance. Joiners and leaving accounts receive product-tagged visits in the 09:00-16:30
arrival window, with peak minutes twice as likely.

Joiners open the product carried by their visit. If they cannot open one, they stay with
Castlegate and count as a lost joiner. Leavers close that product's account for its balance at
arrival; if refused or unserved they keep the leaving flag and return the next day. Routine
holder visits happen once per account across the bank, never once per branch, and leaving
accounts do not make them; current accounts visit at 0.4 per day, twice the 0.2 savings chance.
Visits choose an opened branch with the seeded PRNG; joiners choose only opened branches with
usable vaults.

## Planned design direction

This section records the intended multi-branch design direction. Some county-map and plot
foundations are now built; licences, extra towns, services, cash vans and branch-management features are not.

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

### Agreed county design

The current map shows the five agreed towns with placeholder shapes, population, one-line
character and licence requirement. Only Ashcombe is playable; locked towns remain readable.
Each town's people are intended to be a fixed pool split between the player and the rival
Castlegate Building Society, won or lost on rates, queue times and trust. Ashcombe already
works that way with Castlegate starting with all 2,000 people.

The built start flow is: see the county, click Ashcombe, compare the small pricey High Street
plot with the large cheap Edge of town plot, buy one and build. Future versions may let the
player start elsewhere, buy additional land and run second branches. Towns should differ so
branches can do different jobs: one town's deposits can fund another's loans, with cash moved
by van.

### Proposed, may change

- Playing well means balancing cash, cushion (own money compared with money lent) and trust.
- Losing: a bank run (fast) or the regulator (slow), each with a warning, time to act and a way
  out. Luck can start trouble; the player's earlier choices decide whether it ends the bank.
- Money will be retuned so sensible play earns steadily and a first expansion comes within the
  first hour.
