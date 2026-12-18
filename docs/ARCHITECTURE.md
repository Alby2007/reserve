# Reserve architecture

## Package boundaries

```text
scripts/sim-runner.ts        packages/game
        |                         |
        +-----------+-------------+
                    v
              packages/sim
```

`packages/sim` is the only owner of world state and rules. It has no runtime dependencies and
must remain usable in a headless Node process or a browser. Its TypeScript configuration uses
only ECMAScript library types, and ESLint rejects imports from React, PixiJS, the DOM-facing
game package, `Math.random`, wall-clock APIs, and timers.

`packages/game` is a thin shell. It renders the world, handles camera and pointer input, sends
commands, and displays quotes returned by the simulation. It does not encode construction or
banking rules.

`scripts/sim-runner.ts` is outside `packages/sim` so wall-clock run-duration measurement never
enters the deterministic core. The runner measures only wall time around already-deterministic
work; that measurement is not part of the world and cannot influence the hash.

## World shape and mutation

`createWorld(config)` creates plain JSON-safe data:

- `seed` and mixed xorshift32 `prng.state`, plus independent seeded `creditPrng.state`,
  `localEconomy.prng.state` and `arrivalPrng.state` streams. `prng` remains the legacy
  customer/town/layout stream;
  `creditPrng` isolates hidden resident means and loan recovery draws so those additions
  do not perturb the legacy stream; `localEconomy` isolates the economy cycle;
  `livelihoodPrng` isolates the livelihood draws so adding them does not reshuffle anything;
  `arrivalPrng` isolates every newcomer draw — whether anyone arrives, who they are, their
  hidden traits and which bank they pick — so the town growing never reshuffles anything else;
- integer `tick`, where tick 0 is Day 1 at 08:00;
- `branches`, a non-empty list of branch objects. Each branch has an id (`branch-1` for the
  initial branch), a permanent `plotId`, a finite rectangular grid (default 40 x 30), items,
  staff, customers, and its own layout revision;
- bank-wide item, staff, customer, queue, savings-account and loan id counters, so ids remain
  unique across branches;
- ledger account definitions, debit-positive balances, capped transaction history, and the
  next deterministic transaction number.

`WorldConfig` accepts optional `width` and `height` overrides, or an optional `plotId` but not
both kinds of size input. Plot definitions live in `packages/sim/src/plots.ts`: `high-street`
is 24 x 18 and costs £30,000; `edge-of-town` is 40 x 30 and costs £5,000. Supplying an unknown
plot id, explicit size alongside `plotId`, or starting cash below the price is a creation error.
When a plot is supplied it fixes the first branch's dimensions, the plot price is paid once in a
separate `Plot purchase` ledger transaction, and the branch stores its immutable plot id. When
`plotId` is omitted no land is charged and the branch uses `edge-of-town`, preserving the old
test/tool behaviour. `addTestBranch` also uses `edge-of-town`.

Each branch grid stores a flat row-major tile array. Each tile is plain data:

- `floor`: `ground` or `indoor`;
- `foundation`: boolean. `true` means the tile is part of a constructed building pad with an
  implied ceiling/roof; `true` requires `floor: 'indoor'`, but indoor floor alone does not imply
  a foundation. There are no rectangular foundation objects or ids: overlapping or adjoining
  foundation tiles simply union tile-level state, so there is no merge/split or identity
  lifecycle. Walls never create a foundation by themselves, and the flag is persistent until
  demolition;
- `structure`: `none`, `wall`, `door`, or `vault-door`;
- integer `bookValue` in pence;
- `zone`: `null` or one of `banking-hall`, `vault`, `office`;
- optional `doorOrientation`: `horizontal` or `vertical`, present only on door and vault-door
  tiles when the player chose the wall line explicitly at placement. Absent means render-time
  neighbour derivation, exactly as before rotation existed. Purely presentational: passability,
  room analysis and movement never read it.

Walls, doors and vault doors occupy whole tiles. The grid dimensions can be overridden in world
config. Every branch owns its finite plot, item array, staff list, customer list and layout
revision. The bank owns the next deterministic item, staff and customer numbers. Items are
plain 1 x 1 data with id, type, position, facing and integer book value. Movement, room,
staff and customer logic is branch-scoped; `step()` processes branches in list order while
the tick, PRNG, ledger, rates, savings accounts, loans and daily figures remain bank-wide.
Vault cash and pending cash orders are branch state.

The world API mutates the world in place. This is deliberate: a management game can run for a
large number of ticks, and copying the complete world every tick would create avoidable work.
The mutation boundary is still strict: only exported simulation functions may mutate the world,
and UI code reaches those functions through commands or `step`.

No world field is a class instance, `Map`, `Set`, `undefined`, `NaN`, or `Infinity`. Temporary
objects of those types may be used inside a function as long as they never enter world state.

## Time and speed

One tick is one in-game minute. At 1x the browser attempts five ticks per second. Available
speeds are pause (`0`), `1`, `2`, and `4`. These constants are exported from
`packages/sim/src/constants.ts` so the headless core, browser loop, tests, and documentation
use one source of truth.

Pause is a shell/loop concern rather than world state. Construction commands do not need
wall-clock time to be running, so building works while paused.

The browser uses a fixed-timestep accumulator. Real elapsed milliseconds are scaled by speed,
converted into 200 ms ticks at 1x, and the remainder is retained. Catch-up is capped at 50
ticks. If a background tab or stall exceeds that cap, excess time is discarded rather than
causing a long fast-forward when the tab becomes visible. `calculateTimestepAdvance` is pure
and unit-tested.

## Commands, planning, and events

`applyCommand(world, command)` validates and applies one command at the world's current tick.
The runtime input is treated as untrusted data: malformed shapes, missing nested positions, and
unknown types produce ordinary rejections rather than throwing. Commands are atomic: validation
and ledger posting finish before tile mutation, and rejected commands leave the world unchanged.

`quoteCommand(world, command)` and `applyCommand` share the same command-planning function. A
quote returns the cost, refund, affected tiles, or rejection reason without mutating the world.
The browser ghost is therefore a preview of the same plan that will be applied, not a parallel
implementation.

`workstationBreakageAfter(world, command)` in `workstationBreakage.ts` extends the same idea:
it applies the plan's tile mutations, item placements and removals to a throwaway copy of the
branch and compares the usable teller counters and loan desks before and after, answering which
working workstations the command would stop working and why — the reasons are the status
functions' own. The query is read-only (the copy is a fresh object, so the layout-revision
caches in movement, rooms and workstations recompute against it and nothing stale leaks back),
memoised per branch against the layout revision and the exact command because it runs while
the pointer moves, and limited to the eleven layout command types. A workstation the command
itself removes is never reported, and neither is one that was not working beforehand. The
companion `brokenWorkstations(branch)` lists every counter or desk that does not currently
work — whether broken or never finished — for the persistent amber markers and the header
count.

Construction, item, room and staff hire/fire commands accept an optional `branchId`. It may
be omitted only while the bank has one branch; with several branches omitting it is rejected,
as is an unknown or invalid id. Construction commands are:

- `build.foundation {x, y, width, height}` — minimum 3 x 3. Every tile in the rectangle,
  including perimeter walls, existing interior walls and existing doors, receives indoor floor
  and `foundation: true` where missing; perimeter tiles without a structure also become walls.
  Existing walls and doors are retained and never charged again, and already complete tiles cost
  nothing, so overlapping foundations union without double charging. Existing interior walls
  also remain, so they can divide a larger building. Floor/foundation work over a zoned tile
  preserves the zone; newly built walls still clear zones as wall construction does.
- `build.floor {x, y, width, height}` — adds ordinary indoor floor to every unfloored tile
  without a structure in the rectangle. Ordinary floor is paving, not a building: it stays
  outdoor and never sets `foundation`. Existing floor and structural tiles are skipped.
- `build.wall {from, to}` — an inclusive horizontal or vertical line. Tiles that already hold
  a wall or door are skipped.
- `build.door {x, y, orientation?}` — replaces a wall tile. Without `orientation`, only when
  wall or door neighbours exist on two opposite sides and neither exists on the other two sides.
  With an explicit `orientation` the support rule relaxes along the chosen wall line: neighbours
  must exist on both sides of that line, but perpendicular neighbours no longer disqualify —
  this is what lets the player embed a door at a corner or T-junction. The orientation persists
  on the tile; demolition drops it with the structure.
- `build.vault-door {x, y, orientation?}` — like a door, but uses the vault-door structure and
  premium. Both door kinds count as support and room boundaries.
- `build.demolish {x, y, width, height}` — removes walls, doors and vault doors in the
  rectangle while preserving floor, foundation, items and zones. Nothing is refunded: the
  removed structure value is credited from `premises` and debited to `write-offs`. Demolishing a
  door or vault-door tile removes the complete structure (wall plus premium) and does not leave
  a wall behind. Floor-only tiles and items are ignored. A door left unsupported by later
  demolition is not automatically removed.
- `build.bulldoze {x, y, width, height}` — the nuclear rectangle tool: destroys items,
  structures, floor, foundation and zones, returning tiles to open ground. Nothing is refunded;
  the full removed tile and item book value is written off. Any part of a multi-tile item inside
  the rectangle removes the whole item.
- `asset.sell {x, y}` — single-target sale. Items are sold whole (either desk footprint tile
  sells the desk); selling a door or vault door removes only its premium and reverts the tile to
  a wall; selling a wall removes only the wall component. Half the removed book value, rounded
  down, is refunded to `reserves`; the remainder is written off. Floor and foundation are never
  sellable — bulldoze is the only way to remove them — so selling a door tile completely takes
  two deliberate clicks (door, then wall).
- `item.place {itemType, x, y, facing}` — places one item on open indoor floor inside a
  building foundation: every footprint tile must have `floor: 'indoor'`, `foundation: true` and
  no structure. Items cannot overlap and cannot be orthogonally next to either door kind.
- `room.assign {x, y, roomType}` — assigns every tile in the enclosed area containing the tile.
- `room.clear {x, y}` — clears the connected same-type zoned group containing the tile.

Room commands are free and post no ledger transaction. Building a structure on a tile or
bulldozing it clears that tile zone; demolition and sales preserve zones so opened rooms can be
repaired without re-zoning. Construction that would overlap an item is rejected, and
door placement next to an item is rejected.

`debug.spend` remains in the simulation as a ledger exercise but is no longer exposed in the
browser HUD. `debug.set-trust` joins it in the same never-player-facing namespace: it sets town
trust to a whole number from 0 to 100 and exists purely so the measurement harness can shock a
bank as if a major piece of bad news had arrived; no player command can do this.

Accepted construction and item commands retain the existing `world.tiles-changed` and
`world.items-changed` event names and payloads; they do not yet identify a branch because only
`branch-1` is visible or commandable through the player interface in this milestone part.

Accepted construction and room commands emit `world.tiles-changed` with the changed tile
positions. Item placement and removal emit `world.items-changed`; demolition can emit both when
it removes items. Ledger-bearing commands also emit a ledger event, and all accepted commands end
with `command.accepted`. Rejections emit only `command.rejected` with a reason.
`step(world)` advances exactly one tick and returns time-driven events. Staff wages can post
ledger events and unpaid-wage events during a step.

## Regulator

`regulator.ts` owns the slow failure rule. World state carries a plain-JSON `regulator` object:
current rating (`healthy`, `thin`, `under-notice` or `closed`), the notice deadline day, the count
of consecutive clear midnights, and a latched `hasTakenDeposit` flag. Completed customer deposits
set the latch in `banking.ts`; after that the regulator continues checking even if deposits later
return to zero.

`step.ts` calls `processRegulatorMidnight` only at midnight and after every other midnight system,
including loan recovery processing. The assessment compares `getYourMoneyBalance` with
`getTotalOutstandingLoans` using the named 8%, 5%, 14-day, 14-day repeat-window, 7-day repeat-notice and 3-clear-midnight
constants. Regulator state stores the latest lift day. It emits
`regulator.warned`, `regulator.notice-served`, `regulator.notice-lifted` and `regulator.closed`
only on the relevant change. Once closed, `applyCommand` rejects every command with exactly
"The regulator has closed this bank." and `step` returns after advancing only the tick.

`getRegulatorStatus` is the single screen-facing query. It returns the rating, days left, own
money, amount lent, the own-money or lending reduction needed to reach either the 5% notice
minimum or the 8% healthy cushion, the count of clear midnights still needed, whether the check is
active, and whether current figures would fail that minimum intraday. Emergency borrowing is
cushion-neutral by construction because reserves rise while the central-bank liability is
subtracted in own money.

`World.regulatorEnabled` (`WorldConfig`, default true) is chosen once on the new-game screen and fixed
for the save; no command changes it. When false, `processRegulatorMidnight` returns immediately, so the
state stays `healthy`, no regulator events fire and the bank is never closed; a save claiming any
other state with the flag off is rejected. The HUD then hides regulator cards and shows a "Free run"
badge and a plain "Cushion (no regulator)" figure. `SAVE_VERSION` 41 adds the flag without migration.

`insolvency.ts` owns the second way a bank ends. World state carries a plain-JSON `insolvency`
object (`none`, `warned` or `administration`, the deadline, the clear-midnight count, the day's two
missed-payment flags and the reasons for the latest insolvent night). It applies with the regulator on
and off. `processInsolvencyMidnight` runs last in the midnight order, after the regulator. A bank is
insolvent that night if net worth (`getNetWorthBalance`) is below zero, a wage could not be paid
(`payTeller` in `staff.ts`), or a withdrawal was refused for lack of cash — cash the bank as a whole
does not have: a refusal at the counter in `banking.ts` counts only when `getCashBalance` (drawers,
vault and reserves together) cannot cover the amount. A withdrawal or closure visit in
`customers.ts` that never reaches a staffed counter counts under exactly the same total-cash
standard — otherwise a bank whose staff have all walked out unpaid would become insolvency-immune,
with no wages left to miss and no services left to fail — while failures for want of a place, a shut
door or cash merely sitting in the wrong drawer never count. Nothing is checked before the first deposit, and a regulator closure on the same
midnight stands. The first insolvent night serves `insolvency.warned` with a deadline
`INSOLVENCY_WARNING_DAYS` (5) later; `INSOLVENCY_CLEAR_MIDNIGHTS` (2) consecutive clear midnights lift
it (`insolvency.lifted`). The deadline rule matches the regulator's: administration
(`insolvency.administration`) falls only on a night the bank is still insolvent, so a bank clear on
the deadline night stays under warning — with no new clock — until it relapses or the warning lifts.
In administration `step` only advances the tick and `applyCommand` rejects with "This bank is in
administration." A staff member unpaid `STAFF_QUIT_UNPAID_DAYS` (3) days in a
row leaves the roster with `staff.quit`; any paid day resets `unpaidDays`. A save in administration
must not also be regulator-closed. `SAVE_VERSION` 42 adds this state without migration.

