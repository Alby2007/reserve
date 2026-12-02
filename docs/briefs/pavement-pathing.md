# Pavement pathing brief

Goal: make people physically use the High Street pavement — customers and staff spawn at the pavement ends, walk along it, cross into the plot through the west edge, and leave the same way. The street edge stops being a teleport abstraction and becomes a real place in the sim. This is a sim behaviour change; say so in the PR per `AGENTS.md`.

Branch: `pavement-pathing` (brief already recorded here). One focused PR.

## Status checklist

- [x] Off-plot pavement movement for customers and staff on High Street.
- [x] Direction memory with 90/10 leave split, 50/50 arrival split.
- [x] Accumulation behaviour when no crossing exists.
- [x] Edge of Town unchanged (bottom-edge abstraction).
- [x] Serialization/save compatibility decided and stated.
- [x] Regression tests, determinism verified, stress + pace harnesses green.
- [ ] Browser evidence of people visibly walking the pavement. (blocked: browser bridge broken in session — see PR honest report)

## Agreed design decisions (user-signed)

1. **West edge only**: on High Street, all pedestrians enter and leave through the west edge via the pavement. The south-edge teleport abstraction is gone on that plot. The west edge becomes the gameplay-critical boundary.
2. **Honest no-route, people accumulate**: if no open crossing exists (west edge fully walled, or no interior route), people still spawn, walk the pavement, and visibly gather at the west edge trying to get in — then give up after a patience period and leave, counted with the existing turned-away/gave-up accounting. They must not silently fail to spawn, and must not accumulate forever.
3. **Edge of Town unchanged**: no road there; it keeps today's bottom-edge spawn/despawn exactly as-is. The pavement system is High Street only, matching the road.
4. **Arrival direction 50/50**: each person spawns at the north or south pavement end with equal probability (seeded PRNG). **Leaving is 90/10**: 90% exit via the end they entered from, 10% via the opposite end.

## Geometry facts on the ground

- The road occupies tile columns −8…−1; the two east pavement columns are x=−2 and x=−1, flush against the plot's west edge (x=0). Rows span exactly the plot height.
- Today both customers and staff spawn on random bottom-row tiles near the shortest interior route and vanish when they reach any bottom-row tile again; `x=-1,y=-1` is the off-plot sentinel. Interior pathfinding (`findPath`, `findPathToPositions`, distance flood fills) operates strictly within grid bounds.
- The pavement is a straight unobstructed corridor — it does not need real A*.

## Required design shape

**Do not extend the sim grid.** The expensive version (unbuildable street tiles inside the grid) touches every bounds check, build command, and renderer assumption — rejected. Instead implement off-plot movement as a scripted lane walk outside the grid-pathing system:

- People positions are already plain numbers; off-plot coordinates (negative x, y beyond plot rows) are representable. Audit and fix everything that assumes on-plot positions: `onPlot` checks, the (-1,-1) sentinel usage, renderer culling/drawing of people at negative x, inspect/hover picking, any serialization validation.
- **Arrival walk**: spawn just beyond the road end (one tile past the north or south end, x within the pavement columns), walk along the pavement corridor to the crossing row, step east onto west-edge tile (x=0), then hand off to existing interior pathing. Pavement walking is scripted straight-line steps — no A* needed. Whether people use one or both pavement columns is the implementer's visual call; a single consistent lane is acceptable.
- **Crossing selection**: crossings are open (passable, unwalled) west-edge tiles at x=0. Choose the crossing that minimizes total cost — pavement walking distance plus interior route cost to the person's target. Compute interior reachability/cost _before_ committing the spawn, reusing the existing flood-fill machinery from each candidate crossing, so no-route detection stays honest. The interior pathing itself is unchanged — once inside, everything works as today.
- **Departure walk**: mirror image — interior path to the chosen crossing, step west onto the pavement, walk along the corridor to the chosen exit end, despawn one tile beyond the road end. Exit end: 90% the end they entered from, 10% the opposite — one seeded roll per person at the moment they begin leaving.
- **Direction memory**: one new serialized field per person (e.g. `arrivalEnd: 'north' | 'south'`). Staff get the same treatment — they arrive and leave through the pavement too.
- **Accumulation**: when no crossing with an interior route exists, the person walks to the pavement row adjacent to where they would cross (nearest the target side — implementer's reasonable choice) and waits there for a patience period (reuse existing patience concepts/durations), then gives up, leaves via the pavement, and is counted with existing accounting. Multiple people accumulating must visibly gather — overlapping or spreading along the pavement is the implementer's visual call; they must never block each other or the corridor permanently.
- **Road-length note**: people spawn/despawn one tile beyond the flush road ends, so they will visibly walk a step or two on void beyond the road. Accept this — the road stays flush. If it reads terribly in practice, report honestly with captures; do not extend the road without asking.

## Save/replay compatibility

- `SAVE_VERSION` stays unchanged following the wide-counter precedent — but state the consequences honestly in the PR: in-flight people in old saves gain a default `arrivalEnd` (choose a sensible default, e.g. derive from position or 'south'), and old replays diverge because spawn geometry and PRNG sequencing change.
- All new state must be plain JSON-safe data per the sim rules.

## Verification requirements

- **Determinism**: identical replay hashes across repeated runs; serialization round-trip with people mid-pavement-walk.
- **Regression tests**: crossing selection with partial west-edge openings, fully-walled accumulation then give-up, 90/10 distribution statistically validated across seeds (the split must come from the seeded PRNG, not wall-clock randomness), direction memory round-trips, staff using the pavement, Edge of Town bottom-edge behavior completely unchanged.
- **Stress + pace harnesses** must pass; the harness layouts' entry assumptions (south-edge openings) will need honest updating — west-edge openings on High Street.
- **Browser evidence** (real session, art on, High Street): people visibly spawn beyond the road end, walk the pavement, cross into the plot, and leave along the pavement in both directions; an accumulation capture with the west edge walled; a capture showing correct dispersal after patience expires.
- Honestly report anything that reads oddly — popping at road ends, overlapping walkers, crossing behavior at plot corners.

## Explicitly out of scope

- Cars, vehicles, or any use of the asphalt road surface.
- Edge of Town changes of any kind.
- Changes to interior pathfinding, queueing, or service logic.
- Road/pavement art changes.
