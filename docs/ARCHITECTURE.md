# Reserve architecture

## Package boundaries

```text
scripts/sim-runner.ts        packages/game
        |                         |
        +-----------+-------------+
                    v
              packages/sim
```

`packages/sim` is the only owner of world state and rules. It has no runtime dependencies and
must remain usable in a headless Node process or a browser. Its TypeScript configuration uses
only ECMAScript library types, and ESLint rejects imports from React, PixiJS, the DOM-facing
game package, `Math.random`, wall-clock APIs, and timers.

`packages/game` is a thin shell. It renders the world, handles camera and pointer input, sends
commands, and displays quotes returned by the simulation. It does not encode construction or
banking rules.

`scripts/sim-runner.ts` is outside `packages/sim` so wall-clock run-duration measurement never
enters the deterministic core. The runner measures only wall time around already-deterministic
work; that measurement is not part of the world and cannot influence the hash.

## World shape and mutation

`createWorld(config)` creates plain JSON-safe data:

- `seed` and mixed xorshift32 `prng.state`;
- integer `tick`, where tick 0 is Day 1 at 08:00;
- a finite rectangular grid, default 40 x 30;
- ledger account definitions, debit-positive balances, capped transaction history, and the
  next deterministic transaction number.

The grid stores a flat row-major tile array. Each tile is plain data:

- `floor`: `ground` or `indoor`;
- `structure`: `none`, `wall`, or `door`;
- integer `bookValue` in pence.

Walls and doors occupy whole tiles. The grid dimensions can be overridden in world config, but
there is one finite plot per world.

The world API mutates the world in place. This is deliberate: a management game can run for a
large number of ticks, and copying the complete world every tick would create avoidable work.
The mutation boundary is still strict: only exported simulation functions may mutate the world,
and UI code reaches those functions through commands or `step`.

No world field is a class instance, `Map`, `Set`, `undefined`, `NaN`, or `Infinity`. Temporary
objects of those types may be used inside a function as long as they never enter world state.

## Time and speed

One tick is one in-game minute. At 1x the browser attempts ten ticks per second. Available
speeds are pause (`0`), `1`, `2`, and `4`. These constants are exported from
`packages/sim/src/constants.ts` so the headless core, browser loop, tests, and documentation
use one source of truth.

Pause is a shell/loop concern rather than world state. Construction commands do not need
wall-clock time to be running, so building works while paused.

The browser uses a fixed-timestep accumulator. Real elapsed milliseconds are scaled by speed,
converted into 100 ms ticks at 1x, and the remainder is retained. Catch-up is capped at 50
ticks. If a background tab or stall exceeds that cap, excess time is discarded rather than
causing a long fast-forward when the tab becomes visible. `calculateTimestepAdvance` is pure
and unit-tested.

## Commands, planning, and events

`applyCommand(world, command)` validates and applies one command at the world's current tick.
The runtime input is treated as untrusted data: malformed shapes, missing nested positions, and
unknown types produce ordinary rejections rather than throwing. Commands are atomic: validation
and ledger posting finish before tile mutation, and rejected commands leave the world unchanged.

`quoteCommand(world, command)` and `applyCommand` share the same command-planning function. A
quote returns the cost, refund, affected tiles, or rejection reason without mutating the world.
The browser ghost is therefore a preview of the same plan that will be applied, not a parallel
implementation.

Construction commands are:

- `build.foundation {x, y, width, height}` — minimum 3 x 3. Perimeter tiles become walls and
  open interior tiles receive indoor floor. Existing walls and doors are retained and are not
  charged again. Existing interior walls also remain, so they can divide a larger building.
- `build.floor {x, y, width, height}` — adds indoor floor to every unfloored tile without a
  structure in the rectangle. Existing floor and structural tiles are skipped.
- `build.wall {from, to}` — an inclusive horizontal or vertical line. Tiles that already hold
  a wall or door are skipped.
- `build.door {x, y}` — replaces a wall tile only when wall or door neighbours exist on two
  opposite sides and neither exists on the other two sides.
- `build.demolish {x, y, width, height}` — resets structures and floors to open ground. A door
  left unsupported by later demolition is not automatically removed.

`debug.spend` remains in the simulation as a ledger exercise but is no longer exposed in the
browser HUD.

Accepted construction commands emit a ledger event, then `world.tiles-changed` with the changed
tile positions, then `command.accepted`. Rejections emit only `command.rejected` with a reason.
`step(world)` advances exactly one tick and returns an event array. The array is currently empty
because no time-driven systems exist yet.

## Construction money

Placeholder prices live in `packages/sim/src/constants.ts`:

- floor: £200 per tile;
- wall: £500 per tile;
- door: £1,500 in addition to the wall it replaces.

Construction is capitalised. The ledger debits the `premises` asset and credits cash. The tile
book-value increase exactly matches the capitalised cost, even when an existing floor remains
beneath a new wall.

Demolition removes the whole tile book value from premises. Half of that value, rounded down,
is refunded to cash; the remainder is debited to the `write-offs` expense. The invariant is:

```text
premises balance == sum of every tile bookValue
```

The ledger still validates complete transactions atomically. Commands also quote insufficient
cash before posting, so invalid or unaffordable construction never partially mutates either the
ledger or grid.

## Enclosure

`getEnclosedAreas(world)` is a pure derived query. It flood-fills 4-connected open tiles from
the plot edge and returns every open area that cannot reach the edge. Doors and walls are both
closed structures. Edge tiles count as outside even if they are open.

