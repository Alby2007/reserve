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

`packages/game` is a thin shell. It renders the world and sends commands, but does not encode
banking rules. The PixiJS canvas is currently only flat ground; the React HUD displays the
world snapshot and speed/debug controls.

`scripts/sim-runner.ts` is outside `packages/sim` so wall-clock run-duration measurement never
enters the deterministic core. The runner measures only wall time around already-deterministic
work; that measurement is not part of the world and cannot influence the hash.

## World shape and mutation

`createWorld(config)` creates plain JSON-safe data:

- `seed` and mixed xorshift32 `prng.state`;
- integer `tick`, where tick 0 is Day 1 at 08:00;
- ledger account definitions, debit-positive balances, capped transaction history, and the
  next deterministic transaction number.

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

Pause is a shell/loop concern rather than world state. A command does not need wall-clock time
to be running, so building and debug commands can be applied while paused.

The browser uses a fixed-timestep accumulator. Real elapsed milliseconds are scaled by speed,
converted into 100 ms ticks at 1x, and the remainder is retained. Catch-up is capped at 50
ticks. If a background tab or stall exceeds that cap, excess time is discarded rather than
causing a long fast-forward when the tab becomes visible. `calculateTimestepAdvance` is pure
and unit-tested.

## Commands and events

`applyCommand(world, command)` validates and applies one command at the world's current tick.
M0 has one command:

```ts
{ type: 'debug.spend', amount: number }
```

The amount is positive integer pence. A valid spend debits miscellaneous expense and credits
cash. Invalid commands, invalid amounts, unknown commands, and overspending return a
`command.rejected` event and leave the world byte-for-byte unchanged.

Accepted commands currently emit a ledger event followed by `command.accepted`. `step(world)`
advances exactly one tick and returns an event array. The array is empty in M0 because no
time-driven systems exist yet; it is part of the interface so future systems can report events
without changing the call shape.

## Ledger

Ledger entries are signed integer pence:

- positive: debit;
- negative: credit.

Every transaction must contain at least two entries and sum to zero. The ledger validates the
whole transaction before mutating anything. It rejects unknown accounts, non-integer money,
unbalanced transactions, unsafe resulting balances, and transactions that would make the cash
balance negative.

M0 accounts are:

- `cash` (`asset`);
- `share-capital` (`equity`);
- `miscellaneous-expense` (`expense`).

Opening capital is posted through the same ledger path as every other transaction. The default
is £100,000 (10,000,000 pence). Balances are stored in debit-positive form, so the sum of all
balances remains zero. Transaction history is capped at 1,000 recent entries; balances are
authoritative and are not reconstructed from the capped history.

## Serialisation and hashing

`serialise(world)` writes a versioned JSON envelope:

```json
{ "version": 1, "world": { "...": "..." } }
```

`deserialise(text)` validates the version and reconstructs a normalized plain-data world. It
checks account types, balance/account correspondence, zero-sum account balances, transaction
shape and balance, `tx-N` transaction ids, the next transaction number invariant, history cap,
transaction ticks, PRNG range, and the non-negative cash invariant. Unsupported versions and
malformed saves throw errors.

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

## Browser shell

The React HUD uses an external-store-style snapshot exposed by `GameController`. The controller
owns the mutable world privately, runs the fixed-timestep loop, exposes speed controls, and
provides a `spend` method whose only mutation path is `applyCommand`. React reads formatted
snapshot values; it does not inspect or mutate ledger internals.

PixiJS owns the full-window canvas. M0 only paints flat ground, so no world-to-screen rendering
abstractions are introduced before they are needed.