`emergencyBorrowing.ts` and `emergencyLender.ts` are the central bank as a lender of last resort that
lends for a term. Security comes from loan quality: each active loan counts for a share of its
outstanding amount by the band the bank _priced_ it at (never the hidden truth) —
`EMERGENCY_SECURITY_SHARE_LOW_BPS` 60%, `_MEDIUM_` 50%, `_HIGH_` 30% — and defaulted or written-off
loans have already left `world.loans`, so they count for nothing. The borrowing limit is security
value minus what is owed, floored at zero. The world's plain-JSON `emergencyLender` holds the due day
(null while nothing is owed or a call is open) and the open call (amount still to pay, deadline day,
reason). The first draw of an episode sets the due day `EMERGENCY_LOAN_TERM_DAYS` (14) ahead, top-ups
keep it, and repaying everything clears it. `processEmergencyLenderMidnight` runs last in the midnight
order, after the regulator and the insolvency check, and not at all once the bank has ended. On the due
day it rolls a solvent, covered loan over, calls the shortfall (owed minus security) of a solvent but
uncovered one, and calls everything from a bank under an insolvency warning or with net worth below
zero. A call runs `EMERGENCY_CALL_DAYS` (3); the existing repay command reduces it, and meeting it rolls
over what is left (or ends the episode). At the deadline midnight an unmet call has loans taken, lowest
pricing band first then oldest first, whole loans only: each reduces the debt by its security value (the
surplus of the last goes to reserves), the rest of its outstanding amount is booked to the `loans-seized`
expense account — separate from `loan-losses` — and the loan simply leaves `world.loans`, so it can
never pay, default or recover for the bank again. If loans run out the rest stays owed and a fresh due
day follows. Taking loans is not a game over: it usually lowers net worth and brings the insolvency
warning, and the existing insolvency rules decide the rest. New draws are refused under an insolvency
warning or an open call. The HUD reads `getEmergencyLenderStatus`; display wording lives in the pure
`lenderDisplay.ts`. `SAVE_VERSION` 43 adds the state without migration, and a save must not carry a due
day or call with nothing owed, a call alongside a due day, or a call on a bank that has ended.

`SAVE_VERSION` 39 adds the regulator last-lift day without migration; version 38 added the initial regulator state. The stress runner accepts closure as a
valid terminal state and reports the closure day rather than expecting further loan processing.
The game controller copies the query result into the HUD snapshot, pauses on notice, notice-lift or
closure, blocks manual saves and autosaves once closed, and drives the notice and lifted cards,
thin-cushion message, Bank-panel regulator section and end screen from snapshot values only. A
standalone write-off pauses into its own card; when a regulator card opens at the same midnight
the write-off line is merged into that card instead of stacking cards. The reserve-collection
suggestion uses cash left after the staffed drawers' next refill, appears only at £5,000 or more,
and is suppressed while the standing cash rule is enabled. The Lending panel's cap warning is a
pure read of band caps, strictness and own money.

## Bank runs

`town.ts` also owns the run dynamics, and `trust.ts` the one shared trust-write primitive.
Bad news costs trust the moment it happens, clamped at zero, through `noteBadNews` at each
event's emission site: a regulator notice served (`BANK_RUN_RULES.trustCostNoticeServed`, 8),
an emergency loan called (10), the central bank taking loans (15) and an insolvency warning
(20). The four rule values live with the rest of the run rules in the `BANK_RUN_RULES` record
in `constants.ts` — plain data rather than constants so the measurement harness and the
fixed-seed attribution proofs can vary them in process; nothing in normal play mutates them.
`trust.ts` deliberately stays a leaf module (its `world` parameter is structural) so the
regulator, insolvency and lender modules can all write trust without closing a module cycle.

Queues spread fear. Each tick, `step()` counts the account-closing customers waiting in
each branch (status `walking-in` or `queuing`) and keeps the per-branch peak in the world's
`closingQueuePeaksToday`. Only closers count: routine withdrawals, depositors, openers,
loan visitors, the served and the leaving never do, so a busy normal day cannot spread fear
by itself — fear only amplifies a wave of leavers that already exists. The midnight roll
moves the highest per-branch peak into `closingQueuePeakYesterday`; if it passed
`queueThreshold` (6), the night costs `queueTrustCostPerPerson` (2) trust per person over,
capped at `queueTrustCostCapPerNight` (15). Runs move fast at very low trust because the
nightly cap on accounts deciding to leave rises with fear: `leaverCapShare` is 15% of
staying accounts at or above trust 20, rising evenly to 30% at trust 0. The panic terms
and personalities themselves are unchanged.

The world's `bankRun` record (`active`, `calmDays`) is simulation truth for the HUD, not a
driver: a midnight counts as a trigger when at least a tenth of all accounts — and at least
`leaverWaveMinimumAccounts` (5) in absolute terms, since one closure in a small new bank is
not a run — decided to leave, or yesterday's closing-queue peak passed the threshold; two
consecutive trigger-free midnights end the run. A run ends the bank only through systems that already exist — cash runs out, withdrawals
are refused for lack of it, the insolvency warning and administration follow, or reserves drain
into the lender's hands. There is no deposit protection and no new game-over path. The game
controller watches for the inactive-to-active flip after each stepped batch (there is no event)
and interrupts once per episode; `bankRunDisplay.ts` owns the card and status-bar wording, and
the regulator, insolvency and lender cards each gain the town-news line. `SAVE_VERSION` 44 adds
the run state and queue figures without migration; a save must not carry calm days without an
active run, or negative peaks.

## Tile capital components, quotes and removal economics

Every tile's `bookValue` is exactly the sum of its present capital components: indoor floor
(£100), foundation premium (£100), wall (£350), door premium (£1,500) and vault-door premium
(£10,000). One shared internal helper decomposes tiles; commands and version-20 save validation
use the same logic, so saves whose tile book values do not match their components exactly are
rejected. Structure removal values are therefore £350 for a wall, £1,850 for a door and £10,350
for a vault door.

Successful `CommandQuote` results carry `writeOff` (the amount that will post to the
`write-offs` expense account) and `removedItemCount`. For removal commands `refund + writeOff`
equals the removed book value. Construction commands normally quote zero write-off. Bulldozing
quotes the full count of intersecting items so the interface can warn honestly about item
destruction.

Demolition and bulldozing cost nothing and refund nothing: convenience mass tools are lossy.
Selling recovers half the value but is slow and single-target. Item sales match the economic
result of the former `item.remove` command, which no longer exists.

## Construction money

Placeholder prices live in `packages/sim/src/constants.ts`:

- ordinary floor: £100 per tile;
- foundation premium: £100 per tile in addition to ordinary floor, so a foundation floor tile on
  bare ground costs £200;
- wall: £350 per tile;
- door: £1,500 in addition to the wall it replaces.

A bare-ground 3 x 3 foundation therefore costs £4,600: one £200 interior tile plus eight £550
perimeter tiles (floor + premium + wall).

Construction is capitalised. The ledger debits the `premises` asset and credits cash. The tile
book-value increase exactly matches the capitalised cost, even when an existing floor remains
beneath a new wall.

Demolition removes the whole tile book value from premises. Nothing is refunded: the full
removed value is debited to the `write-offs` expense. Selling instead recovers half the
removed book value, rounded down, with the remainder written off. The invariant is:

```text
premises balance == sum of every tile bookValue
```

The ledger still validates complete transactions atomically. Commands also quote insufficient
cash before posting, so invalid or unaffordable construction never partially mutates either the
ledger or grid.

## Items and equipment money

Placeholder item prices live in `packages/sim/src/constants.ts`: teller counter £2,000, chair
£150, desk £600, filing cabinet £400 and safe £8,000. Item placement is capitalised to the
`equipment` asset and credited from cash. Removal or demolition refunds half the item book
value, rounded down, and writes off the remainder. Every item fills one tile except the desk,
which fills two (`itemTiles`): its anchor `(x, y)` and the next tile east when it faces north or
south, or south when it faces east or west. All footprint tiles must be open indoor floor, free of
items and not next to a door; placement, removal (from either tile), demolition, foundation
checks, movement blocking, room membership and save validation all use the footprint. A desk
counts for a room only when both its tiles are inside it. Front and rear chairs of a loan desk are
still found from the anchor tile. The invariant is:

```text
equipment balance == sum of every item bookValue
```

All items except chairs block traversal. Teller counters and desks occupy two tiles: facing north/south extends one tile east of the anchor, facing east/west one tile south; placement collision, movement blocking, sell/remove and ghosts all derive from that footprint. A teller counter faces its staff side: the chair
belongs one tile into the faced direction of either footprint tile, customers interact from the
opposite adjacent tile of the anchor, and queues extend away into that customer side.

## Rooms and reachability

`room.assign` stores a zone on every tile in the target enclosed area. Rooms themselves are
derived, never stored as objects: `getRooms(world)` flood-fills connected same-type zoned tiles
and evaluates each group. Requirement text and codes are data in
`packages/sim/src/roomRequirements.ts`, shared by tests and UI.

Every room must be enclosed, fill exactly one enclosed area, be fully floored, lie within a
building foundation, and have its required items reachable. The universal `inside-foundation`
requirement sits immediately after `fully-floored` in the shared definitions: it is met only
when every zoned room tile has `foundation: true`, and a live unmet row reports `(currently N of
M tiles)` over the zoned room tiles while the neutral popup keeps the static text `The room is
within a building foundation.` It is evaluated independently of enclosure, area-fill, flooring,
minimum area and item requirements, so a manually walled room with ordinary floor everywhere can
pass `fully-floored` while failing `inside-foundation`. Room assignment remains free and is
accepted for non-foundation areas; opening, vault cash capacity and filing-cabinet account
capacity fail naturally through the existing valid-room dependencies. The enclosure and area-fill failures are distinct: a room open to the
edge reports that a wall or door is missing, while `fills-enclosed-area` is reserved for an
enclosed area that is only partly zoned. Reachability is a deterministic breadth-first walk
from the plot edge through plain doors and non-blocking tiles. Vault doors are treated as
openable on demand for staff access only — reachability measures potential access, and the
slow functional door is a time cost rather than a barrier; customers never pass vault doors
under any circumstances, so their floods exclude them entirely. Chairs can be
entered; for blocking items it is enough to arrive orthogonally next to them. When several
instances of a required item type exist, only one instance of that type needs to be reachable.
If a present required type is completely unreachable, the requirement text names that item type;
missing types are left to their explicit presence requirements.

Banking halls must contain at least 20 zoned interior tiles, vaults at least 6, and offices at
least 16. The count is the number of zoned tiles in the connected same-type room group being
evaluated; walls, plain doors and vault doors are boundary structures and are not counted. This
is an area rule only: width, height, rectangularity and reference shapes are not enforced, so an
irregular room is measured by its actual zoned tiles rather than its bounding box. The rule is
evaluated independently of enclosure, flooring and required items. Room assignment is still free
and accepted when the result is too small; the derived room is simply invalid. Because opening,
vault cash capacity and filing-cabinet account capacity already derive from valid rooms, they use
these minimums without special-case logic. A live unmet minimum-area row reports the actual count
as `(currently N)`, while met rows and the neutral room-tool popup use the static shared text.

Banking halls require a plain door directly to exterior open ground and a teller counter whose customer side faces interior floor, with a chair behind either footprint tile serving as the staff position;
customer and staff sides are inside the room and reachable, with a chair on the staff tile. The
checklist evaluates side placement/reachability and chair placement as separate lines, but validity
requires one single counter arrangement to satisfy all counter conditions together.
Vaults require a vault door, no plain door, no door directly outside, and a reachable safe.
Offices require a door, desk, chair and filing cabinet, plus seating: a reachable chair
orthogonally next to a reachable desk. Banking capacity is derived from valid rooms: each
reachable safe in a valid vault holds £100,000 of vault cash, and each filing cabinet in a
valid office holds 100 savings accounts. Unreachable spare safes do not count. These derived
capacities constrain banking and are described in the banking section below.

`getRooms` computes enclosure, exterior-open and traversal flood fills once per call and shares
them across every derived room. Room evaluation returns every requirement with met/unmet status
and a separate unmet list. This supports both validation and the browser checklist without
duplicating requirement wording.

## Enclosure

`getEnclosedAreas(world)` is a pure derived query. It flood-fills 4-connected open tiles from
the plot edge and returns every open area that cannot reach the edge. Doors and walls are both
closed structures. Edge tiles count as outside even if they are open.

For each area the query returns:

- its tiles in deterministic row-major order;
- `allFloored`, true only when every open tile has indoor floor;
- adjoining door positions in deterministic order.

The result is never stored in the world. It is recomputed when rendering or validation needs it.

## Staff and movement

The world stores plain-data staff, the next staff number, a deterministic staff-candidate pool,
and a layout revision. A staff member has
an id, deterministic PRNG-chosen unique name (while unused names remain), role-specific quality
ratings, rarity, hire-fixed daily wage, cosmetic look seed, position (`-1,-1` when off plot), status, assigned counter
id, payment day, remaining path, path target/revision, leaving timestamp and fired flag. Storing
the remaining path is deliberate so saving mid-walk and reloading continues exactly like an
uninterrupted run. Staff fields are validated as part of the current save format; no migration exists.

Movement is deterministic 4-direction breadth-first search, one tile per tick. Walls and
non-chair items block; doors, floor, ground and chairs are passable, and people may
share tiles. Vault doors are functional: they are passable only while fully open, and only
staff may pass them even then — customers can never enter the vault, which is why the vault
is safe storage rather than a room anyone wanders through. Paths are not recomputed every tick while they remain usable: a staff member follows its stored path and only
repaths when the target or layout revision changes. Failed lookups are retried deterministically rather than stored in process-only caches, so save/reload behaviour depends only on `World`. Room/counter derivation for staffing is kept
in a `WeakMap` cache outside the world, keyed by the layout revision, so ticks without layout
changes do not rederive rooms or reachability. Derived data remains outside `World`.

At 08:30 each hired staff member is paid their hire-fixed wage through the `wages` expense account. The provisional quality curve is base wage × rarity multiplier (100%/110%/125%/150%) × (1 + 0.004 × (average rating - 50)), using integer basis-point arithmetic and whole-pence rounding. Common rating-50 staff cost exactly the legacy £80 for a teller and £120 for a loan officer; the curve is measurement scaffolding, not a balance decision.
If payment fails the staff member stays home unpaid and an event is emitted. Only tellers paid for the current day
and not fired hold counters. A teller keeps a counter while it stays usable; only unassigned tellers receive free counters, in staff id order. A usable counter belongs to a valid banking
hall, has a staff-side chair, and has both sides inside the room and reachable. Tellers enter
through the bottom-edge tile with the shortest path to their chair, walk to it, leave at 17:00 by the bottom-edge tile with the shortest outbound path, and return on
later shifts. Tellers without counters wait off plot; losing a counter causes reassignment or
leaving, and a teller leaving for that reason turns back as soon as a counter is free during the shift. Leavers with no route are removed from the plot after 30 in-game minutes. Hiring during
the shift pays immediately when possible; firing starts immediate departure without refund.
Construction or item placement on a person is rejected with `someone is standing there`, while
demolition and item removal remain allowed.