For each area the query returns:

- its tiles in deterministic row-major order;
- `allFloored`, true only when every open tile has indoor floor;
- adjoining door positions in deterministic order.

The result is never stored in the world. It is recomputed when rendering or validation needs it.

## Ledger

Ledger entries are signed integer pence:

- positive: debit;
- negative: credit.

Every transaction must contain at least two entries and sum to zero. The ledger validates the
whole transaction before mutating anything. It rejects unknown accounts, non-integer money,
unbalanced transactions, unsafe resulting balances, and transactions that would make the cash
balance negative.

Current accounts are:

- `cash` (`asset`);
- `premises` (`asset`);
- `share-capital` (`equity`);
- `miscellaneous-expense` (`expense`);
- `write-offs` (`expense`).

Opening capital is posted through the same ledger path as every other transaction. The default
is £100,000 (10,000,000 pence). Balances are stored in debit-positive form, so the sum of all
balances remains zero. Transaction history is capped at 1,000 recent entries; balances are
authoritative and are not reconstructed from the capped history.

## Serialisation and hashing

`serialise(world)` writes a versioned JSON envelope:

```json
{ "version": 2, "world": { "...": "..." } }
```

`deserialise(text)` validates the version and reconstructs a normalized plain-data world. It
checks account types, balance/account correspondence, zero-sum account balances, transaction
shape and balance, `tx-N` transaction ids, the next transaction number invariant, history cap,
transaction ticks, PRNG range, grid dimensions, tile array length, tile values, non-negative
cash, and the premises/tile-book invariant. Unsupported versions and malformed saves throw
errors. Save version 2 has no migration path because no real version-1 saves exist.

`hashWorld(world)` first canonicalises the JSON representation by recursively sorting object
keys, then hashes it with 64-bit FNV-1a. The hash is stable across object key insertion order
and across JavaScript runtimes using the same world data. It is a determinism checksum, not a
cryptographic integrity hash.

## Replay

A command log entry records `{ tick, command }`. `replay(config, commandLog, ticks)` creates a
fresh world and applies entries at their recorded world ticks. Entries must have non-decreasing
ticks; entries at the same tick are applied in array order, never sorted or reordered.

Commands recorded at the final replay tick are included. This matters because a player can
issue commands while paused at the current tick after the last completed step. Replaying only
while stepping forward would silently drop those commands.

The game controller records every command it sends, including rejected commands, because those
commands are part of the exact input sequence. Export replay writes JSON containing the initial
resolved world config (seed, starting cash, width, and height), command log, final tick, save
version, and final hash. The headless runner validates those resolved config fields and checks
the file with:

```sh
pnpm sim --replay <file>
```

The runner exits nonzero when the replayed hash differs.

## Browser shell

The React HUD uses an external-store-style snapshot exposed by `GameController`. The controller
owns the mutable world privately, runs the fixed-timestep loop, forwards events from `step` and
`applyCommand`, records the replay log, exposes read-only world access to the renderer, and
provides speed, toolbar, highlight, quoting, and replay-export actions. React reads formatted
snapshot values; it does not inspect or mutate ledger internals.

The browser interface uses a slim status bar at the top and a construction toolbar at the
bottom. The canvas host is physically inset between those bars, so neither can cover plot
tiles. HUD elements still use normal DOM pointer handling and never build underneath.

PixiJS rendering is isolated in `worldRenderer.ts`. The renderer receives the world through a
deeply read-only TypeScript type. Tiles are small graphics objects inside one camera container.
The renderer initially draws the finite plot once, then redraws only tiles reported by
`world.tiles-changed`. Grid lines and enclosure/ghost overlays are separate graphics layers.
Grid stroke width is adjusted in world units as zoom changes so the grid remains visible at
small and large zooms. No map redraw is needed for ordinary time ticks because ticks do not
alter tiles.

The camera transforms world pixels into screen pixels. WASD/arrow keys pan, middle or right
drag pans, and wheel zooms around the cursor. `screenToTile` and zoom-at-cursor arithmetic are
pure, exported, and unit-tested. Held-key state is isolated in `cameraInput.ts` and cleared on
window blur or page concealment so a key released while unfocused cannot keep panning. The
camera starts fitted between the HUD bars and uses zoom-dependent pan margins, allowing every
tile to be panned within the visible canvas at every zoom.

Construction input is split into pure command geometry (`buildCommands.ts`) and a pure pointer
state machine (`buildInput.ts`); `PixiStage.tsx` only wires those pieces to renderer and DOM
events. Foundation, floor, wall, and demolition use drags, while door is a click placement. A
left press that starts outside the plot is ignored; tile clamping applies only after a valid
on-plot drag has started. The state machine inspects the `buttons` bitmask so a right-button
chord during a left drag cancels even when it arrives as `pointermove`. Releasing the buttons
in either order cannot commit the cancelled drag. Mouse move/up input is tracked at window
level instead of relying on pointer capture, because headless and native browser drag behaviour
can otherwise drop capture mid-drag; non-mouse pointers may still use capture. `pointercancel`
and unexpected lost pointer capture also cancel. These cases are unit-tested.

Every tool has a hover preview before the mouse button is pressed. During hover or drag the
shell constructs the candidate command, asks the sim for a quote, draws a green or red ghost,
and displays formatted cost/refund or the rejection reason near the cursor. Esc or right click
cancels without issuing the command.
