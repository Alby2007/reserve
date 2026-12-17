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
£150,000 in central-bank reserves. Reserves earn 2% annually; savers are paid the
player-controlled savings rate. That rate starts at 2%, can move from 0% to 10% in 0.25% steps,
and is compared with Castlegate's savings rate, which starts at 2% but moves under its own
review rules. Vault cash still earns nothing; this is deliberate,
so cash handling and liquidity management retain a cost. Savings interest uses exact integer
pence with remainders and posts at midnight for the day that has just ended. Current accounts pay
no interest and charge a weekly fee set from £0 to £3 in £0.25 steps, starting at £1; Castlegate's
fee starts at £1 and moves under the same review rules as its savings rate. At every seventh midnight after opening, each current account pays the
smaller of the fee and its balance into fee income. The bank's money is reserves plus vault cash
minus all customer deposits.

Vault cash is physical cash available for withdrawals in one branch. Each branch has its own
vault cash account, and each reachable safe in a valid vault in that branch holds £100,000. Cash
above that branch's capacity moves back to reserves. Ordering cash uses reserves and is delivered
at the next 08:00 in branch list order, subject to remaining reserves and free space in that
branch's vault; one order per branch is pending at a time and can be replaced or cancelled.
When the vault is needed sooner, a rush delivery moves cash from reserves to the vault in exactly
two hours at any time of day for a flat £500 fee, charged up front alongside the amount; the cash
rides in transit — still the bank's money — until it lands, and whatever the vault cannot hold
returns to reserves. Rush deliveries are independent of the morning shipment and the standing
cash rule, one in transit per branch at a time.
A branch can also carry a standing cash rule — a minimum and maximum band for the cash that should
stay in the vault once the morning drawer refills are complete. New branches start with the rule on
in auto: the band is the busiest of the last seven completed days' counter withdrawals rounded up to
£500, never below £3,000 nor above half the vault capacity, with the maximum at twice the minimum,
re-read weekly in the 08:00 cash cycle so it grows and shrinks with real demand; withdrawal notices
start on in auto too, the threshold re-read from the 90th-percentile balance on the same weekly
check. Auto never acts before the branch opens or while there is no safe, so a new game pays no
transit fee on day one. Typing a band or a threshold takes that half manual — the two are
independent — switching the rule off is a manual choice, and Use auto hands either one back,
recomputing straight away. One log line reports a week where the band moved; quiet weeks say
nothing. Each morning at 08:00, after any shipment the player scheduled, the rule first allows for the cash
the staffed drawers are about to draw, then collects or orders on the same delivery rail and transit
fee so the post-refill vault settles at the band midpoint; idle vault cash is shown as what it costs
per day in forgone reserve interest. The panel
also shows what a typical day and a busy day withdraw — the median and maximum of the branch's
last seven completed days — and warns when the rule's minimum (or, with the rule off, the vault
cash itself) sits below a busy day, so a cash shortfall is visible before the first refusal. Both
figures count cash actually paid at the counter, which the daily cash limit and an account's own
balance can reduce below what customers set off to take — the rule's floor is a margin against
cash that can really be demanded, not against demand the counter never honours.
The first refused withdrawal of a day raises a strong alert in the header.
When reserves still cannot cover the book, the bank can borrow from the central bank against its
loan book, credited straight into reserves at a penalty rate six points above the reserve rate,
interest charged daily and capitalised into the debt when reserves cannot cover it. Safer loans
count for more as security — 60% of a low-band loan's outstanding amount, 50% of a medium one and
30% of a high one, by the band the bank priced it at — and defaulted loans count for nothing. The
loan is for 14 days. On the due day the central bank rolls over a solvent, covered loan; calls the
shortfall from a solvent bank whose loans no longer cover the debt; and calls everything from a bank
that can't meet its debts. A call gives three days to repay, after which the central bank takes
loans, lowest band first and oldest first, to cover what is unpaid; the bank loses the rest of
each loan's value. That usually drives net worth down and brings the insolvency warning. The central
bank will not lend to a bank under an insolvency warning or with an open call. While anything is
owed no new loans are approved, and the first draw of an episode costs trust in a soft or slumping
economy — needing help is visible. The Bank panel shows the available limit, the amount owed, its
daily cost, when it is due, the security value, and warns before a draw that would carry stigma.
Deposits enter the serving counter's desk cash, not the vault directly: each teller counter
holds real money in its own ledger account, and withdrawals and closures are paid out of that
drawer. The drawer's band — capacity and float — is player-tunable per counter in stepped
values through the counter's inspect panel, with validation that the float stays below the
capacity; shrinking capacity below the cash already in the drawer never destroys money, the
desk simply sits over-capacity until ordinary overflow trips drain it. Tellers physically
carry cash between desk and vault — every trip restoring the drawer
toward the middle of its band rather than either bound, so a completed trip never primes the
opposite one: refilling to mid-band on arrival, ferrying the excess above mid-band when deposits
fill the drawer, fetching the shortfall plus restoration to mid-band when a withdrawal exceeds
the desk, and emptying the drawer into the vault before leaving at night. Cash in transit sits in a per-teller carried account so the double-entry
invariant holds at every step. The vault door is the first functional door: it blocks passage
while closed, grinds open slowly for a waiting teller, holds open while the vault is occupied or
a trip is in progress, and quick-closes once empty; safes take their own slow-open/quick-close
timings. There is no softening of missing vaults, safes, or paths — trips stall and service
halts until the player fixes the layout. Customer behaviour never freezes for an absence: walking-in customers keep walking to their queue places whether the counter is staffed or not (they cannot see the empty counter from outside), queued customers wait on their ordinary patience, and a customer mid-service when the teller steps away has that service interrupted and restarted on return — the same rule shift-end already used. The vault end always accepts carried cash: capacity
there is enforced by the standing overflow-to-reserves sweep, exactly as before — the physical
counterpart of inbound armored-car deliveries running in reverse — so a full vault clears
itself rather than deadlocking. Wages and construction spend reserves first and the relevant
branch's vault cash second; debug spending uses reserves then vaults in branch list order, while
refunds go to reserves.
The header and Bank panel distinguish vault cash from cash sitting in teller drawers, and also
show cash on hand — vault plus drawers, excluding cash being carried. The standing cash rule
is labelled as cash to keep in the vault after drawers are filled and shows the current drawer
total beside the band inputs. The drawers-short warning looks ahead to tomorrow morning: once the
staffed drawers have emptied back into the vault overnight, it warns when that cash still could not
fill every staffed drawer to its refill target. It does not expose the calculation as a formula.