Counter cash is physical. Every teller counter has its own ledger asset account (its drawer),
holding at most £10,000 with a £1,000 minimum float by default, both tunable per counter —
in data in `counterCashSettings` and by the player through the counter inspect panel
(`counter.set-cash-band`, validated in steps with the float kept below capacity). The band
width is deliberately several times the maximum single transaction (£2,000) so trips are driven
by net drift rather than single-transaction volatility. Deposits and
opening money land in the serving counter's drawer; withdrawals and closures are paid out of it.
Every trip restores the drawer toward mid-band, never to a bound: when a drawer exceeds capacity
the teller carries the excess above mid-band to the vault; when a withdrawal exceeds the drawer
the teller fetches the shortfall plus restoration to mid-band; on first
arriving each morning the teller refills to mid-band, and before leaving they empty the drawer into
the vault. A trip consumes the teller: service pauses while they walk, though queuing customers
see them coming back and do not give up early. Carried cash is a real per-teller in-transit
account, so firing a teller mid-trip or demolishing their counter mid-trip returns the money
(outbound to its source drawer, inbound to the vault), and selling or demolishing a counter
sweeps any cash left in its drawer to the vault. Vault doors grind open over six ticks and close
in two, held open while anyone — or any active trip — is inside or in the doorway; safes open
over four ticks and shut in one. Missing vaults, missing safes or routes are not smoothed
over: trips stall and service halts, emerging exactly as the physical situation deserves.
A full vault cannot stall a trip — the vault end always accepts carried cash because capacity
there is the standing overflow-to-reserves sweep, the physical counterpart of inbound
armored-car deliveries running in reverse. An empty vault is different — the teller draws what little there is and comes back,
because walking repeatedly to an empty vault would be farce rather than emergence.
`getDrawerCashBalance(world, branch)` sums every teller-counter drawer belonging to the explicit
branch, whether or not that counter is currently usable, and `getCashOnHand(world, branch)` is
vault cash plus that drawer total. Carried cash is deliberately outside cash on hand: it is
neither in the vault nor in a drawer while a teller is walking with it.

The candidate pool is bank-wide, not branch-specific: each role has exactly three stable slots,
each either a candidate or an empty slot with a refill day. Candidates carry id, role, name,
cosmetic look seed, rarity, role-specific ratings, generation-time wage, arrival day and expiry
day. Generation and refill jitter use a dedicated serialized PRNG seeded from the world seed with
an independent xor constant; the pool never draws from the customer/town or credit streams. New
worlds start with all six slots filled. Candidate generation consumes the pool stream in the fixed
order rarity, profile mean/split, cosmetic look, then name. Vacating a slot immediately draws its
whole-day refill jitter. A candidate arriving on day D is available through day D + 7 and leaves at
the midnight that begins day D + 8; a refill day R is filled at the midnight that begins day R.
At midnight expiries are processed first, then due empty slots refill. Passing uses a longer placeholder delay than hiring or expiry so the
player cannot cycle candidates instantly. `staff.hire` with `candidateId` copies the candidate's
public fields exactly and starts the hire refill delay; `staff.pass` vacates the slot and emits an
event. The role-only and explicit-profile forms of `staff.hire` remain deliberate dev/harness seams
for pace, stress and statistics scripts, but are no longer offered by the HUD.

The browser draws tellers as distinct people sprites when local art is enabled, interpolating
visually between tile positions without changing simulation state. The staff panel is closed by default. When open it shows exactly
three stable portrait slots for tellers and three for loan officers, with rarity borders, expiry
emphasis, keyboard-usable selection, one shared Hire/Pass pair, and viewport-clamped hover cards;
empty slots show their refill time. Hired staff rows reuse the same look-derived sprite in small
form. The status bar shows counters with seated tellers out of usable counters.
At 1x the browser advances 5 ticks per second (10 at 2x and 20 at 4x). Between 17:00 and 08:30,
when nobody is on the plot, the loop multiplies the selected speed by eight, except before the first shift on Day 1; pause still pauses.

## Town, rivalry and switching

`world.town` is plain saved state for Ashcombe: the residents register — every person in town,
each a permanent `resident-N` id, a unique full name, personality and livelihood, the hidden
credit and demand traits lending reads, a dated credit memory, cooling-off state and exactly one bank
affiliation — the derived population count and borrower-flag position mirror, Castlegate
Building Society's
current savings rate and current-account fee (starting at 2% and £1, then moving under the
review rules below), integer trust, the last three counter-service days, pending product-tagged
visits, the town log, and the previous night's total and per-product switching
counts. The register's own counters live beside the town: `world.nextResidentNumber` and the
dedicated `world.arrivalPrng` stream. `world.services` records whether the bank offers savings, current accounts and
personal loans; `service.set {service, enabled}` toggles each service. Deposit accounts carry a
`savings` or `current` product and remain in one shared list; every account belongs to a
resident by `residentId` and keeps its own copy of their person, which save validation checks
against the register exactly. `packages/sim/src/residents.ts` owns the register itself —
generation, the unique-name rule, arrivals, the would-borrow flag lifecycle and the market
reads — as a leaf module over structural world slices. `packages/sim/src/town.ts` owns the
nightly trust, service, per-product appeal, joining, leaving, arrival and visit-scheduling rules; it runs
at midnight after daily figures roll over. `packages/sim/src/people.ts` owns the name lists,
personality draws and the mood-band labels used by the HUD.

Each branch stores a permanent `opened` flag. `branch.open` resolves its optional branch id
under the same rules as other branch commands, rejects an already-open branch, and otherwise
requires the checklist exported from `packages/sim/src/opening.ts`: a valid banking hall with a
usable teller counter, a usable vault, a valid records office containing a filing cabinet, and a
hired non-fired teller. The rejection lists every missing item and leaves the world unchanged.
The checklist also carries one non-required suggested row — ordering cash for the vault — which
never gates opening: an empty vault simply means early withdrawals cannot be honoured until
deposits bootstrap the drawer.
There is no close command; later removals do not reopen the checklist.

A branch is trading when it has opened and currently has a usable vault, usable counter and
hired non-fired teller. The bank is trading when at least one branch is trading and filing-
cabinet account capacity is positive. `expectedJoiners(world, product)` is the single source for
nightly joining. It returns zero unless the bank is trading and that product's service is
enabled; otherwise it multiplies the count of residents not already holding that product —
the whole Castlegate side plus the player's own customers yet to open it, the whole town at
the start, exactly as the retired population-minus-accounts arithmetic began — by 0.004, that
product's appeal, and the highest joiner factor among trading branches.
High Street has factor 1.3 and Edge of town has factor 1.0. The plot factor changes only joiners,
not appeal or leavers, and midnight trust rise uses the same `isBankTrading` predicate. Product
appeal is a blended price factor times shared service and trust; the blend is 0.9 of the normal
price part plus 0.1 of the bargain-hunter price part, where the normal part is
`1 + 0.4 x (price difference)` and the bargain part is `1 + 0.8 x (price difference)`, each
clamped from 0.2 to 2.5. For savings the difference is `player rate - rival rate` in percentage
points; for current accounts it is `rival fee - player fee` in pounds. The Town panel displays
the normal price part only.

Nobody is drawn at midnight any more: joiner visits pick a real resident from the register.
The town itself is drawn in the base 60/10/10/10/10 personality proportions at creation —
savers and borrowers alike — so the per-person pick weight carries only the price tilt: the
normal price part for most personalities, the bargain part for bargain-hunters. At level
prices every weight is 1 and the pick is uniform, so the joiner mix follows the town's real
composition rather than a fresh draw's, while joiner numbers are unchanged. The night's picks
are weighted without replacement — one resident never carries two joiner visits on one day —
and each pick consumes exactly one generator draw. Eligibility is product ownership, not bank
affiliation: any resident not already holding the product can be picked, so a Castlegate
resident switching and the player's own customer opening their missing second product come
through the same flow. The resident's person data travels with the pending visit and the
visitor; the account then stores its own copy. Impatient people get `ceil(0.6 x base)` patience at counters and loan desks.

Each account stores its own integer mood from 0 to 100, starting at 70. Serving an account holder within
five minutes adds 5, serving after more than ten minutes subtracts 5, giving up or being turned
away on arrival (including a full queue) or being unserved at closing subtracts 25, and a refused
withdrawal or closure for short vault cash subtracts 40 instead of any served change. Loyal
people take half of every loss, rounded up. Mood bands are content (50-100), unhappy (25-49) and
fed up (0-24).

Leaving is a per-account nightly roll, not a nightly total and random pick. Each staying
account's chance is `(0.004 / appeal^2 x mood factor + panic) x loyal factor`, where appeal uses
that person's own price part, the mood factor is 1/2/4 for content/unhappy/fed up, panic is
`0.004 x max(0, 30 - trust)` for most people and `0.008 x max(0, 35 - trust)` for worriers, and
the loyal factor is 0.4 for loyal people. If the product's chances total more than 15% of its
staying accounts, they all scale down to that cap; `expectedLeavers(world, product)` is their sum
after the cap, and leaving still applies while a service is off. The midnight order is: trust and
service update, leaving rolls against current mood, then every mood below 70 rises by one.

Town growth is the register's own midnight arrival process, run inside `processTownMidnight`
before the pending visits are rebuilt: at most one newcomer a night, at a nightly chance of one
in `arrivalEveryDays` (3) so the spacing is irregular rather than metronomic, never past
`capResidents` (2,500), and nobody ever moves away — there is no departure side. Every draw —
the chance, the person (redrawn until the full name is unused, so no two residents ever share
one), the hidden traits, the would-borrow flag at the creation share and the bank choice —
comes from the dedicated `arrivalPrng` stream in a fixed order, so an arrival never reshuffles
any other randomness in the game. The newcomer picks a bank with chance
`appeal / (appeal + 1)` over the savings appeal in force at that midnight — Castlegate's appeal
is exactly one unit by construction, so this is a coin flip when the player's appeal is level
with theirs. Every newcomer arrives banking with Castlegate — affiliation only ever changes at
the counter, when the first account opens — and when savings is
offered and the bank is trading, the savings account-opening visit of one who picked the player
is scheduled for the next
day on top of the organic joiner flow, and the organic picks leave them alone. Newcomers start
with empty credit memory and no cooling-off. `TOWN_DEMOGRAPHY` keys the start count, cap,
spacing and would-borrow share by town id, the same approach as the livelihood mix; Ashcombe
starts at 2,000. `world.town.population` is derived state rewritten whenever the register
changes, and it is what the account maximum reads as the town limit.

## The living rival

Castlegate is a competitor, not a fixed price. `packages/sim/src/rival.ts` is a leaf module
holding the society's data, terms and offer machinery; `packages/sim/src/rivalReview.ts`
holds the pure seasonal review decisions and the small midnight orchestration that applies
them; `packages/sim/src/rivalLending.ts` is the
off-screen lending machinery — its application decisions and its loan book's midnight
processing — and `packages/sim/src/lenderChoice.ts` the pure logit the town uses to pick
which bank a borrower walks into; `packages/sim/src/townAppeal.ts` is the
leaf extraction of the switching arithmetic (price, service and trust factors, leaver chances
and the driver attribution) so `banking.ts` and the midnight orchestration in `town.ts` stay
acyclic. Ashcombe's rival terms live in `TOWN_RIVALS` keyed by town id, the same approach as
the livelihood mix. `world.town.rival` is the saved machinery: the society's own xorshift
stream, any running offer, the season's joiner and leaver tallies, plus the lending side —
a second dedicated stream for loan decisions, the live loan book and application history,
the next loan number, and the season's cross-borrowing margin — with the advertised loan
rates themselves in `world.town.rivalLoanRatesBps` beside the savings rate and fee. Every Castlegate roll
draws from that stream alone, so a frozen society is bit-identical to the pre-feature game —
the stripped-hash pins and the parity suites prove it.

Reviews happen at the midnight of every seventh day (days 7, 14, 21 and so on) and judge the
season just ended: net joiners reaching the larger of three people or 2% of the player's
accounts means the society is losing. The revision after the first measurement — the original
rules ratcheted one way, because a service-led bank keeps winning customers at any rate:
Castlegate now competes only when it is losing on price. A losing society raises its savings
rate a quarter point only if the player pays more than it does, and cuts its fee 25p only if
the player charges less; losing on service alone it holds. When it is not losing, competitive
positions relax toward the normal terms (2% and £1) one step a review in any economy.
Downturn positions recover once the economy is no longer weak: a savings rate below normal
rises one step and a fee above normal falls one step, never past normal. In a soft or slump
economy a comfortable society shaves costs a further step only inside a two-step gate —
the shave never takes savings below normal minus 50bps or the fee above normal plus 50p.
At the gate it holds; a price already beyond it is not shaved further, but does not recover
until the economy improves. Otherwise it holds. Under the revised rules a trigger is scarce —
a parity player almost never gives the society a price loss to answer — so every triggered
review acts;
the sleepiness lives in the trigger conditions and in each price moving at most one step a
review within its bounds (1% to 3.5%, 50p to £2). Even so the frequency only reaches the
bottom of the brief's two-to-five band, and a third or more of hands-off games see no moves
at all — measurement moved the act chance back up from a quarter because anything lower sits
under one move a quarter. Moves and offers are written to the town log;
they produce no card, notice or pause.

The same meeting reviews lending. The trigger is the season's cross-borrowing margin —
the society's own customers it lost to the player's loan book minus the reverse flow — judged
against the same threshold shape as deposits, and the comparison rate is each bank's
advertised low band, the frontline price the choice reads. A society losing borrowers while
undercut on price may cut the low band a quarter point; the medium band never faces that
comparison and moves only through the easing and weak-economy rules: easing raises a band
sitting below its normal rate one step toward it, while a soft or slump economy lets a
comfortable society price in one step of risk premium — the careful response is priced, not
ratcheted, so the weak-economy rule never fires once a band already sits a step or more
above its normal. Each band is its own price with its own bounds in the town data and moves
at most one step a review, exactly as the savings rate and the fee each move at most one.
Loan moves write the same kind of town-log line as the savings moves.

