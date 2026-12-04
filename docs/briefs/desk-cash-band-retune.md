# Brief: retune the desk-cash band — service collapse fix

## Evidence

Autopsy of a real playthrough (`C:\Users\alber\Downloads\reserve-replay-tick-154355.json`,
copies in `.artifacts` if needed): tellers spend ~71% of shift time on cash trips,
6.2% at counters. Daily: 44–46 arrivals, 1–2 served, 33–37 gave up. Withdrawal volume
~£17k/day. The core defect is geometric, not frictional: **the band width (£500
float → £2,000 cap = £1,500) is smaller than one maximum transaction (£2,000)**. A
single transaction can span the entire band, so even at zero net cash flow, volatility
alone ping-pongs the desk between its bounds — every deposit risks an overflow trip,
every withdrawal a fetch, each costing a 15–25 minute round trip dominated by fixed
door/safe opening times. It scales with success: more accounts → more volume → more
trips → worse service. Every successful bank walks into this spiral.

## Signed direction (owner)

1. **Widen the band — the actual fix.** Capacity must be several times the maximum
   single transaction so trips become driven by net drift, not single-transaction
   volatility. Starting anchors for measurement: **£10,000 capacity / £1,000 float**
   (band £9,000).
2. **Mid-band restoration semantics, both directions.** Trips restore the desk
   toward the middle of the band, never to a bound: fetch trips target mid-band
   (not float); overflow trips reduce TO mid-band (not to float — the current
   behaviour leaves the desk at float after overflow, priming the very next fetch;
   this is a defect, fix it). Morning refill also targets mid-band. With the
   widened anchors mid-band is ~£5,000–5,500.
3. **Door and safe opening times: explicitly unchanged.** Fixed trip costs are only
   punishing because frequency is broken. Re-measure after; any re-tune is a
   separate future decision.
4. **Constants derived from measured reality.** The implementer must extract the
   actual deposit/withdrawal size distributions from the autopsy replay (and the
   pace harness), then confirm or adjust the anchors so band width is several times
   the maximum realistic transaction, presenting the arithmetic in the PR. If the
   measurement says different numbers, the PR presents evidence — the owner signs
   the final values at review.

## Required changes

- `DESK_CASH_CAPACITY_PENCE`, `DESK_CASH_FLOAT_PENCE` retuned per the measurement.
- Trip amount logic: fetch and overflow both restore toward mid-band. Carefully
  audit every place float/capacity participate in trip decisions — morning refill
  dispatch conditions, fetch amount computation (difference + refill), overflow
  amount computation — and state each one's before/after in the PR.
- Per-counter settings already exist as data — the constants become the defaults;
  no per-counter UI in this milestone (that is the follow-up controls brief).
- Update any docs claiming the old values (docs-regression rule).

## The harness failure must be fixed in this milestone

The pace/stress harness passed while service collapsed — it did not stress the band
the way real play does. This milestone must close that hole or say precisely why not:

- Add service-quality measurement to the harness outputs (served/arrivals ratio,
  give-up ratio, teller time-in-trip share if measurable).
- Before/after evidence: reproduce the autopsy shape (a realistic bank layout with
  real transaction volumes) and show the service ratio before the fix (collapsed)
  and after (healthy). This is the milestone's core evidence — not just unit tests.
- If harness layouts need higher transaction volumes to reproduce realistically,
  adjust them and disclose.

## Tests required

- Regression pins for mid-band restoration: fetch amount, overflow amount, morning
  refill target — each computed correctly at various desk levels.
- Ping-pong elimination: a scenario that previously alternated overflow/fetch on
  consecutive transactions must now settle with zero trips when net flow is zero.
- Ledger invariants unchanged; zero-sum holds at every tick.
- Full `pnpm check` green. Constants-only change — hashes for worlds mid-trip may
  legitimately shift; explain precisely which pins move and why.

## Explicitly out of scope

- No door/safe time changes.
- No per-counter UI / sliders — the next milestone.
- No changes to transaction size distributions, customer behavior, or patience.
- No capacity scaling mechanics (accounts/volume-driven) — constant defaults only.

## Verification expectations

- The harness before/after service-ratio evidence is mandatory.
- Browser evidence optional but welcome; the numbers are the evidence here.
- PR presents the measured transaction-size distributions and the derivation of
  final constants.