Savings and current accounts share filing capacity: 100 accounts per filing cabinet in a valid
office, up to the town's population and any player-set limit. Savings applicants are attracted
by the savings rate and make first deposits of £100 to £2,000; current applicants compare the
weekly fee with Castlegate's and deposit £50 to £800.

Residents are paid by livelihood on the real calendar: trades and shops weekly on Friday, public
jobs and farming on the last day of the month. Pay size is a livelihood base scaled by hidden
means, varied week to week — a small wobble for trades, good and bad market weeks for shops, a
seasonal curve for farming that is lean in winter and fat in late summer — and while a livelihood
shock is in force its group's pay drops 30%. Pay arrives by transfer from the rest of the town
into the current account, so it never needs a counter visit; the share of pay taken in cash
(none for public jobs, a fifth to a quarter for the working livelihoods) is paid in over the
counter on payday instead. Spending leaves the same way every night — bills and shopping by
transfer, never taking an account below zero — except the cash share of spending, which is why
people come to the counter at all: a working resident draws cash for the week around payday
(Friday is genuinely busy, with the exact day spread per resident across Friday to Sunday), and
monthly-paid residents draw on the 2nd and the 17th. On payday a standing order sweeps what the
current account holds above a buffer into savings; a better savings rate than Castlegate's
enlarges the order, and a worse one leaks part of it out of the bank to savings held elsewhere.
Savers with no current account here save straight from pay the same way. A resident partly paid
in cash keeps that share of their saving as cash too: they bring it to the counter, passbook
style, instead of sending it by standing order — whether or not they also have a current account
here — and when one week's worth is not worth a trip they bring several weeks' worth at once,
on payday or one of the two days after it. Savers also drop in now and then for something
small: roughly one visit in forty days each, half of them paying in a little cash and half only
checking a balance, which adds people to the queue and uses teller time without moving much
money. Now and then a saver comes in to take out a larger sum for a purchase — rare, a third to
most of the balance — and savers in a shocked group do it more often and larger, which carries
the old saver-pressure behaviour. Big withdrawals stay cash at the counter by design: a saver
walking in for a large sum is a pressure the player plans for with the cash rule, notices and
daily limit. Every counter visit carries its reason in its kind, and the hover shows it on the
line directly under the person's name — the real amount, the person's pronoun and dates as
dd/mm/yy: "Opening a savings account", "Closing her current account", "Applying for a £4,000
loan", "Moving £250.00 of his savings to Castlegate", "Collecting £2,500.00 booked on
03/02/26", "Paying in £120.00 of savings", "Checking her balance", "Withdrawing £6,200.00 from
savings". Loan proceeds land in the current account and nightly repayments come back out of it.
A borrower puts the loan first: whatever they would normally spend is cut by the day's
repayment, the account keeps every repayment that falls due before pay next lands, and spending
and saving come after.
What the account still cannot cover arrives from outside and is counted as a shortfall — a loan
larger than a worker's whole pay cannot be repaid from wages however carefully they budget — and
a Castlegate loan to one of your customers drains their current account here and the reserves
with it.

The counter never pays out more than the account holds at the moment of service: a withdrawal
is capped at the current balance, a closure pays exactly the current balance, and if nothing is
left the visit ends unpaid without counting as a refusal, because the bank is not short of cash
— the account is simply empty. Account closures come from Castlegate switching. Withdrawals and
closures are refused in full when the serving desk lacks cash and no fetch can cover them.
Confidence and bank runs interact with these flows but do not replace them. Winning is also
still out of scope.

Teller counters are two tiles wide like office desks and face their staff side: a chair one tile into the faced direction of either half staffs the counter, while customers interact at the anchor tile's opposite side. A chair never serves two workstations at once: the counter or desk placed first keeps a shared
chair, and the other one does not work — the same goes for queue floor tiles, which each belong to
one desk line at most.

Loan officers work at loan desks in valid offices: a desk with a chair in front — the side it
faces toward — for the officer, and a chair behind for the applicant. The waiting line runs from
the rear chair straight back through free floor tiles, one applicant per place, so offices with
short lines turn applicants away once full. Applicants never walk through or wait on chairs
other than the rear chair of the desk they are heading for, and they enter offices only while
those offices have a working loan desk. They visit during opening hours, queue separately from savings customers, and sit through a
base 20–40 minute interview before officer speed is applied.

