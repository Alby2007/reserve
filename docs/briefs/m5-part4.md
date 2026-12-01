# M5 part 4: region map and plots

Goal: a new game starts on a county map. The player picks Ashcombe, chooses one of two plots, buys it and starts building.

Branch: `m5-part4` from latest `main`. Read `AGENTS.md` first. Commit and push after each checkpoint, and open a draft PR after Checkpoint A. If context runs low, stop at a pushed checkpoint and say which.

## Status

- [x] Brief recorded on `m5-part4`.
- [x] Checkpoint A: pacing fix and plots in the sim; draft PR opened.
- [x] Checkpoint B: map screen and new-game plot purchase flow.
- [x] Checkpoint C: tests, stress, pace results and documentation finished.
- [x] Final verification: `pnpm check`, `pnpm build`, default `pnpm stress`, green CI, PR ready.

## Checkpoint A: pacing fix and plots in the sim

### Pacing fix

`scripts/pace.ts` treats a day as 960 ticks, so its last results were really from days 19 and 38. A day is `MINUTES_PER_DAY` (1440). Tick 0 is Day 1 08:00, so the end of day N is the midnight at tick `960 + (N - 1) x 1440`. Check vault cash once a day at 08:00. Also rename `ASHCOME_POPULATION` to `ASHCOMBE_POPULATION`.

### Plots, defined as constants

- `high-street`: "High Street", 24 x 18, price £30,000, joiners 130%
- `edge-of-town`: "Edge of town", 40 x 30, price £5,000, joiners 100%

Rules:

- `WorldConfig` gets an optional `plotId`. When given, the plot sets width and height (passing either as well is an error). The price is paid out of starting cash in its own ledger transaction "Plot purchase", from reserves into a new land asset account. Unknown plot ids and starting cash below the price are errors.
- When `plotId` is omitted, behave as today: given or default size, nothing charged, branch plot is edge-of-town. This keeps tests and tools working.
- Each branch stores its `plotId`. `addTestBranch` uses edge-of-town.
- Joiners expected at midnight = Castlegate customers x 0.004 x appeal x plot joiner factor. Use the highest factor among branches that are open (usable vault, usable counter and hired teller in that branch). The factor does not change appeal or leavers. `expectedJoiners` must include it, and the midnight rules must use that same function so the formula lives in one place.
- The plot cannot be changed after the start.
- Bump `SAVE_VERSION` to 13 and validate branch `plotId`. Replay files and `pnpm sim --replay` must accept `plotId` and reproduce the same hash.

## Checkpoint B: map screen and new game

- The game opens on a county map drawn with plain shapes. No world exists and nothing ticks until a plot is bought. Game keyboard shortcuts do nothing on the map.
- Five towns, each with name, rough population, one line and the licence it needs:
  - Ashcombe, 2,000, market town with a bit of everything, open now
  - Saltby-on-Sea, 5,000, retired town with many savers and little borrowing, Town licence
  - Stourton Mills, 6,000, working town that wants loans, riskier, Town licence
  - Hartwell Park, 3,000, wealthy and fussy, mortgages, Town licence
  - Kingsford, 40,000, city with big money and big rivals, Regional licence
- Locked towns can be selected to read about them but cannot be started.
- Ashcombe shows its population, that Castlegate Building Society has all 2,000 as customers at 2.00%, starting cash £150,000, and both plots: name, size, price, effect on joiners ("30% more people join you" / "Normal"), and money left after buying. A clear button buys the plot and starts the game.
- The game starts with that plot (same seed as now). Camera fit, pan limits, drawing and building work correctly on both sizes.
- Town panel adds the plot name and its joiner effect.
- The map screen and all panels fit at 1280x720 without clipping.

## Checkpoint C: tests and finish

- Tests: each plot gives the right size, reserves (£120,000 and £145,000) and ledger balances; omitted `plotId` charges nothing; the errors above; a new open bank at appeal 1.00 expects 10.4 joiners on the High Street and 8 at the edge; leavers are the same on both; save/reload and replay keep the plot and match hashes; the map only starts Ashcombe and creates the chosen plot.
- Stress test: alternate seeds between the two plots.
- `pnpm pace`: run seeds 1 to 5 on each plot using `plotId`, with the same bank layout. Print accounts, trust and service at the end of day 28 and day 56. Expected:
  - edge of town: day 28 180 to 240, day 56 360 to 450
  - High Street: day 28 250 to 320, day 56 430 to 530
  - If a seed falls outside, do not change any rule numbers. Report the figures and why.
- Update `docs/ARCHITECTURE.md` and `docs/DESIGN.md` with the rules as built.

## Done when

`pnpm check` and `pnpm build` pass, CI is green, default `pnpm stress` passes, the PR lists pace results and interface changes, and the PR is marked ready.

## Out of scope

Starting in other towns, licences, a second branch, buying more land, "Open for business" button, current accounts, money retune, saving and loading in the game, a map button during play, artwork. Do not merge.

## Report back

PR link, head commit, pace figures per seed and plot, and anything that differs from this brief.