Offers start at a nightly 1/46 chance while none is running: the then-current base rate plus
one point for a fortnight, priced as an advertised rate fixed at the start. The player's own
savers — the people Castlegate is trying to tempt — measure leaving and part moves against
the offer rate; joining is always judged against the base rate, because Castlegate's existing
customers are not offered the deal. The Bank panel's deposit-movement
block follows the same split: its push comparison uses `leaverPricePart(world, product, 'ordinary')`
— the ordinary saver's figure, exported from `townAppeal.ts` for exactly this — so a running
offer is priced into what pushes savers away, while the rate line names the offer and compares
against its rate. The snapshot-to-view
assembly is `depositMovementInput` in `bankPanelModel.ts`, a pure structural function, so the
tests drive the same wiring the HUD renders from a real controller snapshot.

Part moves are the rate-chasers' middle course. At the end of midnight processing, once the
society's own decisions are done, every bargain-personality savings holder facing an effective
gap of at least half a point gets a 2% nightly chance of a part move: an ordinary withdrawal
visit the next day for a quarter to a half of the balance, the account staying open, at most
once per account per fourteen days. The gap check comes first, so a frozen Castlegate consumes
no draws at all.

The town log (`world.town.log`, capped at fifty lines, newest first) records joins, closures,
part moves and Castlegate's own moves with the day; the wording lives in
`packages/sim/src/townLog.ts`. Join and leave lines carry a short reason
attributed deterministically — no draws — to the strongest driver: for leavers the largest of
price, service, worry or the account's own mood by counterfactual elimination; for joiners the
strongest pull among price, service and trust. When nothing pushes or pulls — every driver at
or below parity — the driver is null and the line says so ("No particular reason.") rather
than inventing a cause: every account has a small nightly chance of moving either way even
when nothing is wrong. The season summary names a driver only when more people gave it than
gave no reason, and never switches from leavers to joiners when leavers gave none. Part-move
lines carry the amount in structured fields for the measurement's drain attribution; closure
amounts come from the deposit-movement bookkeeping instead, and the panel never shows amounts.

Days have a kind by day number (first day is 1): day mod 7 = 5 is payday (x1.4), day mod 7 = 3 is
market day (x1.15), all other days x0.9. `world.weather` stores today's and tomorrow's weather,
fine (85%, x1.05) or bad (15%, x0.75); at midnight tomorrow becomes today and a new tomorrow is
drawn, and a new game draws both. Day kind and weather multiply routine account visits and new
loan applicants only, never joiner or leaver numbers.

`world.localEconomy` stores one of `strong`, `steady`, `soft` and `slump` plus its own xorshift
state. `processLocalEconomyMidnight` is called inside `processTownMidnight` immediately after
tomorrow's weather draw, before trust, leaving and visit scheduling; that fixed placement is the
single daily transition draw. The transition matrix is deliberately persistent: strong/steady
usually hold, soft usually holds but can improve or worsen, and slump usually persists but has no downward or direct-to-strong exit, so recovery passes
back through soft or steady. The local economy changes no customer arrival probabilities
directly; it scales loan asks, trouble-day default chances, recovery amounts, would-borrow flag
growth and repayment cooling-off as described in their owning sections, and is otherwise a
plain HUD label.

Loan demand is register-driven rather than an aggregate rate: there is no borrower pool, only
the town. A share of residents carry the hidden `wouldEverBorrow` flag — 15% at creation
(`BORROWER_POOL_SIZE` over the starting 2,000), calibrated so the starting count matches the
retired pool of 300 in expectation. Every resident
carries a hidden raw rate threshold — triangular over 550-850bps, centred on the rival rate. The
effective acceptance threshold adds +150bps for hidden medium creditworthiness or +600bps for hidden
high creditworthiness and clamps at 2,000bps, without consuming another PRNG draw. The raw pre-shift
threshold also determines the borrower's adverse-selection multiplier through the pure exported
`toleranceDefaultFactorBps`: fixed-point integer arithmetic over the 550-850bps range, running from
0.67 at the bottom through 1.0 at the centre to 1.33 at the top. At approval a resident-linked loan's stored
`baseDefaultChance` is the hidden-truth class base multiplied by that factor; the legacy walk-in seam
keeps factor 1.0. Neither the factor nor the underlying p is stored as separate state or exposed in a
snapshot. The resident is in
the market while they would ever borrow at all, the cheaper of the two banks' advertised low
band rates is at or below that effective threshold — a borrower compares the cheapest money in
town against what they will personally pay — they hold no active loan at either bank, any post-repayment
cooling-off has elapsed (90 days scaled by personality, repayment count and the repayment-day economy, clamped to 21-120), and they are not inside a rate-refusal, repayment or defaulter cooling-off.

Which bank an in-market applicant walks into is the logit choice in `lenderChoice.ts`: a
personality-weighted score difference — advertised low-rate gap first, then the home-bank pull,
the trust term and the service term — through the logistic squashing function, drawn from the
dedicated `lenderChoicePrng` stream so the choice never perturbs the demand rolls. Borrowers
who pick the society never enter the customer system: `decideRivalLoanApplication` in
`rivalLending.ts` interviews them off-screen at the society's fixed journeyman accuracy, lends
only to applicants it reads as low or medium risk under the same memory rules (its own file,
never the player's), quotes its own band rates and books the loan without touching the ledger —
the society is never reserve-constrained and never fails. The borrower's hidden traits, ask,
term draws, adverse-selection scaling, default arithmetic and livelihood-shock exposure are
exactly the player's machinery reused, so a loan is a loan whichever bank writes it; the
society's book amortises through `processRivalLoansMidnight` in the same midnight sequence and
repayment or default there starts the same cooling-off as the player's. A loan at either bank
takes the borrower out of the market at both. A declined or disappointed applicant remembers
which bank turned them away in `lastLoanSetback` and, personality permitting, sometimes crosses
the street for their next attempt instead of re-walking the same door — the rest of the market
never learns anything, because the banks' files stay apart. Each in-market
resident rolls a small per-visit probability every tick of the arrival window, so demand is uncertain
at fixed rates and finite under sustained lending; a resident already inside the bank does not
roll again. The per-tick loop never scans the whole town: `town.borrowerFlaggedPositions` mirrors
the ascending register positions of flagged residents, rebuilt wherever a flag changes and
validated exactly in saves, so iterating it draws in precisely the order a whole-register scan
would. Active loans link back to their borrower
(`loan.borrowerId`, null on the legacy walk-in seam); midnight repayment starts the cooling-off — sized by `repaymentCoolingOffDays` from the borrower's
personality, their count of repaid outcomes including the one just recorded, and the local economy
condition in force on the repayment day — and
midnight write-off starts the 730-day defaulter
cooling-off, after which defaulters return to the market. A slow midnight growth keeps the long game alive well below sustainable lending throughput.
Growth means an existing resident starts considering a loan, never a new person being invented:
the chance is earned rather than flat — the base 0.3 conversions/day scaled by the trust
ratio (`trustAppealFactor(trust) / trustAppealFactor(STARTING_TRUST)`, exactly 1.0 at the
starting trust) and the local-economy growth factor (strong 1.25, steady 1.0, soft 0.75, slump
0.5), hard-capped at 0.95 so demand never becomes near-certain — with at most one conversion a
day and an absolute ceiling of 600 flag-holders (`BORROWER_POOL_MAX`) the conversion never
crosses. When the chance hits, a second draw picks who gains the flag, weighted by the borrower
personality weights among the unflagged; newcomers arriving through the arrival stream draw
their own flag at the same 15% share whatever the count. Flag-growth processing runs before
the town/economy midnight update in `step.ts`, so it reads the trust and economy in force during
the day just ended; exactly one generator draw is consumed every midnight, in the same position
as the retired flat rule, even when the ceiling binds. At the starting trust in a steady economy
the chance is exactly the retired flat 0.3. `residents.ts` owns the register — generation, the
unique-name rule, arrivals, the flag lifecycle and the market reads — and `borrowers.ts` keeps
the slim pure credit primitives: the hidden-trait draws, the interview noise, the memory window
and the cooling-off arithmetic. Both are leaf modules over structural world slices and neither
imports `world.js` — the trust appeal factor lives in the tiny `trust.ts` leaf so the
dependency direction stays acyclic.

Credit memory lives on the resident: `creditworthiness` is the hidden persistent truth (45/30/25
low/medium/high at creation, fixed for life) and never reaches any UI-visible form. It sets the class
base default chance, which adverse selection then scales within the class as described above. `means` is a second hidden persistent trait in [0,1], centred at
0.68/0.45/0.22 for low/medium/high creditworthiness with triangular ±0.45 noise clamped to the
unit interval. It is recoverable wealth, not credit truth: it affects recovery amounts and the
size of the borrower's loan ask, and is never visible to players. `assessments` and `creditOutcomes` are the permanent dated memory — every entry tagged with the
bank that made it, and each bank ever reading only its own: the society's file on a borrower is
exactly as invisible to the player as the player's file is to the society. Because the records sit on the
person rather than the product, a saver who later applies — or a borrower who later opens an
account — is underwritten with everything the bank already knows. The
interview draws a noisy assessment using the interviewing officer's accuracy: correct probability
is piecewise linear at 40%/60%/90% for ratings 0/50/100. Edge-truth misses split 75% neighbouring
band and 25% far band; medium-truth misses split evenly. At rating 50 this is exactly the legacy
correct 60%, one band off 30%, two bands off 10% distribution and draw ordering, never improving
with repetition. Legacy/test seams with no officer use rating 50. Strictness decides on the assessment with exactly two
overrides, both draw-free reads of the bank's own records: a borrower with a default in
that bank's own outcomes is treated as high risk whatever was drawn, and — except under loose, which never consults the
memory — so is a borrower the bank rated high within `BORROWER_HIGH_RISK_MEMORY_DAYS` (90),
because one lucky re-interview should not wash a bad record clean. The Lending panel
reconstructs the memory decline from the dated assessments anchored at the application day,
so no decision-time state is saved beyond what credit memory already held. That same
decision band selects the quote from `world.loanRatesBps`. The quote happens after strictness and
minimum-reserve checks; if it exceeds the effective hidden threshold the result is
`declined-terms` with reason `rate`, a 14-day cooling-off and no loan/default path.
`LoanApplication.assessment` and `ActiveLoan.assessment` are display evidence; legacy `risk` keys in
saves migrate to them.

Every person — borrowers and savers alike — carries a `livelihood`, one of four groups
(trades-and-works, shops-and-market, public-jobs, farming), drawn once when the person is
created — from the independent `livelihoodPrng` stream for the starting register, from the
arrival stream for newcomers — and fixed for life. The group mix is town data keyed by town
id (`TOWN_LIVELIHOOD_MIXES` in `livelihoods.ts`, a leaf module), so adding a town is a data
change; Ashcombe is 45/25/15/15, the working town's blue-collar majority. `world.livelihoodShocks`
holds the downturn machinery: at most one rumour and one shock at a time, the scheduled extra
default checks, and two independent streams: the scheduler's `shockPrng` and the caution roll's
`cautionPrng`. The split matters because the caution roll fires once per hit-group applicant and
applicant counts depend on how the bank lends — sharing the scheduler's stream would make the
town's news schedule depend on player behaviour. `processLivelihoodShocksMidnight`
runs first in the midnight pipeline, before loan trouble tests, so a shock landing tonight tips
the town's mood before the economy-sensitive checks read it and its extra checks count full
windows. While nothing is active a rumour can start at `rumourNightlyChance` per night and an
unannounced shock at `unannouncedShockNightlyChance`; the hit group is drawn in proportion to the
town mix, so trades and works is hit most often, and one of the group's two story lines is
chosen by `lineIndex`. A rumour circulates 3-7 days, then resolves: one time in three it fades
to nothing (`livelihood.rumour-faded`), otherwise the shock lands (`livelihood.shock`). For 28
days the hit group's hidden truth is one band worse — high stays high but its chance is
multiplied by `highBandDefaultMultiplier` — recomputed at test time from the borrower record so
the arithmetic matches approval-time baking exactly when no shock applies; after the window the
truth returns to normal because nothing is ever written back. Each active loan to the group gets
one extra default check scheduled on a random day within 14, tested with its own stored stress
value at the worsened chance with the economy factor scaled by `extraCheckDefaultFactor`, on top
of the normal trouble day so the shock is not diluted; checks are one-shot and drop out once
their day passes or their loan leaves the book. New applicants are assessed on the worsened
truth through the officer's ordinary accuracy — there is no group rejection rule — and while a
rumour is still unproven each applicant from the group has a `rumourAssessmentWorsenChance` of
being assessed one band worse than drawn, officer caution before anything is certain. Savers in
the group make more and larger big withdrawals for 14 days through the money-visit planner below
(`shockWithdrawalChanceMultiplier` and `shockWithdrawalSizeMultiplier` in `RESIDENT_MONEY_RULES`),
and the group's pay drops by `shockPayCut` while the shock is in force. The shock tips the town's mood once —
strong or steady to soft, soft to slump — and the ordinary economy cycle carries it from there.
A shock costs the bank no trust by itself; fear moves only through the existing bank-run rules
if cash trouble follows. The game controller pauses on the rumour and shock events with cards
worded in terms of borrowers and savers, never numbers; the lending panel splits the loan book
by group with amounts out, shares and the marked group; the town panel lists the mix and any
live rumour or shock with its age; a faded rumour leaves only the short notice. `SAVE_VERSION`
45 adds the state without migration — a save must not carry a rumour and a shock at once, nor a
livelihood outside the four groups.

`wages.ts` is where residents' money comes from and goes, all of it derived rather than stored:
pay size is `RESIDENT_MONEY_RULES.basePayPence` by livelihood scaled by the resident's hidden
means, its variation a stateless hash of the world seed, the resident and the pay period
(`unitHash`, which draws no stream and so never perturbs any other randomness), and the schedule
the real calendar in `time.ts` — trades and shops weekly on Friday, public jobs and farming on
the last calendar day of the month, with farming pay seasonal by month. Nothing per-resident is
kept in the world: the only new state is `world.moneyFlows`, the cumulative category totals the
measurement harness and the tests read back. `processResidentMoneyMidnight` runs in the midnight
pipeline before loan repayments, so a Friday's pay can cover a Friday-night repayment: wages land
in current accounts by transfer (labelled `Wages: <livelihood>` in the ledger for the business
banking to come), payday standing orders sweep the balance above a buffer into savings — sized by
the personality's saving share and tilted by `savingsRateFactor`, which carries over the old
price tilt so a rate below Castlegate's leaks part of the order out of the bank — and card
spending and bills leave daily, capped by the balance and by what reserves can settle, never
taking an account below zero. `planMoneyVisits` then plans the night's counter visits, each with
its reason in its kind: `cash-payin` on payday for the cash share of pay, `cash-draw` for the
week's cash spending clustered on payday and the two days after for weekly-paid residents (the
exact day a stable per-resident hash, so the whole town does not queue at once) and on the 2nd
and 17th for monthly-paid ones, and `savings-withdrawal` as a rare large purchase — the only
randomness-free withdrawal traffic savings accounts see now. Three further kinds keep the
counter busy on savings-only branches: `saving-payin` is the cash share of a cash-paid
resident's saving (`cashSavingPlan` sizes it from average pay, `cashSavingVisitPence` paces it
— several periods' worth at once when one is under `minVisitPence`, on payday or one of the two
days after by a stable per-resident draw — and the standing order carries only the rest, while a
current account's cash pay-in is net of it), and `drop-in` / `balance-check` are the small
unplanned visits, a stateless daily chance per saver, half paying in a little cash and half moving no money. A
borrower puts the loan first: `dailyRepaymentsByBorrower` reads the day's repayment at either
bank from the loan books, `dailySpendPence` takes it off the normal spending, and the cash draw
and card spending protect the whole reserve (`repaymentReservePence`) — tonight's debit and
every night's until pay next lands — so the account cannot be talked empty mid-period while
repayments still fall due. The standing-order buffer covers the larger of spending and
repayments. Loan proceeds land in the current
account when there is one and are spent the same day; a loan applicant's ask is fixed when they
set off (`populationAskPence` from a stateless hash, passed to `decideLoanApplication`, whose
PRNG draw is unchanged) so the hover can name it. Nightly repayments in `loans.ts` debit the borrower's current account
first and count the uncovered rest as a shortfall while the loan still progresses in full, and
`rivalLending.ts` mirrors this for Castlegate loans to your customers, draining their account
here and the reserves with it. A new game starts with savings and current accounts on and
personal loans off (the opening checklist says so); a loaded save keeps its own services.
`SAVE_VERSION` 50 adds the money-flow totals and the new visit kinds without migration. The
customer hover is `customerHoverText` in the game package: name, the errand line from
`customerPurposeText` (amount, pronoun from the first name, booked date as dd/mm/yy), then status.