Staff are no longer assumed identical in the simulation model. Every hired teller has integer
speed and friendliness ratings from 0 to 100; every loan officer has accuracy and speed. Rating
50 is the baseline employee and exactly preserves the original behaviour. Officer accuracy
changes how often the noisy interview assessment is correct (40% at rating 0, 60% at 50, 90%
at 100). Officer speed changes the 20–40 minute interview length and teller speed the 4–10
minute service length, from 140% duration at rating 0 through 100% at 50 to 60% at 100.
Customers wait longer when friendlier tellers are on shift: teller patience scales from 80% at
rating 0 through 100% at 50 to 130% at 100. Staff also carry a rarity label and a wage fixed
at hire. The wage curve is deliberately provisional and uncalibrated: base wage x rarity
multiplier (100%/110%/125%/150% for common/skilled/rare/legendary) x a small stat factor,
1 + 0.004 x (average rating - 50), rounded to whole pence. Common 50/50 staff still cost
exactly £80 and £120 per day. Players choose from three deterministic candidates per role:
candidates have names, cosmetic look seeds, rarity, ratings, wages and eight-day availability;
they can be hired or passed, and empty slots refill after role-independent hire/pass/expiry
delays. Direct anonymous/profile hiring remains only a dev and measurement-harness seam.
The staff panel presents each role's three slots as rarity-bordered portraits with keyboard
selection, shared Hire/Pass actions and informational hover cards. Portrait art is cosmetic and
local-only; without it the menu uses flat rarity-coloured initials.

At the end of each interview the bank decides the application. The applicant walks in with an
ask: wealthier borrowers ask for more — hidden means scales the ceiling from a few thousand
pounds up towards the £25,000 maximum — and a booming local economy lifts every ask while a
slump shrinks them. As a rough shape, low-risk applicants average around £10,000, medium around
£8,000 and high-risk around £5,500 in a steady economy, always in whole hundreds and never
below £1,000. The bank never simply meets the ask: the player caps how much the bank will lend
in a single loan per risk band, and the offer is the smaller of the ask and that band's cap.
The term (28, 56 or 84 days) is drawn for each applicant; their hidden creditworthiness — low,
medium or high — is theirs for life, and the interview only ever produces a noisy assessment
of it. Strict lending approves only low risk, normal adds medium and loose approves
everything; any strictness declines the loan if central bank reserves, minus any pending cash
order, would drop below the player's minimum reserve once the offered amount goes out. Approved loans move money from reserves
into a loans asset account at the quoted risk-band rate, fixed for the life of that loan — vault
cash is never lent. Every midnight afterwards the loan repays interest on the outstanding
balance plus an equal daily share of the principal, with the final day taking the remainder.
Every approved loan secretly carries a stress value and a trouble day of its term, both drawn
at approval. When the trouble day arrives the loan is tested once: it defaults if its stress
value is below the borrower's stored base default chance, scaled by the local economy on that
very day (strong ×0.75, steady ×1, soft ×1.3, slump ×1.8); otherwise it is never tested again.
For a borrower from the register that stored base is the true creditworthiness class chance — 2% low,
6% medium, 18% high — multiplied by a hidden adverse-selection factor read from the borrower's
raw, pre-shift rate tolerance: 0.67 at the bottom of the tolerance range, exactly 1.0 on
average and 1.33 at the top. The legacy walk-in seam with no resident behind it keeps factor 1.0. This does
not change the mean default rate of any creditworthiness class across the whole town, though
a rate-selected loan book can still skew high or low; within each class, the borrowers most
willing to accept a high rate are the worse risks. On a default there is no payment and the
outstanding balance is still written off in full, so a slump turns marginal loans into losses
and hits the riskier bands hardest. At midnight the game pauses and announces the total written
off — separately, or inside a regulator card opening at the same midnight — while making clear
that the loss came out of the bank's own money and may later be partly recovered. That is not the end of the debt. At approval every loan
also receives hidden recovery noise and a whole-day recovery delay of 7–42 days. When the delay expires, part
of the written-off balance is recovered according to the borrower's hidden means, that noise,
the local economy on the due day, and a 20% collection cost. The recovery posts as central-bank
reserves plus separate `recoveries` income; it never reduces the original `loan-losses` expense,
so the written-off and recovered parts of the story both stay visible. Many defaults recover
nothing or very little and a few recover much more, but never more than the write-off. The
player sets three loan rates — low, medium and high risk, always ordered low ≤ medium ≤ high —
plus a per-band loan cap, strictness and the minimum reserve. The Lending panel warns when a
cap accepted by the current strictness exceeds the bank's own money; it does not block lending. The low rate is the advertised "from" rate the town
uses when deciding whether to borrow at all; the panel counts the borrowers currently in the market
— a resident enters the market when either bank's advertised low rate is within reach, since a
borrower compares the cheapest money in town against what they will personally pay — against
everyone who would ever borrow. Most of the town never does at any rate, so
raw population would read as untapped when the market is saturated. The panel also totals both
directions of the cross-lending the choice produces: how much of the bank's own loan book
is lent to
residents who still bank with Castlegate, since affiliation never gates applications, and how much
Castlegate lends to the bank's own customers. After the interview and the bank's strictness/reserve
checks, the applicant is quoted their decision band's rate; a prior defaulter is always quoted
high. If the quote is above what they will personally accept, they decline the terms, no loan
is made, and they cool off for 14 days. There are no collections controls. Early repayment, player decisions on individual applications and other loan types are
still out of scope.

Loan demand is a population, not a tap. Ashcombe is a register of 2,000 residents at the
start, and about one in seven of them — 15% at creation, so roughly 300 people — carry a hidden
would-ever-borrow flag, the share calibrated to match the retired latent pool of 300. Every resident has a
hidden individual rate threshold drawn triangularly around the rival
rate. Hidden creditworthiness shifts that tolerance upward by +150bps for medium-risk and
+600bps for high-risk borrowers (clamped at the 2,000bps command maximum), because riskier
borrowers have fewer alternatives; this is a deterministic transform, not another random draw.
A flagged resident is in the market while the cheaper of the two advertised low rates is at or below their effective threshold, and
each in-market resident independently decides whether today is the day they apply — so demand
is lumpy and uncertain even at a fixed rate.

