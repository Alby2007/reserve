# Brief: diagnose the loan book and deposit economy

## Purpose

Measure whether lending is structurally underwater or merely difficult to operate, and measure how much of the deposit base cannot be lent. This is diagnosis only: no simulation constant, rule or behaviour changes, no retune recommendation and no catch-up design.

## Checklist

- [x] Branch from current `main` after PR #72 and reuse its economy/pace-bank harness rather than inventing a second bank layout.
- [x] Add `pnpm loanbook`, running deterministic headless cohort, fixed-style and adaptive-style measurements with commands and `step` only.
- [x] Measure the days 8–28 loan cohort across loose/normal/strict strictness, 500/600/700/800bps loan rates, both plots and at least 20 seeds per cell; run each cohort to completion.
- [x] Report loan volume as well as quality, per-seed medians and spreads, full-life interest/loss/net per £100 lent, and the officer-assessment diagnostic clearly marked as measurement-only hidden-state access.
- [x] Measure loan-to-deposit ratios, idle deposit share, vault cash, reserves, saver/current interest, reserve interest and carry cost for fixed and adaptive styles.
- [x] Add and document HUD-only adaptive strictness and deposit-aware styles; run them for 112 days with paired day-56 readouts, 30 seeds and both plots.
- [x] Add `pnpm economy --replay <file.json>` for exported game replays, including final-hash verification, rejected-command reporting, windowed daily averages, whole-run totals and a closing balance sheet.
- [x] Verify the owner's local 74-complete-day High Street replay without committing the replay file or any local path-dependent artifact.
- [x] Record methods, runtime, caveats, tables and a plain-language six-part verdict in `docs/evidence/loan-book-diagnosis.md`.
- [x] Leave existing pace, stress and economy sweep output formats unchanged and keep `pnpm check` green.

## Boundaries

- No sim package changes and no new sim exports.
- No changes to simulation constants, rules, behaviour, save format, commands, events or hash semantics.
- Play policies may use only HUD-visible state. The sole hidden-state read is the explicitly labelled cohort assessment/outcome consistency diagnostic.
- Do not commit the owner's replay file, local machine paths, local art assets or unrelated generated output.
- Do not recommend replacement constants, rubber-banding or catch-up mechanics; name structural lines and evidence only.
