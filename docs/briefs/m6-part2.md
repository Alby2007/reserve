# M6 part 2 brief: Current accounts and services

## Status checklist

- [ ] Checkpoint A: bank-wide services, `service.set`, current-account product state, fee command/state, and ledger integration.
- [ ] Draft PR opened after Checkpoint A.
- [ ] Checkpoint B: per-product pricing, appeal, joining, leaving, visit payloads, save version 15, and replay coverage.
- [ ] Checkpoint C: Services panel, moved savings-rate controls, product-aware panels/hover text, new-game random seed, and 1280x720 layout.
- [ ] Checkpoint D: regression coverage, helper/stress/sim-runner updates, pace runs, docs, verification, and ready PR.

## Checkpoint A: services and current accounts

- Bank-wide services: savings, current accounts and personal loans.
- New `service.set {service, enabled}` command.
- New games: savings on, current off, loans off.
- Switching a service off only stops new customers. Existing accounts and loans continue, and joiners already scheduled today still arrive.
- While loans are off, no new loan applicants appear.
- Keep one account list with a `savings` or `current` product field. Account capacity, player limit and town population count both together.
- Current deposits use their own ledger liability account; total deposits and “your money” include both.
- Current accounts have no interest.
- `current.set-fee`: 0–300 pence in 25-pence steps, default 100. Castlegate charges 100.
- Weekly fee at each 7th midnight after opening day, then every 7th midnight: charge min(fee, balance), current deposits to fee income, no cash movement or overdraft.
- First deposit £50–£800.
- Routine visit chance 0.4/day, deposit chance 0.55, deposits £10–£200, withdrawals capped by balance.
- Joining, leaving, refusals, closing and counter service match savings.

## Checkpoint B: town rules per product

- Savings price part unchanged.
- Current price part: `1 + 0.4 × (Castlegate fee - player fee in pounds)`, clamped 0.2–2.5.
- Product appeal is price × shared service × shared trust.
- Enabled product joiners only while trading: Castlegate customers × 0.004 × product appeal × plot factor. Count products separately.
- Leavers per product even while disabled: staying product accounts × 0.004 / appeal² plus low-trust panic, capped at 15% and sampled by product.
- `expectedJoiners` and `expectedLeavers` take a product; midnight rules use them.
- Save version 15 validates new state and replay matches.

## Checkpoint C: screen and new game seed

- Services button/panel: service toggles, savings rate and Castlegate rate, current fee and Castlegate fee, and a loans-rate note.
- Town panel: product customers, appeal and price, shared service/trust, and nightly joiners/leavers per product.
- Bank panel: separate savings/current deposits and fee income. Today panel: fees collected.
- Customer hover names product for joiners, leavers and routine visits.
- Post-open message: `Open. Customers can join from tomorrow.`
- Browser picks a random new-game seed outside the sim; replay export includes it.
- Fits at 1280x720.

## Checkpoint D: tests and finish

- Add all required service, account, fee, town-rule, visit-frequency, save/replay and seed tests.
- Update helpers, stress and sim-runner without weakening assertions.
- Stress randomly changes services and fee and checks per-product ledgers, fee range and loan-off suppression.
- Run savings-only pace ranges and the extra both-services run; report figures.
- Update architecture/design docs.
- Finish only when check, build, CI and default stress pass and the PR is ready.