Castlegate lends too. The society interviews its applicants off-screen with a journeyman's
accuracy — right about half the time, where the player's officer varies — applies its own
cautious rule of lending only to applicants it reads as low or medium risk, and remembers:
its own high reads bind it for the same ninety days. The two banks' records are separate —
Castlegate never sees the player's assessments and the player never sees its — so a borrower
turned away at one bank is a fresh face at the other, and some of them cross the street: a
resident whose application fails at one bank sometimes tries the other soon after, the more
impatient and bargain-minded ones much more readily than the loyal. The society's rates are
its own, a low and a medium band keyed to the town, opening a half point above the player's
default — a sleepy society pricing in its caution, and the level measurement settled on; it lends the same amounts on the same terms, its borrowers are hit by the same
livelihood shocks, and it never runs out of money and never fails. It is not a person: the
interview is a decision, a bookkeeping entry and nothing else — no queue, no desk, no
complaint when it says no.

Which bank an applicant walks into is a choice, not a coin flip. The borrower weighs the
advertised lowest-band rates first — cheaper money pulls, and the bargain-hunter feels the
pull far more strongly than anyone else — then everything else: people stick with their own
bank, the loyal most of all; the bank the town trusts draws the worriers; and the impatient
go where the queue moves faster. The player only ever sees the ones who chose them: the rest
walk into Castlegate's part of the woods and are decided there. A loan at either bank removes
the borrower from the market entirely; repaid borrowers return after a cooling-off that starts from 90 days scaled by
personality (loyal borrowers return sooner), by relationship (each successive repaid loan shortens
it) and by the town economy on the repayment day, rounded to whole days and bounded between
21 and 120 days — the average first return is about 55 days in a steady economy; applicants who decline the quoted
rate return after 14 days; defaulters return only after a 730-day cooling-off.
More residents come to consider borrowing at a rate the bank earns: a base trickle of 0.3 per day in
expectation, scaled up by the trust the bank has built (no effect at the starting trust) and by
the town economy — more conversions in a strong economy, half the rate in a slump — never more than
one a day, never more than a 95% daily chance, and the conversion never pushes the count past a
ceiling of 600 flag-holders,
so demand grows but can never become infinite. Growth now means an existing resident starts
considering a loan, never a new person being invented; newcomers can arrive carrying the flag
too, at the same share, whatever the count. The practical shape:
cutting the rate activates diminishing segments of the town, and sustained aggressive lending
visibly saturates the market.