Joiner and leaver visits are saved as product-tagged pending visits. Spawning is bank-wide rather
than per branch: loan applicants appear only while personal loans are enabled, money visits are
planned once at midnight, and a visit chooses an opened branch with the world PRNG. Unopened
branches receive no joiners, leavers, money visits or loan applicants. Joiners are restricted to
opened branches with usable vaults. Money visits
and part moves also skip accounts that already have a customer in a branch — one visit per
account at a time — but leaver and collection visits do not, so overlaps remain possible and the
counter is where correctness lives: `completeCustomerTransaction` never pays more than the
account holds at the moment of service. Withdrawal amounts are fixed when the customer sets
off, so without the cap two overlapping visits can both be paid in full against the pre-overlap
balance — the read-from-code cause of the 14 December playtest's negative savings account,
reproduced deterministically in `tests/overlappingVisits.test.ts`. A closure pays exactly the
current balance; a capped visit that finds nothing left ends unpaid and is not counted as
refused, since the bank was never short of cash. Counter spawn
failure counts as turned away; withdrawal and closure visits turned away for lack of a usable
counter, working teller or route also count one refused withdrawal. Save version 16 validates the
services, current fee, town product totals, pending visit products, account product/opening day,
customer products, weather, every person's name and personality, account moods, and each
branch's existing state. Every pending visit carries a resident id that must resolve to the
register with the person copy matching the resident, and account-tied visits must belong to
that resident's own account.

## Customers and queues

`SAVE_VERSION` 48 removes the latent borrower pool and the fixed population in favour of the
town register: the residents list on the town state, accounts and visits tied to residents by
id, the borrower-flag position mirror, the arrival stream and the next-resident counter. There
is no conversion: version 47 and older saves and replay exports are rejected rather than
inventing people for a town already in flight. `SAVE_VERSION` 37 changes no state shape: adverse selection is derived deterministically at approval
from the already-persisted raw borrower rate threshold and folded into the already-persisted loan
`baseDefaultChance`. Replays containing loans would re-simulate differently, so version 36 and older
saves and replay exports are rejected with no migration. `SAVE_VERSION` 36 replaced the predetermined
default verdict with hidden `stressValue`, `troubleDayOfTerm` and stored `baseDefaultChance` on every
active loan, made recovery inputs mandatory, retuned class base default chances to 2%/6%/18%, and
increased medium/high raw rate-tolerance shifts to +150/+600bps. `SAVE_VERSION` 35 added the
display-only per-product deposit movement accumulators and seven-day history. `SAVE_VERSION` 34 added
the bank-wide daily cash limit, per-account `cashPaidTodayPence`, and the `withdrawalsLimited` daily
figure. None of those versions has a migration. `SAVE_VERSION` 33 adds per-branch notice-for-large-withdrawals state (`noticeThreshold`,
`withdrawalBookings`), the `nextWithdrawalBookingNumber` counter, a transient in-tick event
buffer, and the `withdrawalsBooked` daily figure. Withdrawals at or above an enabled threshold
are booked for next-day collection instead of paid at the counter; collections arrive as a new
`collection` visit kind through the midnight pending-visits scheduling. The standing cash rule's
08:00 target includes bookings due that day. `SAVE_VERSION` 32 adds the `withdrawalsServed` count to the daily customer figures and the
town's `lastRefusalDay` tracker, and retunes the midnight trust rules around them: the refusal penalty now scales with the share of attempts
refused, and clean days with withdrawals visibly served recover faster. `SAVE_VERSION` 31 adds each branch's `rushDelivery` record — the amount and arrival tick of a
same-day rush cash delivery in transit — plus the lazily created per-branch `rush-transit` ledger
accounts. `SAVE_VERSION` 30 adds the emergency-borrowing state: the `central-bank-borrowing` liability and
`emergency-borrowing-interest` expense ledger accounts plus the `emergencyBorrowingInterestRemainder`
accrual carry, and the `declinedEmergencyBorrowing` count in the lending figures. Any replay recorded
before the facility existed would re-simulate differently once a draw or repayment appears in its
command log, so old saves are rejected with no migration. `SAVE_VERSION` 29 adds each branch's withdrawal-history bookkeeping — `withdrawnTodayPence`
and the capped seven-entry `withdrawnHistoryPence` — validated as non-negative integer pence
with at most seven entries. When introduced they were display-only; the standing cash rule has
since come to read the busy-day figure as its floor, so they now feed behaviour — the figures record
cash actually paid at the counter, not what customers asked for, because the daily cash limit and
the balance cap can reduce a payout below the requested amount. There is no
migration: version 28 and older saves and replay exports are rejected rather than inventing
histories for branches already in flight. `SAVE_VERSION` 28 changed no state at all: the repayment
cooling-off is now derived from borrower personality, repayment count and the local economy
instead of a flat 90 days, so any replay recorded on version 27 with a repaid loan would
re-simulate differently and fail verification. `SAVE_VERSION` 27 changes no state at all: the borrower-pool refresh chance is now derived from
trust and the local economy instead of a flat constant, so any replay recorded on version 26
whose trust or economy ever left its starting point would re-simulate differently and fail
verification. Version 26 and older saves and replay exports are rejected rather than
reinterpreting their midnight history. `SAVE_VERSION` 26 adds the bank-wide `loanBandCapsPence` per-risk-band loan caps (three whole-step
money values inside the £1,000–£25,000 envelope) and the `requestedAmount` recorded on every loan
application alongside the capped offered `amount`. There is no migration: version 25 and older
saves and replay exports are rejected rather than inventing caps or asks for applications already
decided. `SAVE_VERSION` 25 adds each branch's standing cash policy record — an enabled flag plus the
minimum and maximum vault cash the rule defends — validated as a boolean flag, two non-negative
integer pence bounds with min <= max; capacity is deliberately not checked in saves because a
vault can shrink after the band is set. There is no migration: version 24 and older saves and
replay exports are rejected rather than inventing policies for branches already in flight.
`SAVE_VERSION` 24 adds the staff candidate pool and staff `look`; save validation checks exactly
three slots per role, candidate ids/fields/ranges, refill days, unique ids, the next-candidate
counter and the independent pool PRNG. There is no migration: version 23 and older saves and replay
exports are rejected rather than inventing candidates or cosmetic identities in flight. Version 23
added staff `rarity`, role-specific `ratings` and hire-fixed `dailyWagePence`; version 22 and older
was already rejected. `staff.hire` accepts an optional validated candidate id or an explicit
profile. The profile and role-only forms are dev/harness seams; omitting both hires a baseline
Common rating-50 profile. `SAVE_VERSION` 22 replaces `loanRateBps` with ordered `loanRatesBps {low,medium,high}`, adds applicant-declined-terms outcomes and counters, per-band cumulative lending statistics, and pricing-band attribution on active loans and pending recoveries. There is no migration: version 21 and older saves are rejected rather than inventing band attribution for loans already in flight. Old exported replays are unsupported and would not verify even if replayed because world shape, acceptance decisions and hashes changed. `loans.set-rate` now sets all three bands; `loans.set-band-rate` changes one band subject to low <= medium <= high. Version 21 added hidden borrower `means`, the independent credit and local-economy PRNG
states, the local-economy condition, loan recovery inputs, pending recoveries, the `recoveries`
income account and the daily recovered figure. There is no migration: version 20 and every older
save are rejected as unsupported rather than inventing hidden recovery inputs for loans already
in flight. Exported replays written before this version are rejected by the replay readers as
unsupported-version files before their commands are reapplied; even if that version gate were
bypassed, the additional world state and independent recovery draws would produce a different
final hash. Version 20 kept the version-19 tile schema but required every tile's book value to exactly match its capital components on load, with no migration. Version 19 added the per-tile `foundation` boolean to the tile schema. Version 18 stored the same world schema as version 17: two-tile desks and people (names
and personalities) on accounts, pending visits and customers, account moods, today's and
tomorrow's weather, bank-wide service switches, the current-account fee, account products and
opening days, product-tagged visits and customers, and per-product switching counts. The version
increased without a schema change because minimum room sizes alter deterministic outcomes; there
is no migration. Version 15 added the product fields; version 14 stored each branch's opened
state; version 13 stored plot ids. Version 12 added town and rival-customer state.
Version 11 stored one vault cash ledger
account and one pending cash order per branch; earlier version 9 added lending state on top of version 8, which added plain-data customers, banking state, the next customer/queue/account
numbers, pending cash orders, interest remainders, and today/yesterday customer figures.
Customers store position, status, assigned counter, arrival tick, queue ordinal, waiting and
patience, service timing, visit type, account reference, resident and borrower references,
transaction type and amount, remaining
path and target/layout revision, route-failure revision/target, and leaving/unstaffed
timestamps. These are deliberate world data so save/reload remains exact. No migration exists.

Customer movement uses the deterministic one-tile BFS described for staff, with customer access
rules. Counter customer sides must be customer-reachable and staff sides staff-reachable. Entry
distances use one reverse multi-source flood fill from the target rather than one search per
bottom tile. Customers choose the staffed counter with fewest queued or heading customers, ties
by counter id. Queue positions run straight outward from the customer side while valid and
overflow shares the last tile. Base service takes 4–10 minutes and base queue patience 15–30 minutes.
The serving teller's speed multiplies service duration linearly (140%/100%/60% at ratings 0/50/100,
integer arithmetic, minimum one tick). Teller friendliness is attached as the integer average of
all tellers paid and not fired that day — the visible service atmosphere of the shift — and scales
patience piecewise-linearly (80%/100%/130% at ratings 0/50/100) before the impatient-personality
multiplier. No additional random draws are consumed. Counter loss reassigns customers immediately; without any staffed counter they wait 10 minutes.
Unserved customers leave at 17:00 and trapped leavers vanish after 30 minutes. Leaving customers
ignore room and staff-side restrictions, but not walls, vault doors or blocking items.

Counter arrivals still occur from 09:00 to 16:30 and are doubled from 12:00 to 14:00. The flat
applicant generator is gone: joiner visits are scheduled by the nightly town switch. Savings
joiners deposit £100 to £2,000 and current-account joiners deposit £50 to £800. Unserved joiners
inside count towards the shared account maximum; if there is no room or no usable vault, the
joiner does not appear and is counted once as a lost joiner. Each savings account independently
has a 0.2 chance of a routine holder visit per day across the whole bank; current accounts have a
0.4 chance. Visits never occur while the holder is already inside or for an account marked
`leaving`.

Holder intent and amount are fixed on arrival. The holder pays in with a 55% probability at the
rival rate, plus 10 probability points per point above it, clamped between 20% and 80%;
otherwise they withdraw. Closures are no longer random holder decisions: they belong to town
leaver visits. Routine savings transactions are £20 to £500, never above the balance; routine current-account
transactions are £10 to £200. A withdrawer with under the product minimum takes everything and a
zero balance pays in. Money moves only when service completes.
If vault cash cannot cover a withdrawal or closure, all of it is refused and counted. A completed
closure removes the account and clears the served customer's account reference before they
leave.

Daily figures are arrived, served, gave up, unserved at closing, turned away, total/average
wait, accounts opened/closed/lost, paid in, withdrawn, withdrawals refused, interest
paid/earned, and current-account fees collected. The browser shows customer purpose and amount on hover and a Today panel comparing
current and previous figures. Overnight acceleration waits for customers as well as staff.

## Loan desks and loan applicants

A chair serves at most one workstation, whether as a teller chair, an officer's front chair or
an applicant's rear chair. Among counters and desks that would otherwise work, the one placed
first (lowest item number) keeps the chair and the other workstation is not usable; claims are
derived in a single pass in placement order along with everything else in the cached layout
derivation. Likewise a floor tile belongs to at most one desk's waiting line: lines are claimed in
placement order and each later line stops before an already-claimed tile. Hovering a blocked desk
or counter says its chair is already in use.

A usable loan desk is a desk in a valid office with a chair in front of it (the staff side, the
direction it faces) and a chair behind. The front chair must be reachable by staff; the rear chair
must be reachable from the street under the applicant chair rules below. `getUsableLoanDesks` derives
them in the same per-world, per-layout cache as counters, and `loanDeskStatus` explains why a desk
does not work for hover text, including the number of waiting places. Office validity itself is
unchanged.

A desk's waiting places are the rear chair, then free office floor tiles in a straight line
beyond it continuing opposite the facing, stopping at a wall, the room edge or any item (including
another chair). There is one
applicant per place, counting those still walking to it. New applicants join the staffed desk with
the shortest line that has a free place; if none has one — or no desk is usable or staffed — they
are counted as turned away from loans. Applicants who lose their place (layout change, shrinking
line, officer fired) take a free place at another staffed desk; if staffed desks exist but are
full they leave and count as gave up, and if no desk is staffed they wait in a usable desk line,
still one per place, subject to the usual unstaffed timeout.

