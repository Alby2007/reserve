# Brief: warn before a build stops a counter or loan desk working

Start from `main` (at least `579250b`, after PR #114). Read `AGENTS.md`, `packages/sim/src/workstations.ts`, `blockingItems` in `packages/sim/src/movement.ts`, and `showCommandPreview` and `personPreviewText` in `packages/game/src/PixiStage.tsx` first.

## Why

A placement can stop a working counter from working, and the game says nothing.

In a playtest on 12 December, a third counter and chair were placed just west of counter 1. The chair landed on counter 1's customer side, so counter 1 stopped working. The placement was accepted, the Banking hall popup showed all ticks, and the only clue was the header reading "Counters 2/2" instead of 3/3. The player spent two days believing there were three counters.

The game already knows why a counter or desk doesn't work (`tellerCounterStatus`, `loanDeskStatus`), but only says so if you happen to hover it.

## 1. Work out what a command would break

Add a read-only query in the sim: given the world and a command, which counters and loan desks are working now and would not be afterwards, and why.

- Judge by `getUsableCounters` and `getUsableLoanDesks`, before and after. Reuse the reasons from the two status functions.
- It covers every build command that can cause this: placing or selling items, walls, doors, floors, foundations, demolition, bulldozing and room zoning.
- Don't report the item being sold or removed itself. Selling a counter's chair does report the counter.
- A new counter or desk that isn't finished yet is not a report.
- It must not change the world, and working out the "after" layout must not leave anything stale in the cached room, movement or workstation results.

It runs while the pointer moves, so only recompute when the command or the layout changes. A small module of its own would suit the standing extraction rule in `AGENTS.md`.

## 2. Warn, don't block

The command stays allowed, because players break a layout on purpose while rearranging it.

When the hovered or dragged command would break something:

- Draw the placement ghost in amber, not green.
- Outline each affected counter or desk in amber.
- Add to the cursor text, after the cost: "Stops a counter working: customers can't reach its front." Use the right noun and the real reason. If it breaks more than one, give the count and the first reason.

A refused command still shows red with its refusal reason, as now.

## 3. Show what isn't working

- Put a small amber marker on any counter or loan desk that is not usable, whether it was broken or never finished. It goes as soon as the thing works.
- When the branch has counters that don't work, the header says so next to the existing figure, for example "Counters 2/2, 1 not working". Show nothing extra otherwise. The header already wraps when it gets long, so keep it short.
- Hover text for a counter currently only appears on its first tile (`personPreviewText` matches `item.x` and `item.y`, where desks use `itemTiles`). Make it work on both tiles.

## Tests

- The playtest case: a chair placed on a working counter's customer side reports that counter with a reason.
- A second counter that blocks the first one's customer side reports the first.
- An item that cuts the only route to a counter, and to a loan desk, reports each.
- A wall or zoning change that breaks a counter reports it.
- Selling a counter's chair reports it. Selling the counter reports nothing.
- A harmless placement, and a new counter with no chair yet, report nothing.
- After the query the world hash is unchanged and the usable counters and desks are the same as before.
- A command that breaks a counter still goes through.

## Out of scope

- Refusing any placement that is allowed today.
- What counts as a usable counter or desk, and how customers or staff move.
- What happens to the teller and drawer cash of a counter that stops working.
- The room requirement popup.
- Desks that keep working but lose waiting places.

## Done when

- A player is warned before paying for something that breaks a counter or desk, and can see afterwards which ones don't work.
- No change to simulation behaviour, no new random draws, no save change and no `SAVE_VERSION` bump.
- `docs/ARCHITECTURE.md` and `docs/DESIGN.md` updated.
- `pnpm check` (full tests) and `pnpm build` pass. Run them yourself before reporting.
- The PR is open and not merged.

## Report back

Link the PR. Include screenshots of the amber warning, the marker and the header. Say what happens today to the teller and the drawer cash when a counter stops working, so we can decide whether that needs its own fix.
