# Brief: a real borrower population — finite demand, heterogeneous rate sensitivity

## Evidence and diagnosis

Owner observation from a day-373 endgame save (747 accounts, £137k lent out): loan
demand feels deterministic — set rate X, get X active loans, forever. Confirmed in
code: volume is `LOAN_APPLICANT_BASE_DAILY_VISITS × loanRateMultiplier` where the
multiplier is a noiseless clamped-linear function of your rate vs the rival's fixed
rate. Per-tick spawn randomness is timing jitter that averages away within hours.
Three structural absences: no demand uncertainty, no market size (the 500th applicant
arrives at the same probability as the 1st — demand is infinite and memoryless), no
population heterogeneity (every borrower in Castlegate is exactly as rate-sensitive
as every other). Managing a lookup table is not banking.

## Signed direction (owner)

Implement options 2+3 from the design discussion as ONE milestone — they are the same
underlying work: giving the town a real borrower population with individual
properties. Option 1 (demand weather) is rejected as cosmetic; option 4 (rival
response) is explicitly a future investigation, not this milestone.

## The model

Replace the aggregate demand function with a persistent borrower population:

1. **The town has N latent potential borrowers** — entities in world state, seeded
   at world creation, each with individual properties. They are not customers until
   activated.
2. **Heterogeneous rate sensitivity**: each borrower carries a hidden rate threshold
   drawn from a distribution. When your loan rate is attractive to them (at or below
   their personal threshold — exact semantics implementer proposes), they become
   *in the market* and may visit; otherwise they never consider you. The rate slider
   thus activates population segments rather than scaling a volume knob: deep cuts
   reach the insensitive majority, but the pool is finite and diminishing returns
   are physical.
3. **The pool depletes**: a borrower with an active loan is out of the market.
   Repaid loans return the borrower after a cooling-off period (repeat borrowing is
   real). Defaulters exit for much longer or permanently — implementer proposes,
   owner signs at review. Slow population refresh (new entrants) keeps the very long
   game alive — rate to be derived, not invented.
4. **Activation-to-visit**: in-market borrowers visit at some per-day probability —
   timing randomness stays, but now the *rate itself* is uncertain because the pool
   composition is hidden and depleting.

## Hard requirements

- **Determinism is sacred**: all population properties and activation draws from the
  seeded PRNG; full serialization of the population. New world fields follow the
  absent-means-default pattern where possible; the SAVE_VERSION question must be
  assessed explicitly — existing saves have no pool, so a load-time seeding migration
  is presumably required; design it so old saves load with a freshly generated pool
  and SAY SO in the PR.
- **Risk stays per-application** — persistent per-person creditworthiness is a
  separate design conversation; explicitly out of scope here. Note in the code that
  the population is the natural future home for it.
- **Depositor demand out of scope**: savings/current joiner flows keep the existing
  deterministic appeal model this milestone. The population architecture must not
  preclude depositors joining the same population later — say how in the PR.
- **Numbers derived, not invented**: pool size N, threshold distribution shape/spread,
  cooling-off durations, refresh rate, activation probability — all derived from
  preserving rough early-game pacing parity with the current 4/day base, then
  presented with harness evidence for owner sign-off at review. The brief signs the
  MODEL, not the constants.
- The old multiplier constants: remove or repurpose honestly — no dead constants
  left in the inventory.

## Verification demands

- **Harness evidence is the core deliverable**: before/after showing (a) comparable
  early-game pacing, (b) demand now varies meaningfully at fixed rate, (c) pool
  depletion visible under sustained aggressive lending — saturation is measurable,
  (d) rate changes activate segments with diminishing returns rather than linear
  response.
- Regression pins: determinism round-trips of the population mid-flight; migration
  of pre-population saves; threshold semantics; depletion/cooling/refresh lifecycle.
- Replay divergence disclosure: pre-change command logs inherently diverge — semantic
  change, not regression, stated plainly.
- Full `pnpm check` green; export inventory changes justified one by one.

## Explicitly out of scope

- No rival response/reaction of any kind (future investigation).
- No persistent creditworthiness, no credit memory.
- No depositor population.
- No UI for the population — the whole point is that it's hidden. (A debug/inspect
  surface is acceptable if cheap; disclose.)
