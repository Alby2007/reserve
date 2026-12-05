# Brief: credit memory — persistent creditworthiness, noisy assessment, defaulter return

## Context

The borrower-population milestone made persons persistent, which makes the current
risk model structurally incoherent: risk is drawn fresh from the PRNG at every
interview (weighted low/med/high), perfectly revealed, and printed verbatim in the
Lending panel — the same person re-rolls their character at the door. The owner has
ruled the replacement design; this brief is those rulings made executable.

## Owner rulings (signed)

1. **Creditworthiness is a hidden persistent truth**, drawn once per borrower at
   population creation, fixed for life. It alone drives default probability. Never
   displayed in any form.
2. **The interview produces a noisy assessment, wrong in both directions, every
   time.** Assessment noise does not shrink with repetition — the interview is
   fundamentally limited evidence. What is displayed everywhere (Lending panel,
   application log) is the assessment, never the truth. The per-application risk
   weights/draw machinery is replaced, not augmented.
3. **Credit memory is permanent, complete, and informational.** The bank remembers
   per borrower: all past assessments (dated), all loans, all outcomes. Shown inline
   in the application log (e.g. "2 repaid", "assessed high risk Day 41"). No decay
   mechanics — banks don't forget. Strictness still decides on the current interview
   assessment alone, with exactly one exception (ruling 4).
4. **Defaulters return.** Amends the population milestone: instead of permanent exit
   at write-off, defaulters re-enter the market after a long cooling-off — propose
   **730 days** (vs 90 for repayers), presented for owner sign-off at review. When a
   prior defaulter applies, the strictness decision **treats them as high risk
   regardless of the drawn assessment** — fixed rule, not a player knob (knob is a
   trivial future addition if wanted). Consequence: returning defaulters are only
   lendable at loose strictness — loose lenders get burned twice, which is correct
   emergence. The assessment is still drawn and displayed honestly alongside the
   memory ("assessed low risk — defaulted Day 12"): the contradiction is information.

## Required changes

- Borrower entities gain hidden creditworthiness at creation, drawn with the same
  distribution shape as the current per-application weights (pacing parity —
  implementer verifies and reports).
- Interview: risk draw replaced by assessment draw — noisy around truth in both
  directions. Noise magnitudes are derived and presented with evidence for sign-off;
  calibration target: wrong often enough to matter, right often enough to be useful.
  State the exact noise model in the PR.
- Default probability reads true creditworthiness, never the assessment.
- Credit memory data model: per-borrower dated assessment history and loan outcomes.
  Serialized, deterministic, absent-means-default migration: pre-change saves draw
  creditworthiness for existing pool members at load; investigate whether memory can
  be honestly reconstructed from existing loan records in the save — preferred if
  cheap, empty memory acceptable with disclosure.
- Defaulter return: replace permanent exit with the long cooling-off; `noteLoanDefaulted`
  semantics change accordingly. Pool composition dynamics shift — assess refresh-rate
  interaction and disclose.
- Strictness decision path: prior-defaulter override to high. The display of assessment
  vs decision must never conflate the two.
- Lending panel: risk column becomes assessment language; history inline in the log.
- Docs updates per standing rule.

## Tests required

- Truth hidden / assessment displayed — no code path leaks truth to UI (audit).
- Noise both directions: pins showing assessments can diverge from truth both ways.
- Memory accumulation and display across multiple loans per borrower.
- Defaulter return: write-off → cooling → back in market; strictness override pins
  (declined at strict/normal, lendable at loose).
- Migration: pre-population-credit saves load with drawn creditworthiness, deterministically.
- Harness: pacing parity evidence before/after; report default-rate realism at each
  strictness — noise means some genuinely-low borrowers now get declined and some
  genuinely-high approved at loose, which should be visible in the numbers.
- Determinism round-trips; replay divergence disclosed as semantic change.

## Explicitly out of scope

- No player policy knob for defaulter treatment (fixed treat-as-high rule).
- No decay of memory.
- No positive-history effects on decisions (weak evidence — asymmetry is deliberate).
- No officer skill affecting noise (future, if ever).
- No credit bureau / rival information sharing.
