# Brief: cash collection — the inverse cash order, plus transit fees both directions

## Context

Cash orders move money one way (reserves → vault, truck arrives 8am next morning).
There is no deliberate way back: deposits pile idle cash in the vault that could be
lent from reserves, and the only return path is the passive overflow-at-capacity
sweep — which rarely fires since vault capacities are large. The owner's own session
evidenced both halves of the hole: 27 withdrawals refused with vault £0.00 while
reserves held £124k (needed ordering), and the inverse — idle vault thousands that
should be working. This milestone completes the treasury loop.

## Signed decisions (owner, verbatim or paraphrased)

1. **Credit timing**: picked up at 8am, in transit for the day, credited to reserves
   at midnight. The money is genuinely in neither place while the van drives — the
   honest physical model, and the illiquidity cost is the interesting decision.
2. **Cancellation**: mirrors orders — cancelable any time before the 8am pickup,
   money never leaves.
3. **One-shot only**: no standing/auto-sweep instructions — explicitly out of scope
   (GUI-future territory).
4. **Overflow sweep stays**: collections are proactive management below capacity;
   the sweep remains the emergency pressure valve. No interaction changes.
5. **Transit fee, both directions, signed**: flat fee per shipment, no percentage;
   charged at execution (when the order truck arrives / the collection truck
   departs), never at scheduling — cancelling costs nothing; ledger-honest expense
   account, money leaving the bank like wages; applied to existing cash orders too
   (same truck service, game in dev, no grandfathering).
6. **Signed amount: £30 per shipment** (3,000 pence). Grounding: ~1% of a £3k
   early-game order (meaningful — discourages frivolous small shuttling), noise
   against £50k late-game movements (correct amortization). Placeholder-tier economy
   value like the rest; a constant in the usual place.
7. **UI**: collection block sits ABOVE cash order in the Bank tab; cash order stays
   at the bottom.

## Required changes

### 1. `cash.collect` command — mirror of `cash.order`

- Player schedules a one-shot collection for an amount. Validation mirroring orders
  (positive amount, sensible steps — match whatever orders do).
- Scheduling today means the truck departs with the cash at the next 8am — same
  rhythm as orders, one mental model both directions.
- At pickup: the truck takes the scheduled amount from vault cash. Edge case —
  vault holds less than scheduled at pickup time (withdrawals happened overnight):
  the honest resolution is the truck takes what exists, up to the scheduled amount.
  Pin this in a test. If the vault is entirely empty at pickup, nothing moves;
  disclose in the PR whether the fee still applies in that case and why (the truck
  did drive out — but a no-op pickup charging £30 may read as a gotcha; implementer
  makes the call consistent with the "service rendered" principle and documents it).
- Transit state: the money is in a proper ledger transit account from 8am pickup
  until midnight credit — vault → collection-in-transit → central-bank reserves.
  Double-entry throughout; money is in exactly one place at every tick.
- Cancellation before pickup: full stop, nothing leaves, no fee.
- Serialization: new pending-collection state must follow the established
  absent-means-default optional pattern. Assess SAVE_VERSION explicitly in the PR
  (the expectation is it stays 20 — justify whichever way).
- The HUD vault-cash display and any branch-cash totals must account for
  in-transit-collection cash correctly per what they claim to measure (branch cash
  physically present vs owned). Investigate what `pendingCashOrderPence` does today
  and mirror the semantics; disclose choices.

### 2. Transit fee — both directions

- `TRANSIT_FEE_PENCE = 3000` alongside the other economy constants.
- Charged at execution: when an order truck arrives, when a collection truck
  departs. Never at scheduling. Cancellation never pays.
- Ledger: a transit-fee expense account; money leaves the bank entirely (same
  pattern as wages). State the exact accounts in the PR.
- Earmarking: the fee must ride the same rail as the principal — investigate how
  order principal is earmarked against reserves at scheduling (`pendingCashOrderPence`
  already interacts with loan minimum-reserve checks) and extend the same treatment
  so a player cannot schedule shipments they cannot afford to execute. Report what
  the existing principal mechanics are and mirror them exactly.
- Insufficiency at execution: follow whatever wages/order principal already do when
  money is short — do not invent bankruptcy mechanics; report the behavior chosen.
- **The fee must be visible in the UI before committing** — players must not be
  surprised. Both the order and collection blocks state the fee plainly (e.g. "a
  £30 transit fee applies per shipment").

### 3. Bank tab UI

- Collection block above the cash-order block; cash order stays at the bottom of
  the Bank tab, per the owner's explicit layout instruction.
- Collection block mirrors the order block's shape: amount entry, schedule button,
  pending state with cancel, fee disclosure.
- Pending collections visible wherever pending orders surface (HUD/bank panel)
  if orders surface there — mirror, don't invent new chrome.

## Tests required

- Ledger invariant: at every tick of a collection lifecycle the money is in exactly
  one account; double-entry holds through pickup, transit, midnight credit.
- Pickup timing: scheduled today → 8am departure next morning, not before.
- Transit illiquidity: cash in transit is neither vault cash nor reserves for any
  consumer of those numbers (withdrawals, loans, HUD).
- Midnight credit: reserves increase exactly at midnight, not at pickup.
- Partial pickup: vault short at pickup → takes what exists.
- Cancellation: before pickup → nothing moves, no fee; after pickup → impossible.
- Fee both directions: order arrival posts the fee; collection departure posts the
  fee; cancellation posts nothing; correct expense account; ledger balances.
- Regression-first for anything found broken in existing order mechanics while
  mirroring (disclose if found).
- Full `pnpm check` green; determinism hashes will legitimately change for worlds
  exercising these commands — stress/pace comparisons should use layouts that did
  not order cash, or differences must be explained one by one.

## Explicitly out of scope

- No standing/scheduled-recurring instructions.
- No changes to the overflow-to-reserves sweep.
- No distance/plot-dependent pricing (interesting, registered as a future idea).
- No truck visuals or entities — this is ledger-level (note: if a future milestone
  wants the van visible, that's art/UI; nothing here should preclude it).
- No robbery/security mechanics — but nothing here should preclude them either;
  transit state existing in the ledger is the future hook.

## Verification expectations (for the PR)

- Browser evidence: schedule a collection, show the pending state and fee disclosure
  in the Bank tab layout (collection above, order at bottom), pickup at 8am,
  midnight credit — with ledger balances visible at each stage.
- Quote the exact ledger postings for one full collection and one order-with-fee.
- Honest disclosure of every edge-case call made (empty pickup, insufficiency,
  earmarking semantics).
