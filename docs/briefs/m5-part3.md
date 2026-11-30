# M5 part 3: customers and the rival

Goal: Ashcombe has 2,000 people. Each banks with the player or with Castlegate Building Society. Each night some switch, and every switch is a person who visits the bank.

## Status

- [x] Checkpoint A: town state and nightly rules; draft PR opened.
- [ ] Checkpoint B: scheduled joiner, leaver and routine visits.
- [ ] Checkpoint C: Town screen panel and HUD copy.
- [ ] Checkpoint D: tests, pace script, stress invariants, documentation and finish.
- [ ] Final verification: `pnpm check`, `pnpm build`, default `pnpm stress`, green CI, PR ready.

## Requirements

The authoritative requirements are the user's M5 part 3 task:

- Add Ashcombe town state with population 2,000, Castlegate Building Society, fixed rival savings rate 200 bps, trust, service history, pending visits and nightly joiner/leaver figures.
- Replace `TOWN_ACCOUNT_LIMIT` and `RIVAL_SAVINGS_RATE_BPS` with town state.
- Add a `leaving` flag to savings accounts.
- Implement deterministic nightly trust, service, appeal, joiner, leaver and pending-visit rules in `packages/sim/src/town.ts`.
- Bump `SAVE_VERSION` to 12 and validate the new state.
- Remove both M5 behaviour-record tests, fixtures, helpers and generator scripts because behaviour intentionally changes.
- Replace random savings applicants with scheduled joiner visits; leaving customers close accounts; routine visits are bank-wide and branch-aware.
- Add the Town panel, visitor hover labels, updated copy and free-to-lend total-order fix.
- Add formula and behavioural tests, deterministic save/replay coverage, stress invariants and `pnpm pace`.
- Update architecture/design documentation and ignore local verification output files.

Out of scope: map screen and plots, an Open-for-business button, current accounts, money retune, opening a second branch in play, Castlegate changing its rate, and loan-rule changes.

Do not merge the PR.