Every borrower also carries a hidden creditworthiness — low, medium or high, drawn once for
life — which sets their class base default chance before the adverse-selection multiplier
described above, and a hidden means score from 0 to 1.
Means is loosely correlated with creditworthiness but noisy, so low-risk defaulters usually —
not always — have more recoverable wealth than high-risk defaulters. Means also decides how
much they ask for in the first place: the wealthy borrow big, so a low-risk applicant's large
ask is often exactly the business the player wants — within the caps. Neither hidden trait ever
appears in the UI, player-facing exports or logs. The interview never reveals creditworthiness: the
officer's assessment is noisy evidence, right only about six times in ten and wrong in both
directions, no matter how often the same person applies. What the bank shows everywhere is the
assessment, never the truth. And the bank never forgets: every past assessment and every loan
outcome is remembered per borrower — per bank, each bank's file its own — and the player's file
is shown inline in the application log. The memory belongs
to the person, not the product: a saver who later applies for a loan is underwritten with
everything the bank already knows, and a borrower who opens an account afterwards is the same
face at the counter with the same record behind them. The memory binds,
too: under normal and strict lending, anyone this bank has rated high risk within the last
ninety days is treated as high risk whatever today's interview says — the file is the bank's
own: a high read in Castlegate's memory is no evidence here, exactly as the player's file is
invisible to the society — one lucky re-interview
no longer washes a bad record clean, and the application log says so ("Declined: rated high
risk on 09/02/26"). Loose lending never consults the memory. Defaulters return
to the market after two years — but the bank remembers, and a prior defaulter is treated as
high risk whatever the latest assessment says, so only loose lending will touch them.

The Today panel — headed "Today so far / Yesterday", because loan, savings and reserve
interest only post at midnight and the running day reads as a loss almost every day however
well the bank is doing — adds the bank's own money up per day under a Money heading: income,
wages, other costs and profit — income minus every cost — each in the same today and yesterday
columns as the other rows. The profit row is always labelled Profit and carries the sign in
the amounts themselves: a loss reads "-£200.00" in red, a gain green, so two days of opposite
fortunes never need the label to disambiguate them. A note under the heading says the same in
words — today so far, interest is added at midnight — and the income hover repeats it. Income covers loan interest, reserve interest, account fees and loan recoveries; costs
cover wages, savings interest, cash delivery and rush fees, emergency loan interest, loans
written off, loans taken by the lender and losses on things sold; anything else falls into an
"other" bucket so the rows always add up, and hovering income or other costs lists what is in
them. Building and buying furniture are not costs here — they turn money into the building, so
the player's money does not change — exactly as the ledger already treats them. Under the four
rows, one line totals the completed days so far, up to seven: "Last 7 days: £1,640 profit, £234
a day", using the real elapsed count in the first week, because single days swing with paydays
and write-offs and the week is the honest answer to whether the bank is making money. The Staff
panel opens with the same idea compressed to one line — the total daily wage bill of everyone
hired, including staff waiting to start but never candidates.

The header never changes shape: two fixed rows — figures above, then the panel buttons, the
speed controls and one warning slot — so no message, warning or lengthening figure can move a
button under the pointer or shift the panels anchored below it. The first row never wraps; when
width runs out the least important figures hide entirely rather than squeeze — the queuing count
first, then the gave-up and served counts (all duplicated by the scene and the Today panel), then
tomorrow's forecast — while the day, the clock and the money figures are always shown whole.
Everything that comes and goes — the crisis warnings, the filing warning, alerts and routine
messages — competes for the single slot after the speed controls: the most serious shows with a
count of the rest ("Run on the bank (+2 more)"), hovering lists them all in full, and clicking a
countdown warning still reopens its card or panel as before. An ordinary message clears after ten
seconds of real time whatever the game speed; alerts stay until replaced.

Filing space is the one capacity the bank runs out of in ordinary growth, so the header watches
it: from 90% of cabinet capacity a short amber count ("Filing 362/400") appears in the header's
warning slot, turning red ("Filing full: turning
new customers away") the moment the cabinets are
full and joiners really are refused. The first time the cabinets fill, and again each time they
fill after more space is added, a card says so in plain words with the fix — a filing cabinet
in a valid office, at the real price and size — and deliberately does not pause: full cabinets
are a slow problem the player can fix in build mode at any pace. A player who capped accounts
themselves in Services never sees either warning: they chose that number, and the warning is
about the cabinets, not their choice.

## Dates as shown

The simulation counts plain day numbers and every rule (paydays, market days, seasons, loan terms,
interest) stays counted in days. The player sees dates instead: day 1 is 01/01/26, written
dd/mm/yy with real month lengths and leap years (day 790 is 29/02/28). Dates appear wherever a day
is a point in time: the header, town log lines, Castlegate's offer end ("until 14/03/26"),
application rows and credit-memory wording, the closed-bank and administration cards, and save
names and rows. Lengths of time ("14 days", "in 5 days") stay as numbers of days. Log lines written
before the change, in old saves, keep their stored "Day N" wording.

## Region map and plots as built

A new game opens on a plain-shape county map. No world exists and no game time passes there;
keyboard shortcuts for the game do nothing until the player starts. Five towns are visible:
Ashcombe (2,000 people, a market town with a bit of everything) is open now; Saltby-on-Sea
(5,000 retired people, many savers and little borrowing), Stourton Mills (6,000 working
people who want loans and are riskier) and Hartwell Park (3,000 wealthy residents, mortgages
and fussy customers) require a Town licence; Kingsford (40,000 people, big money and big
rivals) requires a Regional licence. Locked towns can be selected and read, but cannot start.

Once a branch is running, the header's Map button reopens the same county map as a visit rather
than replacing the branch. Ashcombe is ringed as the player's branch and reports its live
population plus how many people bank with the player or Castlegate; other towns are selectable
only for their licence and character information. The visit has no plot, regulator, start or
save controls. Return to branch or Escape closes it. While it is open the simulation clock is
stopped outright and branch input is disabled; because the branch screen stays mounted
underneath, camera, panel, tool, speed and the autosave timer are all exactly as they were on
return.

Only Ashcombe can start. Its details show that Castlegate Building Society initially has all
2,000 people as customers at 2.00%, and that starting cash is £150,000. Ashcombe offers two
permanent plots:

- High Street - 24 x 18, price £30,000, and 30% more expected joiners;
- Edge of town - 40 x 30, price £5,000, and normal expected joiners.

Buying either plot posts a separate `Plot purchase` transfer from central-bank reserves into a
land asset account, leaving £120,000 after High Street or £145,000 after Edge of town. The
branch records the plot permanently and the game starts with that grid size and the same seed
as before. The Town panel shows the plot name and joiner effect.

## Controls as built

The game is always in exactly one of two states: neutral inspect mode (no tool armed) or an
active build tool. Neutral is the default when a new game starts — no stray click can build
anything — and is the absence of a tool rather than a menu entry. In neutral the map ignores
clicks and drags for building — but a click on a teller counter pins open its inspect panel,
where the counter's cash band (capacity and float) can be read and adjusted in steps; the panel
closes on its ×, on Escape, or on a click anywhere else. R does nothing, no category is
highlighted, the rail reads `Inspect`, and
hover inspection (room requirement popups, person hover text) keeps working. Neutral is entered
three ways: clicking the active tool's entry in its flyout toggles it off; Escape is layered,
closing an open flyout first and otherwise deselecting the active tool, one layer per press; and
a clean right-click on the canvas deselects, while a right-click that cancels an in-progress
drag takes precedence and never deselects. The camera pans only with the keyboard (WASD and
arrow keys) — no mouse button or drag pans. Escape is a universal back-out: because tools are
read at event time rather than captured at drag start, deselecting mid-drag kills the drag, so
the release commits nothing. Construction flyouts are persistent palettes:
selecting a tool no longer closes them, and they close only through their category button,
their × control or Escape.

Build warnings as built: a placement is never refused for breaking a workstation, because
players rearrange layouts on purpose — but the game says what will break. While a build command
is hovered or dragged, the simulation compares the usable teller counters and loan desks before
and after the command's own plan; if any working counter or desk would stop working, the
placement ghost turns amber instead of green, each affected workstation is outlined in amber,
and the cursor text adds the verdict after the cost — "Stops a counter working: …", with the
real reason and, when several break, the count. Selling a counter's own chair warns about the
counter; selling the counter itself does not. Afterwards, every counter or loan desk that does
not work — whether broken or never finished — carries a small amber marker that clears as soon
as it works, and the header's counter figure gains a "not working" count while any counter is
down. Hovering a teller counter works on both of its tiles, the same as desks.

## Town and rival customers as built

Ashcombe is a register of 2,000 residents at the start, and every one of them banks with
exactly one of the two banks — the player or Castlegate, never both, never neither. Everyone starts with
Castlegate Building Society, whose savings rate and
current-account fee start at 2% and £1 and then move under its own review rules: every seventh
midnight the society judges the season just ended. It is a sleepy building society: a rule must
fire before it moves at all, it moves at most one step a season, and against a quiet bank
seasons can pass with nothing to answer. Losing enough customers to the player makes it compete,
but only when the player is winning on price: it raises its savings rate a quarter point only
if the player pays more, and cuts its fee 25p only if the player charges less — losing on
service alone it holds. When the pressure is off it eases competitive positions back toward
its normal 2% and £1 a step at a time in any economy. Downturn positions recover the same way
once the economy is no longer weak: a savings rate below normal rises one step and a fee above
normal falls one step, never past normal. A comfortable society in a weak economy still shaves
a little more cost, but only two steps beyond normal — savings no lower than 1.5%, fee no
higher than £1.50 — and a price already beyond that gate waits for the economy to improve
rather than recovering in the slump. The hard bounds remain 1% to 3.5% and 50p to £2. The same
seasonal meeting judges its lending: when more of its own customers borrowed at the player's
bank than the reverse and the player's advertised rate undercuts it, it may cut the low band —
the frontline rate the comparison is fought over — a quarter point, while the medium band
moves only through the easing and weak-economy rules — easing lifts a band sitting below its
normal rate, and a soft or slump economy lets it price in a step of risk premium, no more, so
a careful spell never walks the price away; each band is its own price and moves at
most one step, within its own bounds. Occasionally it runs a saver offer —
the then-current base rate plus a point for a fortnight — which tempts the player's own savers
toward leaving or moving part of their money but means nothing to people joining. While an
offer runs the Bank panel counts it: the rate line names the offer and compares the player's
rate with it rather than the base rate, and the line about what is pushing savers away can
name the offer itself, because both lines are about people leaving and leavers are what the
offer tempts. Bargain-hunting
savers facing a gap of at least half a point move a quarter to a half of their balance to
Castlegate in an ordinary withdrawal visit, the account staying open, at most once a fortnight
each. The Town panel shows Castlegate's current prices — savings rate, weekly fee
and the two advertised loan rates — and any offer, a season summary line and
the town log: joins, closures, part moves and the society's own moves, each with the day and a
short reason worked out from whatever drove it — or, when nothing drove it, no reason at all,
because people sometimes just move. The season summary only names a reason when more people
gave it than gave none. The Town panel also counts the population and how it splits between
the two banks.

The register is the whole of customer identity. Opening a first account with the player flips
the resident's bank; opening a missing second product changes nothing about it, and closing
their last account flips them back to Castlegate. Nobody is invented at the counter and nobody is counted twice:
one person holds at most one savings and one current account, and no two residents share a
full name. The town also grows slowly: at most one newcomer a night, at a one-in-three nightly
chance so the spacing is irregular, up to a cap of 2,500. A newcomer picks a bank by the
savings appeal in force at the arrival moment — the player's appeal against one unit of
Castlegate's, so a coin flip when the two appeals are level — and one who picks the player
comes in to open
a savings account the next day, as long as the bank offers savings and is trading. The choice
is an intention, not an affiliation: the newcomer banks with Castlegate until the account
actually opens, and if the visit never happens the choice lapses. Trust is a
whole number from 0 to 100 and starts at 40. A branch does not trade until the player completes
its opening checklist and presses Open for business: banking hall with a working teller counter,
usable vault, records office with a filing cabinet, and a hired teller. Opening is permanent.
After opening, a branch is trading only while it still has a usable vault, usable counter and
hired teller; the bank trades when at least one branch is trading and it has filing-cabinet
account capacity. Until opening, the branch receives no visitors of any kind. The screen shows a
minimisable opening checklist card, removes it after opening, and reports "Open. Customers can
join from tomorrow." The checklist also carries a suggested line saying what the bank is
offering: a new game starts with savings and current accounts on, at the default fee, and
personal loans off. The Services panel switches savings, current accounts and personal loans,
moves the savings-rate control from Bank, and sets the current-account fee; an existing save
keeps whatever its services were.

Customers are individual people — the town's residents, never invented at the counter. Every
account, pending visit and visitor belongs to one named resident with a personality: ordinary,
loyal, bargain, impatient or worrier. Personalities are drawn in 60/10/10/10/10 proportions
when the resident is created, so the town itself carries that mix and neither savers nor
borrowers are a separate draw. The nightly joiner pick chooses among the eligible residents
weighted by the price tilt alone — most personalities feel the normal price part,
bargain-hunters the bargain price part (0.8 price sensitivity instead of 0.4) — so at level
prices every eligible resident is equally likely and the joiner mix follows the town's real
composition. Impatient people have 0.6 times the usual patience. The Town
panel counts customers of each personality and mood band.

Each account has its own mood, an integer from 0 to 100 starting at 70, banded content (50+),
unhappy (25-49) and fed up (0-24). Quick service raises mood by 5; slow service loses 5; giving
up, being turned away or being unserved at closing loses 25; a refused withdrawal or closure for
short vault cash loses 40. Loyal people take half of every loss, rounded up. Mood below 70 rises
one point each midnight after the leaving rolls.

Nightly leaving is one seeded roll per staying account:
`0.004 / appeal^2 x mood factor + panic`, halved to 0.4 for loyal people. Appeal uses that
person's own price part; the mood factor is 1/2/4 by band; panic is 0.004 x (30 - trust), or
0.008 x (35 - trust) for worriers. If a product's chances total more than a nightly cap of its
staying accounts they all scale down to the cap — 15% in normal times, rising evenly to 30% at
trust 0 once trust falls below 20, so a run can move fast when the town is terrified. Leaving
still applies while a service is off.

Some days are busier than others: every seventh day starting on day 5 is payday (x1.4), every
seventh day starting on day 3 is market day (x1.15), all other days x0.9. Weather is fine 85% of
the time (x1.05) or bad otherwise (x0.75), drawn a day ahead so the player can order cash. Both
multipliers apply to routine account visits and loan applicants only, never to joiners or
leavers. The status bar always shows today's and tomorrow's day kind and weather.

The town also has a slow local-economy cycle with four plain conditions: strong, steady, soft
and slump. It changes at midnight through a seeded, persistent transition: steady is most
common, slumps are rarer and usually recover rather than lasting forever. The cycle is visible
only as a label in the lending and Today panels — no numbers or forecast. Underneath it scales
the loan book's risks and rewards: trouble-day default chances run from 0.75 times in a strong
economy to 1.8 times in a slump, recoveries pay best in strong times, and loan asks, the
trickle of residents starting to consider borrowing and repayment cooling-off all move with
it. It does not change deposit demand, customer
arrivals or any player-visible risk assessment.

Every person in town also earns their living somewhere, fixed for life: trades and works
(builders, cleaners, factory hands — 45% in Ashcombe, a working town), shops and market (25%),
public jobs (15%) or farming (15%). Most of the time this is invisible. But about once a
season — roughly one in 120 days on average, some years none, some two — bad news hits one
group hard: the works cuts shifts, a supermarket opens on the bypass, the council announces
cuts, the harvest fails. Usually the talk gets round first — three shocks in four are preceded
by a rumour a few days earlier, and about one rumour in three comes to nothing. While the talk
is unproven, loan officers are cautious about applicants from that group and sometimes read
them as riskier than they are; if the rumour fades, nothing else happened and the bank simply
turned some good borrowers away. When the news proves true, the group's borrowers really are
riskier for a while — a steady job is only steady until the employer shuts — loans already made
to them can go bad soon, new applicants read accordingly through the officer's ordinary judgment,
and the group's savers draw on their savings while times are hard. The town's mood tips down a
notch with the news. After a month the group's borrowers are back to normal. None of this costs
the bank any trust by itself — it is news about the town, not the bank — unless the withdrawal
wave that follows finds the vault empty. The player hears the rumour and the news as cards in
plain words, sees the loan book split by group in the lending panel with the troubled group
marked, and finds the town's mix and any live trouble in the Town panel. There is no control
that rejects a group outright; the officer's judgment and the strictness setting already do that
job, and the danger lives in loans already made.

Bad news costs trust straight away when it happens, clamped at 0: a regulator notice served 8,
an emergency loan called 10, the central bank taking loans 15, and an insolvency warning 20. And
a visible queue of people closing their accounts spreads fear: each midnight, if the day's
largest gathering of waiting account-closers passed 6 at once, trust falls by 2 per person over
it, up to 15 a night. Routine withdrawals, deposits and loan visits never count towards the
queue — a busy normal day cannot spread fear by itself. When at least a tenth of accounts — and
at least five in absolute terms — decide to leave in one night, or the closing queue passes the
threshold, the bank is in a run: the player is warned once, the status bar says so, and the run
ends after two consecutive calmer nights. A run is never a game-over by itself; it ends banks
only through cash running out and the insolvency that follows.

Each midnight, refused withdrawals cost trust in proportion to the share of withdrawal attempts
refused — the refused percentage of all attempts, ceiled, capped at 30 — so a few refusals in a
busy bank barely register while refusing everyone is catastrophic. On a clean day a trading bank
that is visibly recovering — a refusal within the last 28 days, and withdrawals being served —
recovers quickly: 6 trust below 30, then 3 up to 70, then 1. Every other clean day keeps the
original rule, 4 below 30 otherwise 1, so a healthy bank's early-game trust dynamics are unchanged. Service pools the last three days with counter visits: unhappiness
is the share who gave up, were turned away or were unserved, and average wait is total waiting
time divided by served customers. Each product's appeal multiplies its price factor by shared
service and trust. The price part is blended: 0.9 of the normal `1 + 0.4 x difference` plus 0.1
of the bargain `1 + 0.8 x difference`, each clamped from 0.2 to 2.5. Savings uses
`player rate - Castlegate rate` in points; current accounts use `Castlegate fee - player fee` in
pounds. Nightly joiners are picked from the register while the corresponding service is
enabled: eligible residents are those who do not already hold that product — almost all of
them Castlegate customers, plus the player's own customers yet to open the second product.
Each product's expected
count is 0.4% of the eligible residents multiplied by its appeal and by the best joiner factor among
trading branches (1.30 on High Street, 1.00 at Edge of town). There are no joiners while no
branch is trading, including when filing-cabinet capacity is zero. Fractional people are rounded
by
seeded chance, and the night's picks are weighted without replacement, so one person never
carries two joiner visits on the same day. Joiners and leaving accounts receive product-tagged visits in the 09:00-16:30
arrival window, with peak minutes twice as likely.

Large withdrawals can require a day's notice, per branch. A withdrawal at or above the threshold
is not paid at the counter: the customer books it and collects the next day. The suggested
threshold is the 90th-percentile account balance — the amount only the largest tenth of
customers exceed — so it scales with what customers actually hold. The standing cash rule tops
up at 08:00 to cover the day's bookings, and never sweeps the vault below what a busy day plus
the day's bookings would demand: emergency cash rushed in stays in the vault. A collection the vault cannot pay is
refused like any other and rolls to the next day. The Bank panel shows a cash-tomorrow
forecast — vault cash plus inbound deliveries minus tomorrow's bookings — with warnings when
tomorrow's cash falls short, and the notice threshold setting beside the standing cash rule.
Unstaffed-counter failures count as refused withdrawals: shut doors are treated as
refusing to pay. They count as turned away too, like every failed visit. The alternative —
a service failure with no trust cost — would let a player fire every teller mid-run and trap
deposits for free.

The daily cash limit is a bank-wide crisis measure. While it is on, each account can receive
at most the limit in cash per day across withdrawals, closures and booked collections; the
allowance resets at midnight. A customer asking for more is paid up to what is left of their
allowance and the visit ends served, never refused — counted separately as a limited
withdrawal. Withdrawals drop the rest of the request; closures are paid in instalments over
as many days as the balance needs, the account staying open and leaving until it reaches
zero; a booked collection pays what the limit allows and rolls the rest without counting as
refused. The limit applies before the notice threshold: the capped amount is what the notice
decision is made on, so a request capped below the threshold is paid at the counter rather
than booked. Tellers fetch only the capped amount from the vault. A staffed counter that
cannot pay even the capped amount still refuses, and shut doors still count as refusing to
pay. While the limit is on, joiners cannot open accounts — they count as lost joiners.
Turning the limit on is a public announcement that costs trust at once, the more the worse
the local economy already looks; changing the amount, and turning it off, cost nothing, and
turning it back on pays again. It lives in the Bank panel's Crisis measures section beside
emergency borrowing, because using it tells the town something is wrong.

Joiners open the product carried by their visit. If they cannot open one, nothing changes — a
Castlegate resident stays with Castlegate — and the visit counts as a lost joiner. Leavers close that product's account for its balance at
arrival; if refused or unserved they keep the leaving flag and return the next day. Money visits
— cash draws, cash pay-ins, cash saving brought in, drop-ins, balance checks and big savings
withdrawals — are planned at midnight from the
calendar and stateless hashes, one per account across the bank at a time, and leaving accounts
do not make them. Visits choose an opened branch with the seeded PRNG; joiners choose only
opened branches with usable vaults.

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
  player then presses Open for business. Rooms also have minimum interior areas: 20 zoned tiles
  for a banking hall, 6 for a vault and 16 for an office. Only connected zoned interior tiles
  count; boundary walls and doors do not. This is purely an area rule, with no required width,
  height or rectangle, so irregular rooms use their actual tile count. Undersized rooms can still
  be zoned but are invalid, so they cannot support opening, vault cash capacity or filing-cabinet
  account capacity. Every room must also lie within a building foundation: the Foundation tool
  creates a building pad (floor, roof and perimeter walls) for £200 per interior tile and £550
  per perimeter tile, while the cheaper Floor tool only lays outdoor paving at £100 per tile.
  Walls drawn by hand never make a building by themselves, but a manually walled and paved shell
  can be upgraded later by drawing a foundation over it; items such as counters, desks and safes
  can only be placed inside a foundation.
- Removal is split into three deliberate tools. Bulldoze is the nuclear rectangle: it destroys
  items, structures, floor, foundation and zoning, returning tiles to open ground with no
  refund. Demolish is the structure-only rectangle: walls, doors and vault doors come down while
  floor, foundation, items and room zoning survive, again with no refund. Sell is a single-click
  tool that recovers half the removed value, rounded down, writing off the remainder. Ordinary
  walls, doors, vault doors and items are sellable; floor and foundation are never sellable
  because installed material has no piecemeal resale value — bulldozing is the only way to remove
  them. Doors sell as objects mounted in a wall, so selling a door reverts the tile to a wall
  rather than opening a hole, and clearing a door tile fully takes two clicks (door, then wall).
  The tradeoff is intentional: selling recovers money but is slow and single-target, while
  bulldozing and demolition are convenient mass tools but lossy. Demolition and bulldozing
  themselves cost nothing — "no money back" means no refund, not a labour charge.
- Construction is organised into a permanent menu of Foundations, Walls & Doors, Flooring,
  Rooms, Objects and Remove. Ordinary floor is presented as Paving: it is outdoor non-structural
  paving only and never creates a building, while foundations create the roofed building pad.
  A future flooring material/finish system (wood, carpet, tile and similar indoor surfaces) is
  agreed direction but deliberately not started; no tile schema or pricing preparation exists
  for it yet.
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
Each town's people are intended to be a bounded register of persistent residents split between
the player and the rival
Castlegate Building Society, won or lost on rates, queue times and trust. Ashcombe already
works that way with Castlegate starting with all 2,000 people.

The built start flow is: see the county, click Ashcombe, compare the small pricey High Street
plot with the large cheap Edge of town plot, buy one and build. Future versions may let the
player start elsewhere, buy additional land and run second branches. Towns should differ so
branches can do different jobs: one town's deposits can fund another's loans, with cash moved
by van.

### Regulator

The regulator is the slow way to lose. Once the bank has taken its first customer deposit, its
cushion is checked at the end of every midnight, after interest, collections, loan payments,
write-offs and recoveries. The cushion is the bank's own money compared with total outstanding
loans; net worth is deliberately not used because buildings and equipment would make an insolvent
bank look rich. At 8% or more the bank is healthy. Below 8% it is thin and receives a warning.
Below 5%, or with negative own money, the regulator serves a notice giving 14 days. If the previous notice was lifted no more
than 14 days earlier, the repeat notice gives 7 days instead. With nothing lent there is no ratio: non-negative own money is healthy and negative own money is under notice.

A notice lifts only after three consecutive clear midnights. Being clear exactly on the deadline
avoids closure for that midnight, but does not extend the deadline; any later failing midnight
closes the bank. Closure pauses the game, blocks further commands and saves, and leaves earlier
saves available to reload. Emergency borrowing does not improve the cushion because both the cash
and the matching central-bank liability are counted. The regulator does not freeze lending while
the bank is open: stopping lending is one of the player's ways out, alongside cutting staff,
selling unneeded assets and changing rates and fees. When the stored rating is thin, the Bank panel
explains whether the figures shown are for clearing the midnight minimum or for returning to a
healthy rating; the header uses the shorter `Below minimum` warning in the slot.

### Proposed, may change

- Playing well means balancing cash, cushion (own money compared with money lent) and trust.
- Losing: a bank run (fast), with a warning, time to act and a way out. Luck can start trouble;
  the player's earlier choices decide whether it ends the bank.
- Money will be retuned so sensible play earns steadily and a first expansion comes within the
  first hour.
