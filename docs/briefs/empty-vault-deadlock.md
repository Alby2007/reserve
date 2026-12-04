# Brief: empty-vault cash-trip deadlock

## Evidence

Real player replay (`reserve-replay-tick-3377.json`, verified genuine — hash matches):
both tellers stuck in `morning-refill` cash trips for an entire working day because
the vault held £0.00 and could not supply the £500 float. Consequences observed in
the replay: zero customers served, 10/10 arrivals gave up, all 10 accounts lost,
zero deposits ever posted — total bank paralysis on a structurally sound bank.
A second replay (`reserve-replay-tick-16077.json`) confirmed the paralysis lifts
once the player manually orders cash — but nothing in the game ever tells the
player that ordering cash is necessary, and the player only escaped by debugging
exported replays of their own game.

## Root-cause chain

1. Morning-refill trips dispatch unconditionally at shift start, regardless of
   whether the vault holds any cash.
2. The withdrawal step cannot complete when the vault cannot supply the target
   amount, and there is no path for the trip to finish short of full success —
   the teller waits forever (phases observed stuck: `to-safe`, `awaiting-safe`).
3. With both tellers absent all day, NO service happens — including pure-deposit
   account openings, which need no cash at all.

## The crucial context: early game is deposit-only

At game start the bank has zero accounts, so withdrawals are impossible — the
only customer traffic is account openings, which are pure deposits. The bank is
naturally self-bootstrapping: deposits fill desk cash, overflow trips carry the
excess to the vault, and the vault accumulates organic money within days. The
deadlock is catastrophic precisely because it blocks even this deposit-only
traffic. Verify this reasoning against the actual customer/arrival model before
relying on it; if any withdrawal pressure exists at game start (there should be
none), report it.

## Signed rulings

- **No watchdog / timeout fallback.** The owner explicitly rejected a general
  trip-abort timer: "we don't want to paper over cracks." Physical-structure
  deadlocks (missing vault, missing safe, no route) must remain loud and stuck —
  they are the player's problem to fix. Do not add any time-based escape.
- The fix is behavioural correctness in the withdrawal step and dispatch logic,
  plus player-facing information (the checklist item below). Nothing else.

## Required changes

### 1. Vault-aware withdrawal resolution (the core fix)

When a cash trip reaches the point of taking money from the vault/safe, the
amount taken must resolve atomically against what the vault actually holds:
take `min(target, available)` — including zero — and the trip completes home
normally. The teller returns to the counter and resumes service with whatever
float resulted. A teller with a £0 float is fully functional for depositors.

Ledger honesty: only money that actually moves may post. A zero-take trip posts
nothing; a partial take posts the partial amount. State the accounts affected in
the PR.

### 2. Dispatch skip for pointless refills

At morning-refill dispatch time, if the vault holds no cash, do not dispatch the
trip at all — the teller simply starts the day at the counter. If partial cash
exists, the trip may still dispatch and take what exists (behaviour consistent
with rule 1). Edge case to consider and disclose: vault empty but desk float
already at target — presumably no trip is needed anyway under existing logic;
confirm and do not regress it.

Do not over-engineer this into demand prediction. The condition is vault cash
only, not customer forecasting.

### 3. Withdrawal-driven fetch trips: same atomic resolution

Mid-day fetch trips (teller fetches difference + refill when a withdrawal
exceeds desk cash) must use the same atomic take-what-exists logic. If the cash
still cannot cover the withdrawal after the fetch, the honest existing
machinery applies — the withdrawal is refused (`withdrawalsRefused` already
exists in customer figures). Do not invent new refusal behaviour; confirm the
existing path handles it and pin it with a test.

### 4. Opening checklist: a suggested, non-required cash item

Add a new checklist row suggesting the player order cash for the vault. Exact
requirements:

- It is **not a requirement**: it must not appear in `missing`, must not affect
  `complete`, and must not gate the "Open for business" button in any way.
- It must be **visually distinct** from the requirement rows — the owner asked
  for this explicitly so players can tell it is advisory. Implementer chooses
  the mechanism (dimmed/italic text, a different marker than the ×/✓ treatment,
  or a separate "suggested" subheading) but it must be unambiguous in a
  screenshot review.
- Suggested text along the lines of: "order cash for the vault — tellers need
  float for withdrawals (optional)". Implementer may tune wording but it must
  convey: cash is needed for withdrawals eventually, ordering takes time, and
  it is not required to open.
- Its met/unmet state should reflect reality: met when the branch holds cash
  (vault + desks + in-transit) or a cash order is pending. Investigate what the
  world exposes for pending orders before deciding; disclose the choice.
- The type union `BranchOpeningChecklistItemId` and the item shape may need a
  `required`/`suggested` discriminator — this is a public-interface-adjacent
  change (the type is exported from sim). Declare it in the PR.

## Tests required

Regression-first: write failing tests before fixing.

1. **The replay scenario**: empty-vault bank at morning shift start — both
   tellers must end up serving customers, not stuck. Pin: no staff member
   remains in a cash-trip phase for the entire morning; deposit customers are
   served; accounts open.
2. **Zero-take completion**: a refill trip against an empty vault (if one is
   ever dispatched — e.g. vault empties after dispatch) completes and posts
   nothing to the ledger.
3. **Partial take**: vault holds less than the float target — the teller takes
   exactly what exists, ledger reflects the partial amount.
4. **Dispatch skip**: vault empty at dispatch → no trip; teller at counter.
5. **Bootstrap end-to-end**: a fresh bank with no cash order opens accounts on
   day 1, accumulates desk cash, and overflow trips stock the vault organically
   within the first days. This is the self-bootstrapping property — pin it.
6. **Checklist**: suggested item present, does not affect `complete`/`missing`,
   met/unmet state tracks cash held/ordered.
7. Full `pnpm check` green plus the stress harness, with before/after pace
   numbers if the fix measurably changes the early game (it should — the
   harness orders cash, so assess honestly whether harness layouts exercise the
   empty-vault path at all; if not, say so rather than fabricating numbers).

## Explicitly out of scope

- No watchdog, timeout, or trip-abort mechanism of any kind.
- No changes to physical-structure deadlock behaviour (missing vault/safe/route
  stays stuck, loudly).
- No HUD warnings or other onboarding surfaces beyond the checklist row.
- No changes to cash-ordering mechanics, delivery timing, or pricing.

## Verification expectations (for the PR)

- Fails-before evidence on the replay-scenario test.
- Browser evidence: a fresh bank opened with no cash order — day-1 customers
  served, accounts opening, plus a screenshot of the opening checklist showing
  the visually-distinct suggested row alongside the hard requirements.