Loan applicants use a separate movement access. Chairs block them except the rear chair of the
desk they are heading to and any chair they are already on (they may always leave their chair).
They may enter only offices that contain a usable loan desk; banking halls remain public and vault
doors stay closed. Other customers cannot enter offices. Applicants arrive inside the same
hours and midday doubling as other visits, driven by the per-resident demand loop described in
the town section, queue with 30–60 minute patience, and
the base interview takes 20–40 minutes in the rear chair before the interviewing officer's speed
multiplier (the same 140%/100%/60% duration mapping as teller service). No money moves. Loan figures (arrived,
interviewed, gave up, turned away, unserved at closing) are recorded in separate
`loanFiguresToday/Yesterday` world fields; every arrived applicant ends each day as exactly one of
interviewed, gave up or unserved at closing. Walls and items can never be placed on occupied
tiles, and a layout change either re-paths applicants or sends them home, so nobody is ever stuck.

## Lending

`loans.set-rate` (100–2000 basis points in steps of 25, starting at 700), `loans.set-strictness`
(`strict`/`normal`/`loose`, starting `normal`) and `loans.set-minimum-reserve` (whole pounds,
starting £10,000) are free settings commands in the same shape as the savings settings. There
is no aggregate applicant-expectation curve any more: applicant flow is the register demand
described in the town section, the advertised low band rate deciding who is in the market at
all.

When a loan interview finishes, `decideLoanApplication` in `packages/sim/src/loans.ts` — the
single decision point, so a later milestone can let the player override some outcomes — draws
the ask and the term (28, 56 or 84 days) from the seeded generator. The applicant's true
creditworthiness is not drawn here: a register borrower carries it as a hidden persistent
trait (45/30/25 low/medium/high at creation), the interview produces only the noisy assessment
described in the credit-memory section, and the legacy walk-in seam draws a one-off
creditworthiness in the same proportions. The ask follows the borrower: a borrower from the
register asks a uniform whole-hundred
amount between £1,000 and a per-borrower maximum that scales with their hidden means
(£5,200 base plus £21,350 times means, before the economy factor) and with the local economy
(`localEconomyLoanAskFactor`: strong 1.15, steady 1.0, soft 0.85, slump 0.7 — deliberately a
gentler slope than the recovery factor), clamped to the £1,000–£25,000 envelope. Calibrated so
the steady-economy mean ask lands near £10,000 for low, £8,000 for medium and £5,500 for high
creditworthiness, each within 5% across seeds 1–5. The legacy walk-in seam — a null or unknown
borrower id — keeps the retired flat £1,000–£15,000 formula and exactly its old draw order; both
paths consume the single ask draw in the same position. The bank then offers at most the
decision band's cap from `world.loanBandCapsPence` (each £1,000–£25,000 in whole hundreds,
starting at the £25,000 maximum, set bank-wide by the free `loans.set-band-cap {band, capPence}`
command with no ordering rule between bands). The borrower always accepts the smaller amount, so
capping consumes no draws and everything downstream reads the offered amount. Strictness is
checked first (strict approves low only, normal low and medium, loose everything), then the
reserve rule against the offered amount: central bank reserves minus any pending cash orders and
committed shipment fees minus the offered amount must not fall below the minimum reserve.
Approved loans
post a double-entry transfer from `central-bank-reserves` to the `loans` asset account at the
current rate, fixed for that loan; the application is recorded (day, requested amount, offered
amount, term, assessment, rate,
result, reason, borrower id) in a log capped at the latest 200.

Default behaviour is drawn at approval: every approved loan draws a hidden stress value uniform
in [0,1) and a uniformly drawn trouble day of its term, both from the legacy `prng` stream —
the stress draw sits in the exact position of the retired verdict draw, and the trouble-day
draw is unconditional. The verdict itself is no longer predetermined: on the trouble day the
loan defaults if its stress value falls below the stored `baseDefaultChance` — the hidden-truth
class base (2%/6%/18% for low/medium/high), scaled for register borrowers by the
adverse-selection factor — multiplied by the local-economy factor in force that day; otherwise
it is never tested again. Recovery inputs are drawn for every approved loan, since any loan can
default once the economy weighs in: the independent `creditPrng` copies or draws the borrower
means, then a recovery noise value and a whole-day delay (`7 + floor(u * 36)`, therefore 7–42
inclusive). Register borrowers reuse their persistent means without consuming a means draw;
walk-ins without a borrower record consume a one-off means draw first. Recovery inputs are
stored on `ActiveLoan` exactly like the stress value and trouble day.

`processLoansMidnight` runs at minute 0: each active loan pays interest on its outstanding
balance at annual rate / 28 days using the same integer remainder method as savings interest
(per-loan remainder), plus an equal daily share of the original principal with the final day
taking the remainder — one ledger transaction debiting reserves and crediting `loans` and
`loan-interest-income`. On the default day there is no payment and the outstanding balance is
still written off in full against `loan-losses`. The processor returns one aggregated
`loan.written-off` event for the midnight (count and total pence), which `step` emits without
changing world behaviour or the hash. The loan leaves `world.loans`, but a
`PendingLoanRecovery` enters `world.pendingRecoveries` with loan id, optional borrower id, due
day, outstanding at default, means and noise. Pending recoveries are world state, serialized
and hashed.

`processLoanRecoveriesMidnight` runs later in the same midnight sequence, after town processing
(which includes weather and the local-economy transition). On the due day it rescales recovery
noise above the exact-zero threshold 0.15 into [0,1), forms
`min(0.85, 0.85 * means^0.2 * scaledNoise^0.5)`, multiplies by the due day's economy factor
(strong 1.15, steady 1, soft 0.75, slump 0.5), clamps again, floors gross pence and deducts a
20% collection cost. The net amount debits central-bank reserves and credits `recoveries`; it
never offsets `loan-losses` and never exceeds that loan's write-off. Repaid and written-off
loans leave `world.loans`. Cumulative player-visible outcomes are attributed by pricing band in
`world.loanBandStats`: loans made, repaid, defaulted, declined terms, amount lent, interest,
write-offs and recoveries. Lending figures (approved, declined for risk, declined for reserves,
declined terms, amount lent, principal repaid, interest received, defaults, amount written off, recovered) are
kept in `lendingFiguresToday/Yesterday` and roll over at midnight with the other daily figures.
The serialization validates every loan, application and pending-recovery field, requires the
`loans` ledger balance to equal the sum of outstanding principal exactly, and forbids a pending
recovery that duplicates or references an active loan id.

Loan officers are hired from the candidate pool with `staff.hire` role `loan-officer`; baseline dev/harness hires still cost the placeholder £120 daily wage at common 50/50.
Their pay, shift, walking, assignment, firing and layout-change behaviour matches tellers, with
usable loan desks as their workstations. Staff `counterId` references the workstation item — a
teller counter for tellers or a desk for loan officers.

## Ledger

Ledger entries are signed integer pence: positive amounts are debits and negative amounts are
credits. Every transaction must contain at least two entries and sum to zero. The ledger
validates the whole transaction before mutating anything. It rejects unknown accounts,
non-integer money, unbalanced transactions, unsafe resulting balances, and transactions that
would make the vault cash balance negative.

Current accounts are:

- `cash-<branch-id>` (`asset`) — cash physically usable in that branch's vault;
- `central-bank-reserves` (`asset`) — reserves held at the central bank;
- `land` (`asset`);
- `premises` (`asset`);
- `equipment` (`asset`);
- `savings-deposits` (`liability`);
- `current-deposits` (`liability`);
- `share-capital` (`equity`);
- `interest-income` (`income`);
- `fee-income` (`income`);
- `miscellaneous-expense` (`expense`);
- `write-offs` (`expense`);
- `wages` (`expense`);
- `loans` (`asset`);
- `loan-interest-income` (`income`);
- `loan-losses` (`expense`);
- `recoveries` (`income`);
- `interest-expense` (`expense`);
- `transit-fees` (`expense`).

Teller cash adds dynamic asset accounts at runtime: one `cash-desk-…` drawer per teller counter
and one `cash-carried-…` in-transit account per teller mid-trip, created lazily on first use.
Cash collections add one `collection-transit-…` account per branch, holding picked-up cash
from the 8am van departure until the midnight credit to reserves. Shipments in both directions
charge a flat £30 transit fee at execution — never at scheduling, never on cancellation —
posted to the `transit-fees` expense account with money leaving the bank on the wages rail
(reserves first, then vault cash). A shipment that moves no cash charges no fee.

Opening capital is posted through the same ledger path as every other transaction. The default
is £150,000 (15,000,000 pence), initially in central-bank reserves. When a plot is chosen, a
following `Plot purchase` transaction debits `land` and credits reserves for its exact price,
so High Street leaves £120,000 of reserves and Edge of town leaves £145,000. Balances are stored in
debit-positive form, so the sum of all balances remains zero. Transaction history is capped at
1,000 recent entries; balances are authoritative and are not reconstructed from the capped
history. Each product's deposits liability must equal the sum of that product's account balances
exactly; total deposits and the player's money include both products.

`world.moneyFigures` adds the income and expense accounts up per day. Because the transaction
history is capped, the figures are derived from balances, never transactions: at each midnight
rollover `packages/sim/src/moneyFigures.ts` records the balance of every account the ledger
types as `income` or `expense`, so today's figure for an account is its balance now minus its
balance at the start of the day. The account set is enumerated from the ledger itself rather
than hand-picked, so a future income or expense account cannot silently drop out of the totals.
The roll happens in `step.ts` immediately beside `rollCustomerDailyFigures`, after the midnight
banking and loan write-off postings and before recoveries, so every posting lands in the same
day-column here as in the existing customer rows: interest and write-offs belong to the day
ending, recoveries to the day beginning. The state — start-of-day balances, yesterday's
movements and up to seven completed days of per-account movements — is plain JSON, saved and
validated like the rest of the world and included in the hash; saves contradicting the ledger's
income/expense account set are rejected. The reconciliation invariant is exact: with no capital
injection, each day's profit (income minus expenses across all tracked accounts) equals the
day's change in net worth, because the ledger balances to zero and net worth is the asset and
liability side of that identity. The display grouping — which accounts are income rows, which
are cost rows, which fall into "other" — is the game shell's concern (`moneyDisplay.ts`); the
sim keeps only the signed per-account movements.

## Banking products and services

The world stores service switches, the savings rate, current-account fee, optional player account
limit, deposit accounts with product, opening day, integer balance and per-account interest
remainder, the next account number, and the reserve interest remainder. Each branch stores its
pending cash order, optionally a pending cash collection, its standing cash policy, and exactly one `cash-<branch-id>`
vault asset account in the bank-wide ledger.
Savings, current accounts and personal loans can each be enabled or disabled with `service.set`;
disabling a service prevents only new customers or applicants, while existing accounts, loans and
already scheduled joiners continue. The savings rate starts at 2%, can be commanded from 0% to 10%
in 0.25% steps, and the rival rate is fixed at 2%. `current.set-fee` sets a weekly fee from 0 to
300 pence in 25-pence steps; it starts at 100 and Castlegate's is fixed at 100. The account limit
is `null` by default; lowering it never closes existing accounts.

Current accounts pay no interest. At every seventh midnight from each account's opening day, the
smaller of the weekly fee and the balance is posted from `current-deposits` to `fee-income`; no
vault cash moves and the balance cannot overdraw. Account capacity, the player limit and the town
population count savings and current accounts together.

Banking derived capacity is cached outside the world in a `WeakMap`, keyed by world object and
by the revision of every branch. Branch-local staff, customer, room and movement caches are
keyed by their branch object. Cached data is never saved or hashed, and one branch cannot read
another branch's results. Vault capacity and account capacity are bank-wide totals summed over
all branches. A usable vault is a valid vault with positive reachable-safe capacity. Vault capacity
is £100,000 per reachable safe in valid vaults. Account capacity is 100 accounts per filing
cabinet in valid offices. The account maximum is the lowest of account capacity, the player
limit, and the town's live population. Account opening is checked again when service completes;
without a usable vault or room, no account opens and the applicant is counted lost.

Costs are paid from reserves first and vault cash second, while affordability uses their sum.
Refunds go to reserves. `cash.order` replaces the one pending order, with amount 0 cancelling
it; ordering more than current reserves is rejected. At the next 08:00 the order moves as much
as the order, reserves, and free vault space allow, and any undeliverable remainder is dropped.
`cash.set-policy` records a branch's standing cash rule — enabled flag plus minimum and maximum
vault cash — with no ledger entries; the maximum is checked against current vault capacity only
while enabling, so a vault that has since shrunk can always be switched off. Both the rule and the
notice threshold carry an `auto` flag. New branches start enabled in auto: once a week (days 1, 8,
15, ...) `applyAutoCashMaintenance` runs in the 08:00 cycle before the rule and re-reads the band
through `autoCashBandPence` — the busiest of the last seven completed days' counter withdrawals
rounded up to £500, floored at £3,000, capped at half the vault capacity, maximum twice the minimum
and never above capacity — and re-reads the notice threshold from `suggestedNoticeThresholdPence`;
the two flags are independent. The band can come down as well as go up, a moved band emits one
`cash.policy-auto-band` event, and a quiet week emits nothing. Any `cash.set-policy` or
`cash.set-notice-threshold` command clears the corresponding flag (a typed band is a manual band);
`cash.use-auto` sets it again and recomputes immediately rather than waiting for the week. The rule
never acts before the branch opens, and in auto it stays quiet while vault capacity is zero — a
manual band keeps the no-safe order event as its feedback. `SAVE_VERSION` 51 adds the two flags and
the new defaults without migration: older saves are rejected by design. The 08:00 cash
cycle lives in `cashShipments.ts`: each branch first ships any manually scheduled order and
collection, and only when no manual shipment was due does an enabled rule act — collecting vault
cash above the refill-adjusted maximum down to the adjusted midpoint, or ordering up to that midpoint
when below the adjusted minimum, capped by reserves net of the transit fee and free vault space and
reported through `cash.policy-collect` and `cash.policy-order` events. The adjustment is
`getDrawerRefillDemandPence(world, branch)`: the same below-float-to-mid-band sizing used by real
morning refills, summed over the usable counters the branch's non-fired tellers can staff, so the
player's band describes vault cash left after those refills. Both directions are guarded by a floor
of the branch's busiest recorded withdrawal day plus the day's bookings due; that floor is still
compared with pre-refill vault cash because drawer cash can pay withdrawals too. The events carry
`guardKeptPence`/`guardAddedPence` so the panel can say when the guard acted, `drawerRefillPence` so
messages can state the after-fill target, and order `shortfallReason` values of `reserves`,
`vault-space`, `no-safe`, or null. Policy shipments write the same pending fields and ride the same
transit account, fee and midnight credit as manual ones. After every command and at the end of
every step, vault cash above capacity is transferred back to reserves.

