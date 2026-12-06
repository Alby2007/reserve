# Brief: measure the economy spread

## Purpose

Measure how money already behaves across seeds, plots and deterministic play styles before any retune. This is calibration evidence only: no scripted income, no floors, no catch-up mechanics and no simulation constant, rule or behaviour changes.

## Checklist

- [x] Add a headless `pnpm economy` harness using commands and `step` only.
- [x] Reuse the pace-harness bank layout rather than inventing a new one.
- [x] Run at least 30 seeds on Edge of town and High Street for cautious, balanced, aggressive and sloppy deterministic play.
- [x] Sample HUD-defined “your money” at days 7, 14, 28, 42 and 56.
- [x] Record insolvency/wage-payment indicators, daily income versus wages, growth-step affordability, one-at-a-time setting sensitivity and service side effects.
- [x] Document the exact play-style rules and a plain-language verdict in `docs/evidence/economy-spread.md`.
- [x] Leave pace/stress output formats unchanged and keep `pnpm check` green.

## Boundaries

- No sim package changes.
- No retune recommendations or new constants.
- No hidden-state policies: reactive rules may use only player-visible state.
- Measurement definitions that are forced to choose an interpretation (especially “afford”) must be stated plainly in the evidence file.
