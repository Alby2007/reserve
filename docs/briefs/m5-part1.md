# M5 part 1: separate the bank from the branch

## Status

- [x] Brief recorded on `m5-part1`.
- [x] Section 1: planned design recorded in `docs/DESIGN.md`.
- [x] Section 2: fixed behaviour-record scenarios added; expected record generated from unchanged code; draft PR opened.
- [x] Section 3: branches introduced without visible behaviour changes.
- [x] Verification complete: behaviour record unchanged, `pnpm check`, `pnpm build`, CI, and default stress run.
- [x] PR marked ready.

## Brief

Goal: the game must support several branches inside one bank. Today the code assumes one plot. This is a restructure: the game must behave exactly as it does now, and nothing changes on screen.
Branch: `m5-part1` from latest `main`.

### Working constraints

- Save this brief with a status list, and commit it.
- Commit and push after each section, updating Status.
- Do not open replay or evidence files. Run single test files while working.
- Prefer a script or careful search and replace for repetitive test edits.
- No screenshots. Browser testing is done in review.
- If running short, stop at a pushed commit and say what is left.
- Do not merge.

### Section 1: record the design

Add a "Planned design (not built yet)" section to `docs/DESIGN.md` with these points. Do not build any of them now.

Agreed:

- The player starts on a region map. The starter town is open; bigger areas are visible but out of reach. Each area has residents (the most customers it can give), wealth, rival share and plot prices. The starter town has about 2,000 residents, most with the rival. Customers are a limited pool, won and lost on rates, service and trust.
- A branch cannot open until it has a banking hall (front door, counter, chair, queuing space), a vault (vault door, safe), a records office (desk, chair, filing cabinet) and a teller. The player then presses Open for business.
- Services are switched on individually, each with a rate or fee. Local level: current accounts, savings accounts, personal loans. Town level: fixed-term savings, business accounts, safe deposit boxes. Regional level: mortgages.
- Growth: fill the first branch, then open more once the town is saturated or the next licence is earned.
- Shared by the bank: money, rates, products, trust, licence. Per branch: building, staff, vault cash, queues, customers. Cash moves by van. Trouble in one town can spread.
- The player designs branches, can reuse a saved layout, and can hire a branch manager for daily running. All branches keep running while the player views one.
- No final win screen. Licence levels (local, town, regional) are the goals.

Proposed, may change:

- Playing well means balancing cash, cushion (own money compared with money lent) and trust.
- Losing: a bank run (fast) or the regulator (slow), each with a warning, time to act and a way out. Luck can start trouble; the player's earlier choices decide whether it ends the bank.
- Money will be retuned so sensible play earns steadily and a first expansion comes within the first hour.

### Section 2: record current behaviour before changing anything

- Add a test that runs at least three fixed scenarios with command logs over many game days:
  - savings only;
  - lending with defaults and repayments;
  - building, removal, hiring and firing during opening hours.
- At regular intervals record behaviour that must not change: all ledger balances, savings accounts, loans, daily figures, and every staff member's and customer's position and status. Do not depend on the world's object layout.
- Generate the expected record from the unchanged code, commit it, and open a draft PR.
- Never regenerate the expected record after this section.

### Section 3: introduce branches

- `world.branches` holds a list. A branch has an id (`"branch-1"`) and owns: grid, items, staff, customers and layout revision.
- Bank-wide for now: tick, random generator, ledger (including the single vault cash account), cash orders, rates and settings, savings accounts, loans, daily figures, and id counters (ids stay unique across branches).
- Movement, rooms, staff and customer logic work on one branch at a time; `step()` processes branches in list order.
- Every cache keyed by the world must be keyed so one branch can never read another's results.
- Bank-wide totals such as vault capacity and account capacity are the sum over branches.
- Building, item, room and hiring commands take an optional `branchId`. Omitted means the only branch. With more than one branch, omitting it is rejected. An unknown id is rejected.
- The game screen shows branch-1. No new buttons or text.
- Increase `SAVE_VERSION` and validate every branch, including ids unique across branches.
- Update tests, sim runner and stress test.
- Add a test-only way to create a second branch (no player command), and test that building, staff and customers in one branch never affect the other's, and that saves and replay work.
- Update `docs/ARCHITECTURE.md`.

### Out of scope

A map, population, opening a second branch in play, per-branch vault cash or cash orders, new products, any screen or balance change.

### Done when

The behaviour record from section 2 still matches exactly, `pnpm check` and `pnpm build` pass, CI is green, a default `pnpm stress` run passes, and the PR is marked ready.

### Report back

- PR link.
- Latest commit.
- Whether the behaviour record was regenerated (it must not be).
- Stress summary.
- Interface changes.
- Decisions made.
- Anything fragile.

## Section 3 implementation checkpoint

Core branch state and simulation refactoring are in progress. Strict branch-scoped routing helpers are in place, second-branch routing regression tests pass, and staff.fire now follows the same optional branchId rule as staff.hire. The fixed behaviour record still matches in its single test file. Repository-wide typechecking now passes; migrated single-branch test files pass individually; sim-runner and a one-seed stress run pass. Second-branch command, isolation, save-validation, save/reload determinism, and multi-day simulation coverage now passes. Architecture documentation is updated. `pnpm check` and `pnpm build` pass; default stress and CI confirmation are in progress. Do not treat this checkpoint as complete.