At 00:00, exact integer interest is posted for the day that has just ended. For each balance,
the numerator is balance times annual basis points plus the stored remainder, divided by
280,000 (10,000 x 28 days). Reserves earn 2% annually with one remainder; every savings account
has its own remainder. Vault cash still earns nothing by design. Savings interest is debited to
interest expense and credited to deposits; reserve interest is debited to interest income and
credited to reserves. The ledger postings are exactly the sums credited to accounts, and a
closing account loses its fraction of a penny.

## Serialisation and hashing

`serialise(world)` writes a versioned JSON envelope:

```json
{ "version": 48, "world": { "...": "..." } }
```

`deserialise(text)` validates the version and reconstructs a normalized plain-data world. It
checks account types, balance/account correspondence, zero-sum account balances, transaction
shape and balance, `tx-N` transaction ids, the next transaction number invariant, history cap,
transaction ticks, PRNG range, a non-empty branch list, unique branch ids, each branch's grid
dimensions, branch plot ids, tile array length, tile values, layout revision, non-negative
cash, item bounds/ids/overlap, item indoor-floor/structure placement, item-door adjacency,
item/staff/customer id uniqueness across all branches, customer queue-ordinal uniqueness
across all branches, role-correct workstation references within the owning branch,
zone values, zones on structure tiles, the premises/tile-book invariant, the
equipment/item-book invariant, service shapes, savings-rate/limit shape, current-fee range,
account products/ids/balances/opening days, account numbering, per-product deposit/account ledger
equality, customer visit type/product/transaction type/amount,
unserved applicant, holder and loan visit shapes, missing or negative daily money figures, loan daily figures, staff roles, looks and role-correct workstation references, candidate-pool slots/candidates/refills/counter/PRNG, customer/account
reference uniqueness and existence, pending-order and remainder ranges, town product totals, and
vault cash capacity. The register invariants are checked exactly: unique resident ids, unique
full names, the population figure matching the register length, the borrower-flag mirror equal
to the ascending positions of the flagged residents, every account's owner resolving to a
resident whose bank is `'you'` and who matches the account's person copy in name, personality
and livelihood — and the affiliation invariant in reverse: every resident whose bank is `'you'`
owns at least one account — every pending visit's resident resolving with a matching person copy, and the
next resident number sitting above every existing id. The lending invariants span both banks:
no resident holds loans at the player and the society at once, every society loan names a
resident who exists, the society's loan applications, book entries and rates validate in shape
and range, and the lender-choice and rival-loan streams validate in range like every other
PRNG.
Loan applicants walking in or leaving may transiently stand on any chair (for example the applicant
chair of a desk that was just removed or whose officer was fired), but a queuing or interviewed
applicant may only ever be on the rear chair of the desk their `counterId` references; any other
chair position is rejected as outside the allowed customer floor. Unsupported versions and
malformed saves throw errors. No migration path exists: each version increase — most recently
version 50's resident money — leaves older saves unsupported.

`hashWorld(world)` first canonicalises the JSON representation by recursively sorting object
keys, then hashes it with 64-bit FNV-1a. The hash is stable across object key insertion order
and across JavaScript runtimes using the same world data. It is a determinism checksum, not a
cryptographic integrity hash.

## Replay

A command log entry records `{ tick, command }`. `replay(config, commandLog, ticks)` creates a
fresh world and applies entries at their recorded world ticks. Entries must have non-decreasing
ticks; entries at the same tick are applied in array order, never sorted or reordered.

Commands recorded at the final replay tick are included. This matters because a player can
issue commands while paused at the current tick after the last completed step. Replaying only
while stepping forward would silently drop those commands.

The game controller records every command it sends, including rejected commands, because those
commands are part of the exact input sequence. Export replay writes JSON containing the initial
world config (seed, starting cash, and either explicit dimensions or `plotId`), command
log, final tick, save version, and final hash. Replay files from older save versions are rejected with the actual and
expected versions. The headless runner validates those resolved config fields and checks
the file with:

```sh
pnpm sim --replay <file>
```

The runner exits nonzero when the replayed hash differs.

## Local save files

Browser saves are game-layer files, not browser storage and not a second sim validation
mechanism. A save is JSON with top-level `"reserveSave": 1`, display/loading metadata
(name, kind, real save time, save version, town/plot, game day/time, `netWorthPence`, and
resume speed), the original `WorldConfig`, the controller's complete command log, and
`state` set to the parsed envelope produced by `serialise(world)`. `netWorthPence` is
`getNetWorthBalance(world)`, the same figure as the HUD's "Net worth" line. Loading
reconstructs the world only with `deserialise(JSON.stringify(file.state))`; `meta.saveVersion`
must equal the current `SAVE_VERSION` before the row is loadable. Older saves are listed but never migrated.
UI-only state - armed tool, open panel/category, item facing, last message, refusal-watch
progress and camera - is deliberately omitted and starts fresh. Camera state also naturally
resets because the Pixi stage is recreated when a save is loaded. A loaded controller starts
paused, with the saved non-zero speed restored as its resume speed. Because config and the
full command log are restored, exporting a replay after loading still verifies from tick 0.

The files live in the gitignored `<repo root>/.saves/` directory and exist only through the
Vite dev server plugin. `/local-saves` supports list/create, and `/local-saves/<id>` supports
read/delete. Ids must match `^[0-9]{8}-[0-9]{6}-[0-9a-f]{6,16}$`; that validation happens
before the only permitted path construction, `.saves/<id>.json`. Bodies are capped at 20 MB,
must be JSON, and must carry the top-level save marker. POST requires
`Content-Type: application/json` (parameters such as a charset are allowed) and mutation
requests are rejected before any write when `Sec-Fetch-Site` is present and neither
`same-origin` nor `none`, or when an `Origin` host:port differs from the request `Host`.
GET is not given cross-origin read headers, so browsers already block those reads. Writes go
to a temporary file inside `.saves/` and are renamed atomically so an interrupted write
cannot appear as a partial save. After a successful autosave write the server keeps only the
three newest autosaves ordered by server-generated id, never by client-supplied
`meta.savedAt`; manual saves are never pruned. Malformed files are listed with null metadata
so they can be deleted, and one malformed file does not affect the rest of the list. `server.watch.ignored` excludes
`.saves/`; this is pinned by a test, and can also be checked manually by saving while
`pnpm dev` is running and confirming that no browser reload/HMR occurs.

`pnpm dev:sandbox` runs the same game in sandbox mode (`vite --mode sandbox --port 5174
--strictPort`): saves resolve to the gitignored `.saves-sandbox/` instead of `.saves/`, so test
and verification sessions — including the autosave Main menu always writes — can never prune or
overwrite the player's saves. The strict fixed port fails rather than silently sharing whichever
server is already running. Plain `pnpm dev` keeps port 5173 and `.saves/` exactly as before.

Because opening branches is not yet part of play, test-only branch creation is outside the
recorded command stream and command-log replay still starts from the normal one-branch world.
Multi-branch determinism is instead covered by save/reload and lockstep stepping of the restored
copies.

## Browser shell

A new game starts in a React county-map screen rather than with a world. The map is plain SVG
shapes and text. It lists five towns; locked towns are selectable for information but expose no
start action. Ashcombe shows the population, Castlegate's initial 2,000 customers at 2.00%, the
£150,000 starting cash, both plot cards, their size/price/joiner effect and money left. The
screen holds no `GameController`, so nothing ticks and game keyboard shortcuts are inert. Buying
a plot constructs `GameController(seed, plotId)`. The map also has an always-enabled Choose save
button; the shell then moves between explicit map, saves and game screens. A save loaded from
the saves screen starts paused. The game HUD can save manually, autosaves every five real
minutes while mounted, and Main menu first ensures the autosave is up to date before stopping
the controller and returning to the map.

The in-game Map button is a visit, not a screen replacement: the shell keeps the game screen and
`GameController` mounted, sets `countyMapOpen`, and renders the same `RegionMap` in visit mode
over an inert, aria-hidden branch. `mapShell.ts` owns the pure shell transitions and the
clock/input boundary; `regionMapModel.ts` owns which controls each map mode can show. The visit
subscribes to the controller snapshot, so Ashcombe's population and bank split are current,
while every plot, regulator, start and save control is absent. Opening the map stops the
controller synchronously; the restarted frame loop's first frame contributes zero elapsed time
through `frameElapsedMs`, so the length of the visit is never caught up as simulation time.
Keyboard, pointer, wheel and camera-key handlers are disabled by the same boundary, and held
camera keys are cleared. Because the HUD stays mounted, its panel/tool/speed state and
five-minute autosave interval survive the visit. Return to branch or Escape clears only the
overlay.

Save writes — building the file included — run inside
the failure boundary in `saveWrites.ts`, because a world that fails validation cannot be
serialised at all and a build-time throw escaping the click handler was the playtest's invisible
Save button: any failure, construction or write, surfaces as a "Save failed" message and the
busy state always clears. Autosave failures report the same way but deduplicate: an identical
failure repeating while the broken state persists is shown once, and a successful save re-arms
the reporting.

Player-facing dates come from one pure sim function, `formatCalendarDate(day)` in `time.ts` (day 1 is
01/01/26, real month lengths and leap years, integer arithmetic, no `Date`). The sim uses it for the
town-log lines it writes — those texts are stored in the world, so they are in the hash — and the game uses it
for the header, panels, cards and save names. No rule reads it; every rule keeps counting day numbers.

The React HUD uses an external-store-style snapshot exposed by `GameController`. The controller
owns the mutable world privately, runs the fixed-timestep loop, forwards events from `step` and
`applyCommand`, records the replay log, exposes read-only world access to the renderer, and
provides speed, grouped toolbar, item rotation, highlight, quoting, banking status and
replay-export actions. The header shows reserves and branch-1 vault cash out of branch-1
capacity alongside the drawer total, with a per-counter tooltip in counter order. The Bank panel
shows savings and rival rates, accounts and capacity, deposits, player equity in the banking
operation, warnings, account-limit controls, and whole-pound cash orders; it adds vault, drawer
and cash-on-hand rows. Its standing-cash-rule control labels the band as cash to keep in the vault
after drawers are filled and shows the drawer total beside the inputs. A plain-English drawers-short
warning appears when vault cash plus the cash in staffed drawers is below the sum of those drawers'
refill targets, using the same simulation refill-plan helper as the cash rule and the real morning
refill to decide which counters are staffed. The Town panel shows
the population and how it splits between the two banks, the branch plot name and its joiner
effect. React reads formatted
snapshot values and changes banking state only through simulation commands; it does not inspect
or mutate ledger internals.

The header is a fixed two-row shape (`4.5rem`, or `4.1rem` below 900px) that never changes
whatever it shows: row one is the figures, row two the Map button, panel buttons, the speed
controls and the single warning slot, dead last. Because the panels anchor to the header's bottom edge, the fixed
height holds them still too. Row one never wraps; every figure in it is rigid, and when the row
overflows the HUD hides the least important figures one at a time — the ephemeral counters before
tomorrow's forecast, the day, clock and money never — measuring the overflow in a layout effect
so the iterations never paint, and resetting the hiding when the window resizes. The slot is
driven by `headerSlotDisplay.ts`, a pure presentation model: everything transient — the terminal
and crisis warnings, the filing warning, alert and info messages — is one typed input, sorted by
a fixed severity order (proximity to losing the bank first), the primary shown with a count of
the rest, the full list in the hover dropdown, and click actions keyed by kind so the countdown
warnings keep the behaviour they had as scattered buttons. Two clipping rules are load-bearing
and easy to regress: neither the slot nor its row may clip overflow, or the absolutely positioned
hover list is cut off invisibly. Ordinary messages expire after `STATUS_MESSAGE_DURATION_MS` of
real time — ten seconds — stamped on every write and checked by the frame loop on every frame
rather than per tick, so expiry runs while paused too; alerts are never expired.

Panels share one layout rule with the header: a panel never scrolls sideways, because a
sideways-scrolled panel hides its own controls with no way back. Panel tables are small-type and
inside their own horizontal scroll boxes, so genuinely wide figures can only ever scroll the
table, never the panel. The Lending panel's assessed-risk table is transposed — the measures as
rows, the three bands as columns — because eight columns of mixed counts and money cannot fit
240px readably while three bands can; the data is unchanged. Its band-rates help text opens on
hover or focus of its heading like every other help text, rather than rendering permanently.
The same panel reads the register two ways: the count of residents currently in the market at
the advertised low rate against the town's population (`countInMarketResidents`, the honest
replacement for the retired noiseless demand multiplier), and the count and outstanding
principal of active loans whose borrower still banks with Castlegate.

The filing-cabinet warning is display-only derivation over figures the snapshot already carried,
owned by `filingDisplay.ts`: the amber count from 90% of cabinet capacity, the red full notice,
and the player-limit exclusion are pure functions, and the 90% figure is a game-package constant
because it is presentation tuning, not simulation. In the header it competes in the single
warning slot like everything else that comes and goes. The card is unlike the other cards in two
ways. It is derived from the world each frame rather than from events — account growth is
gradual, so no single tick "fills" the cabinets, and an event would either be noise or a lie —
and it never touches the game speed, the first card that does not pause; the edge detector in
the controller watches fullness frame-to-frame (the pattern `noteBankRunTransition` established)
so it catches fullness reached through play, through a sold cabinet, or already present in a
loaded save. Nothing about it is saved or hashed: there is no world state, no SAVE_VERSION bump
and no event type.

The browser interface uses a slim status bar at the top and a slim bottom category rail with a
flyout menu system driven by the data-only `BUILD_MENU` definition in `buildMenu.ts`. The
permanent category order is Foundations, Walls & Doors, Flooring, Rooms, Objects and Remove.
At most one flyout is open at a time; it anchors above the bottom-left of the rail with large
icon-and-label grid entries and a detail area showing concise description copy, exact fixed costs
derived from exported sim constants and room requirements rendered from sim-exported definitions.
Menu configuration owns only presentation metadata — never eligibility, pricing or placement
rules. The floor tool keeps its id and the `build.floor` command but is labelled Paving, because
it lays outdoor non-structural paving only; future flooring materials are out of scope and no
tile-schema preparation exists for them.

The game is always in exactly one of two states: neutral inspect mode (no tool armed) or an
active build tool. Neutral is the default when a new game starts and is the absence of a tool —
it never appears as a menu entry, category or button. In neutral, map clicks and drags do nothing
(no commands, ghosts or cursor quotes), pressing R does nothing, no category is highlighted, and
the rail's active-tool summary reads `Inspect`. Hover inspection is tool-independent and keeps
working in neutral: hovering a derived room still shows its live requirements popup and hovering
a person still shows their text. Neutral is entered three ways: clicking the active tool's entry
in its flyout toggles it off; layered Escape closes the open flyout first or otherwise deselects
the active tool (exactly one layer per press, and never while typing in an editable input); and a
clean right-click — press and release on the canvas without meaningful movement — deselects. A
right-click that cancels an in-progress construction drag takes precedence and never deselects.
Camera panning is exclusively keyboard-driven (WASD and arrow keys): no mouse button pans, and
right-drag does nothing at all. Because preview and commit read the active tool at event time
rather than capturing it at drag start, deselecting mid-drag with Escape kills the drag — the
ghost disappears and the release commits nothing; this universal back-out semantics is pinned by
a regression test.
Flyouts are persistent palettes: selecting a tool no longer closes them — they close only by
clicking their category again, the × control or the layered Escape, and they stay non-modal.

The active category is highlighted independently of the
open flyout, the rail shows the active tool summary (with facing and `(R)` for item placement
tools), and Indoor/Main menu/Save game/Export replay live in a separated utility area. Bulldoze and demolish are
drag-rectangle tools; sell is strictly click-only — a press and release on different tiles
commits no sale and never becomes a rectangle selection. Removal ghosts are drawn from the
quote's affected tiles rather than the geometric drag rectangle, so demolish highlights only
structure tiles and selling a desk highlights its whole footprint. Cursor previews are formatted
by a shared pure helper: cost-bearing commands show `Cost £X`, sales show
`Refund £X, write-off £Y`, no-refund demolition shows `No refund, write-off £Y`, and bulldozing
items appends an honest `, destroys N items` count. The shell is a vertical flex layout: the construction rail remains one row, using compact spacing and
horizontal scrolling at narrower widths rather than wrapping into a taller toolbar, and the
canvas host simply takes the remaining space, so neither
bar can cover plot tiles. HUD elements still use normal DOM pointer handling and never build
underneath.

The room-requirements popup is driven by the shared simulation requirement definitions. Selecting
a room tool shows the neutral static rows, including the minimum-area rows; hovering a derived
room replaces them with that room's live evaluation, so an undersized room shows its current
interior-tile count. The panel is constrained inside the flexible stage at small viewport sizes
and does not cover the toolbar.

The pre-opening checklist card is anchored to the top-left of the play area, just below the
status bar using the same measured inset as the management panels, so it never collides with the
bottom-left construction flyouts. When the room popup renders on the left while the checklist is
visible, its top edge yields below the card's measured bottom edge (the minimised card is
shorter, so the popup rises accordingly); the right-side behaviour is unchanged.

PixiJS rendering is isolated in `worldRenderer.ts`. The renderer receives the world through a
deeply read-only TypeScript type. Tiles are small graphics objects inside one camera container.
The renderer initially draws the finite plot once, then redraws only tiles reported by
`world.tiles-changed` and redraws the small item/room overlays after tile or item events. Grid
lines and enclosure/ghost overlays are separate graphics layers. Room labels are counter-scaled
so their glyphs remain at least 12 px tall on screen at the default zoom; invalid rooms use a
strong red label, tint and border. Item placement ghosts include the current facing arrow. Grid
stroke width is adjusted in world units as zoom changes so the grid remains visible at small and
large zooms. No map redraw is needed for ordinary time ticks because ticks do not alter tiles.

Nothing in the render loop may create PixiJS objects every frame: reuse them, and destroy them
fully when they go. The rule exists because of text. In PixiJS 8 a `TextStyle` carries a
per-instance id that forms part of the engine's text-texture cache key, and keys the cache
releases are nulled rather than deleted — so a `new Text` with a fresh inline style object is a
brand-new cache key every time, and recreating text each frame grows that key-set without bound
(measured: about 69 bytes per dead key, roughly 30 MB an hour with two stacked tiles at 60 fps)
until the browser engine itself throws — the day-125 playtest blank, `RangeError: Too many
properties to enumerate` inside `getManagedTexture` after three and a half hours of queues. The
shape that avoids it: shared `TextStyle` instances, so identical text reuses one cache entry
everywhere, and object reuse — the customer-count labels reconcile one `Text` per stacked tile
in `stackLabels.ts`, created when the stack appears, retextured in place when the count changes,
destroyed only when the stack disperses; the room and dimension labels are pooled the same way.
Sprites that share module-cached textures are cheap to recreate and fully released, but text
never is.

The browser displays only `branch-1` in this milestone; there are no branch-selection controls.
The controller keeps derived room evaluations for that branch outside the world in a small cache and
invalidates it only when a forwarded event reports changed tiles or items. Vault and account
capacity use the simulation's own per-world, per-layout `getVaultCashCapacity` derivation cache.
Ordinary ticks, camera movement, pointer movement, speed changes and toolbar changes therefore
reuse previous analysis. Derived data is never stored in `World`.

The camera transforms world pixels into screen pixels. WASD/arrow keys pan — no mouse
button pans, per the input model above — and wheel zooms around the cursor. `screenToTile` and zoom-at-cursor arithmetic are
pure, exported, and unit-tested. Held-key state is isolated in `cameraInput.ts` and cleared on
window blur or page concealment so a key released while unfocused cannot keep panning. The
camera starts fitted between the HUD bars and uses zoom-dependent pan margins, allowing every
tile to be panned within the visible canvas at every zoom.

Construction input is split into pure command geometry (`buildCommands.ts`) and a pure pointer
state machine (`buildInput.ts`); `PixiStage.tsx` only wires those pieces to renderer and DOM
events. Foundation, floor, wall, and demolition use drags, while doors, rooms and items are click
placements. `R` rotates item placement facing. A
left press that starts outside the plot is ignored; tile clamping applies only after a valid
on-plot drag has started. The state machine inspects the `buttons` bitmask so a right-button
chord during a left drag cancels even when it arrives as `pointermove`. Releasing the buttons
in either order cannot commit the cancelled drag. Mouse move/up input is tracked at window
level instead of relying on pointer capture, because headless and native browser drag behaviour
can otherwise drop capture mid-drag; non-mouse pointers may still use capture. `pointercancel`
and unexpected lost pointer capture also cancel. These cases are unit-tested.

Every tool has a hover preview before the mouse button is pressed. During hover or drag the
shell constructs the candidate command, asks the sim for a quote, draws a green or red ghost,
and displays formatted cost/refund, free Assign/Clear text, or the rejection reason near the
cursor. Long tooltip text wraps and its position is clamped inside the canvas. Keyboard pan or
wheel zoom recomputes the tile under a still cursor before previewing or committing. Releasing a
drag outside the canvas, including over either HUD bar, cancels rather than builds. Esc or
right click cancels without issuing the command. Hovering an assigned room shows its live
checklist even when a room tool is selected; away from assigned rooms, a selected room tool
shows that room type's static requirements. Panels are pointer-transparent and placed on a side
that remains horizontally clear of the cursor, including while a drag preview is active.

## Local art (game package only)

For personal use, `packages/game` can draw ground, floors and walls from the owner's local
Prison Architect data folder (gitignored, read-only, never committed). A dev-only vite plugin
serves an exact allow-list of files under `/local-art/`; nothing is copied into `public/` or
`dist/`. Pure parsers for `.spritebank` and materials files live in `src/artFormat.ts`;
positions are read from the list files at runtime — no coordinates are committed. The preview
page at `/?art` shows the candidates and lets the owner choose materials (localStorage inside
try/catch). Anything unavailable falls back to flat colours with one console warning. The
simulation is untouched: no `packages/sim` changes, `SAVE_VERSION` unchanged.

Door leaves come from the object sheet's RotateType 6 directional family. PA registers only the
toolbar sprite in the spritebank; the directional frames are laid out in a row ahead of it as
south, gap, north, gap, west, gap, east, with diagonal swing frames in the gaps. Doors in
horizontal wall lines use the flat horizontal leaf one frame width before the registered frame
(the east frame, whose north counterpart is a mirrored-hardware variant rather than a duplicate),
and doors in vertical wall lines use the purpose-drawn thin vertical leaf seven frame widths back
(the south frame), chosen over the west frame because the west leaf carries extra face-on lock
hardware that does not match the edge-on appearance PA shows in vertical walls. No rotation is
applied in either orientation: the front-on flat leaf carries no thickness or projection, so no
rotation of it reads correctly in a wall line. Orientation detection (wall neighbours) is
independent of which frame is drawn, and missing frames degrade to the flat-colour fallback with
the usual single warning.

The other directional families are contiguous forward layouts rather than the wooden door's
gapped backwards one. RotateType 1 (teller counter/OakDesk) lays south and north contiguously in
the row with west bottom-aligned at reversed dimensions; RotateType 3 (filing cabinet,
safe/GuardLocker) lays south, north and west contiguously at identical dimensions — the office chair and
office desk follow the same RotateType 1 extraction as the teller counter, the chair with
square same-size frames and the desk with the reversed-dimension bottom-aligned west frame;
RotateType 11 (solitary/vault door)
follows the door pattern with the flat riveted face registered and the thin vertical leaf one
frame forward. In every family east is produced by mirroring west horizontally, exactly as PA
does — no orientation is ever produced by rotating a frame. Vault doors share the wooden door's
overlay pipeline and wall-neighbour orientation detection; teller counter frames are two tiles
wide and squeeze into the 1x1 footprint, while filing cabinet and safe frames keep their 96px height
with bottom-aligned upward overflow.

When enabled and available, people use the owner-selected whole-person sheet rather than flat
circles. `people.png` is a uniform grid of four-frame people — front, back, side, then an
alternate front expression — and the side frame faces left, so west uses it unflipped and east is
the same frame mirrored horizontally. Pick positions stay in the gitignored local picks file and
are validated at runtime; malformed or out-of-bounds entries are ignored with one console
warning. Picks take two forms: a `[column, row]` cell pair in `people.png`, or a pixel object
`{"sheet": ..., "x": ..., "y": ...}` giving the top-left of the front frame in any sheet the dev
server serves — for sheets like `objects_d11_2.png` whose people rows do not sit on the cell
grid. Either way a person is four frames of `cellPx` side by side in one row; bounds are checked
against the named sheet's real pixel size, a pick naming an unserved sheet is dropped, each named
sheet is loaded once, and frame texture cache keys include the sheet and pixel position so picks
from different sheets never share a texture. The pure `peopleVisuals.ts` module owns stable visual choices and facing derivation.
Staff use their simulation-owned cosmetic `look` modulo the available role picks, so the walking sprite and
staff-menu portrait are the same person. Customers are split into two pick lists,
`customer-everyday` (tradespeople, workers and casual clothes) and `customer-smart` (suits and
office wear), because most people visit a small market-town bank in everyday clothes while loan
applicants dress up to look solvent. The choice is keyed by the resident's name, never
the per-visit customer id, so one person keeps the same everyday look on every casual visit and
the same smart look on every loan visit. About 1 in 11 people (`hash(name + "|dress") % 11 === 0`)
dress smart every day; everyone else uses the everyday list for non-loan visits. Loan applicants
who are not everyday-smart dress smart when `hash(name + "|loan") % 30 < 19`, giving exactly 2/3
of applicants smart dress overall (1/11 + 10/11 x 19/30) against roughly 1/11 of everyday
visitors — ratios of about 2:1 smart for loans and 10:1 casual otherwise. The look inside the
chosen list is `hash(name + "|look")` modulo that list's length. The legacy single `customer`
list is still parsed: when both split lists are missing or empty the renderer falls back to it
with the historic id-hash selection exactly as before the split, and when only one split list
has entries it dresses every customer. Neither path touches simulation state or randomness. Motion
updates facing, standing people retain their last facing, and idle counter/desk staff face their
workstation. The renderer reuses one sprite per present person, removes departed people's
sprites, keeps the old role/visit colour as a small foot dot, and sorts people by screen depth so
lower people overlap higher ones. Hover, click targeting, stack-count labels and door-opening
positions remain tile-based and unchanged. If the sheet or picks are unavailable the renderer
keeps the original flat-circle representation and emits one warning.

The High Street plot draws PA's standard road as decorative scenery in the eight
tile-columns immediately west of the plot boundary (negative x in world space), spanning exactly
the plot height so the strip ends flush with the plot's north and south edges. The composition
west-to-east is kerb-edged concrete pavement, asphalt with its solid white edge line west, a
lane of plain asphalt, the dashed-centreline asphalt, plain asphalt, the east-edged white line
and a two-column plain kerb-free slab pavement continuing to the
plot — everything west of the strip stays void. The east kerb piece is deliberately dropped:
no kerbed cell on the sheet shares the plain slabs' vertical shading geometry (best measured
correlation 0.69), so pairing one in read as vertically offset slabs. The pieces come from the padded tileset: kerb
pavement cell (12,7) — the sheet's only kerb orientation,
mirrored horizontally for the east pavement — plain kerb-free slab cell (10,6) for the plot-side
continuation, the solid white edge lines at (17,6) west and (18,6) east, the dashed centreline at
(19,6) and plain asphalt variants at (15,6)/(16,6)/(15,7)/(16,7). Pavement cells are uniform down
the whole length: the sheet's variants differ in vertical shading orientation and scattering them
per row read as vertically misaligned slabs, so each pavement column uses its single
matching-orientation cell (chosen by brightness-profile correlation); only the lane asphalt
scatters by row hash. Edge-of-town draws no road. The procedural fallback (flat asphalt, lighter
pavements, painted dashes) renders the same geometry when art is off.

The road is not only scenery: on High Street, people visibly walk the pavement to reach the
bank. Customers and staff spawn one tile beyond either end of the road (50/50 north or south)
at x=-2 — the walking lane inside the east pavement — walk along it to the cheapest crossing
consistent with the interior route, step onto the plot through the west boundary, and leave the
same way, departing towards the end they arrived from 90% of the time (the `arrivalEnd` /
`departureEnd` fields on customers and staff serialise this memory). Reaching the road end
counts as leaving the world; the off-world sentinel (-1,-1) remains the canonical absent
position. Movement seeds entry edges differently per plot: High Street floods from the west
boundary, Edge of Town keeps the south-edge bottom-row abstraction entirely unchanged, including
its exact PRNG sequencing (staff arrival ends roll lazily at spawn, never on Edge of Town).
Because people outside cannot see whether the way in is blocked, entry-reachability on High
Street is measured as if the west boundary were open — room validity, counter and desk usability
no longer degenerate silently when the player walls the west edge; instead customers and staff
walk the pavement, wait at the inner edge by their target row, and customers give up honestly
through the usual patience path while staff keep trying. The renderer culls people by the
sentinel rather than plot membership so the off-plot pavement walk is visible.
