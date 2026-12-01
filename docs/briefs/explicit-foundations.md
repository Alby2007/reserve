# Explicit foundations brief

Goal: make foundations persistent tile-level building pads, distinct from ordinary floors and walls, and expose that distinction through the existing room-requirement system.

Branch: `explicit-foundations` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. Commit and push after each checkpoint, and open a draft PR after Checkpoint A. If context runs low, stop at a pushed checkpoint and say which.

This brief assumes the room-minimum-sizes work is already in `main` and the baseline `SAVE_VERSION` is 18. If that work is not merged yet, merge or rebase it first rather than stacking foundations on an outdated branch.

## Status checklist

- [x] Brief recorded on `explicit-foundations`.
- [x] Checkpoint A: tile foundation state, construction semantics, costs, serialization, ledger and demolition carry-through.
- [x] Draft PR opened after Checkpoint A.
- [x] Checkpoint B: foundation room requirement, item-placement rule, popup visibility and regression tests.
- [x] Checkpoint C: fixtures/helpers/stress/pace updated, documentation, verification and ready PR.

## Agreed model

Add a JSON-safe boolean to every tile:

```ts
foundation: boolean;
```

Meaning:

- `foundation: true` — the tile is part of a constructed building pad with an implied ceiling/roof.
- `foundation: false` — the tile is not part of a building, even if it has ordinary floor or walls on it.

Validation invariant:

```text
foundation === true implies floor === 'indoor'
```

The reverse is not true. Ordinary `indoor` floor can exist without foundation. Keep the serialized floor value `'indoor'` in this milestone even though it now means constructed floor/paving and does not by itself imply that the tile is indoors. Do not rename the floor enum as part of this change; `foundation` is the authoritative building/indoors state. The important states are:

| State                        | Meaning                                      |
| ---------------------------- | -------------------------------------------- |
| ground, no foundation        | outdoor ground                               |
| indoor floor, no foundation  | constructed floor/paving, but still outdoors |
| indoor floor with foundation | part of a roofed building pad                |

Do **not** add rectangular foundation objects, foundation ids, or a foundation list to the world. Foundation state is tile-level physical state. Overlapping or adjoining foundations naturally form unions of foundation tiles; there is no object merging, splitting or identity lifecycle.

Walls never create foundation by themselves. A square of walls, even with ordinary floor inside, is still an enclosed outdoor area unless a foundation has been applied. Enclosure remains a separate room requirement.

The foundation bit is persistent: future wall-only removal must not remove it. The current one-size `build.demolish` remains a full reset in this milestone and must clear `foundation` along with floor, structure, zone and book value. Do not implement the future bulldoze/demolish/sell split here.

## Construction semantics and costs

Ordinary floor and the foundation/roof premium are separate components. Use these costs:

- ordinary floor: **10,000 pence (£100)** per tile;
- foundation premium: **10,000 pence (£100)** per tile;
- combined foundation floor on bare ground: **20,000 pence (£200)** per tile;
- wall: unchanged at **50,000 pence (£500)** per tile.

`FLOOR_COST_PENCE` is currently exported publicly and is 20,000. Change it to the ordinary-floor cost of 10,000. Add `FOUNDATION_COST_PREMIUM_PENCE` as an internal sim constant at 10,000 and do not export it from `packages/sim/src/index.ts` unless there is a concrete need. Because changing the exported value/meaning of `FLOOR_COST_PENCE` is a public-interface change, call it out explicitly in the PR.

### `build.floor`

`build.floor` remains in the game as an aesthetic/staging floor tool. It:

- sets eligible ground tiles to `floor: 'indoor'`;
- does **not** set `foundation`;
- costs 10,000 pence per newly floored tile;
- still skips structural tiles and existing floor.

It no longer creates a building and is no longer sufficient for valid bank rooms or item placement by itself.

### `build.foundation`

`build.foundation` keeps its existing rectangle shape, minimum size, bounds validation and item-overlap rejection, but its tile semantics change.

For every tile in the rectangle, independently calculate missing components:

```text
floorComponent      = tile.floor === 'ground' ? FLOOR_COST_PENCE : 0
foundationComponent = tile.foundation === false ? FOUNDATION_COST_PREMIUM_PENCE : 0
wallComponent       = perimeter tile && tile.structure === 'none' ? WALL_COST_PENCE : 0
```

Then apply all missing components:

- if the floor component applies, set `floor: 'indoor'`;
- if the foundation component applies, set `foundation: true`;
- if the wall component applies, set `structure: 'wall'` and clear that tile's zone as existing wall construction does;
- increase tile `bookValue` by exactly the sum of the applied components;
- the command cost is the sum of all applied tile components.

This applies floor and foundation underneath **all** tiles in the rectangle, including perimeter walls, existing interior walls and existing doors/vault doors. Existing walls and doors are retained and are not charged again, but missing floor/foundation beneath them is still added and charged.

Cost examples that must be tested:

- bare interior tile: +20,000 pence (ordinary floor + foundation premium);
- bare perimeter tile: +70,000 pence (ordinary floor + foundation premium + wall);
- existing ordinary-floor tile upgraded to foundation: +10,000 pence;
- existing ground-wall tile integrated into a foundation: +20,000 pence;
- existing ordinary-floor-wall tile integrated into a foundation: +10,000 pence;
- already complete foundation/wall tile: +0 and no double charge.

As a concrete baseline, a 3 x 3 foundation on bare ground costs 580,000 pence (£5,800): one 20,000-pence interior tile plus eight 70,000-pence perimeter tiles.

Overlapping foundations must not double charge already complete tiles. They simply union tile-level foundation state. Existing interior walls remain capable of dividing a larger building, as they do now. Do not add a pad-only structural foundation-floor tool in this milestone. A consequence is that unwanted perimeter walls created by overlapping foundations remain awkward to correct until the selective-demolition milestone; that is deliberate scope control, not an oversight.

Foundation work that only adds floor/foundation to an already zoned tile must not clear that zone; foundation upgrades are how manually assembled rooms become valid. Newly built wall tiles still clear zones under the existing rule.

## Room requirement

Add one universal requirement to the shared sim requirement definitions:

- code: `inside-foundation`
- static text: `The room is within a building foundation.`

Place it immediately after `fully-floored` and before the minimum-area requirement rows.

The requirement applies to banking halls, vaults and offices. Count the actual zoned room tiles passed to room evaluation, not the bounding box and not the whole merely-enclosed area. `fills-enclosed-area` remains a separate requirement.

A room meets the requirement only when every zoned room tile has `foundation: true`.

For a live evaluated room that fails it, replace the static text with:

```text
The room is within a building foundation (currently N of M tiles).
```

where `M` is the zoned room tile count and `N` is the number of those tiles with `foundation: true`. When met, keep the static text. The static neutral popup keeps the unmodified definition text.

Evaluate this requirement independently of enclosure, area-fill, flooring, minimum area and item requirements. In particular, a manually walled room with ordinary floor everywhere can pass `fully-floored` while failing `inside-foundation`.

`room.assign` remains free and must still be accepted when the resulting room is not on a foundation. The derived room is invalid. Opening, vault cash capacity and filing-cabinet account capacity should fail naturally through existing valid-room dependencies, not through new special cases.

Do not duplicate the requirement text or evaluation in the game package.

## Item placement

Bank items belong inside building foundations. Every footprint tile of `item.place` must now have:

- `floor: 'indoor'`;
- `foundation: true`;
- `structure: 'none'`;
- no existing item;
- the existing door-adjacency restrictions.

Keep the existing generic rejection for non-open or non-floor tiles. When the tile is open indoor floor but lacks foundation, use the exact rejection reason:

```text
items can only be placed inside a building foundation
```

This applies to both tiles of a two-tile desk.

Update save validation so items in a version-19 world are valid only when every footprint tile is open indoor floor with `foundation: true`.

## Tile mutations, demolition and movement

Extend the internal tile mutation representation so every construction/room mutation preserves or intentionally changes `foundation` as appropriate.

- Initial tiles have `foundation: false`.
- `build.floor` preserves `false` and does not create foundation.
- `build.foundation` sets `true` as described above.
- `build.wall`, `build.door`, `build.vault-door`, `room.assign` and `room.clear` preserve the existing value.
- Current `build.demolish` resets affected tiles to open ground and therefore sets `foundation: false`.
- Layout revisions must still increment whenever foundation-affecting tile mutations are applied, because item placement and room validity depend on the new state.

Movement, enclosure detection, door support rules, queueing, weather, staffing and customer behaviour are unchanged. Foundation state does not block or permit movement by itself in this milestone.

## Checkpoint A: simulation state, construction and serialization

- Add `foundation: boolean` to the tile type and initial tile creation.
- Extend serialization/deserialization validation:
  - every tile has a boolean `foundation`;
  - `foundation: true` requires `floor: 'indoor'`;
  - malformed tiles are rejected;
  - items must be on open indoor floor with `foundation: true`;
  - the premises balance invariant remains exactly the sum of tile book values.
- Bump `SAVE_VERSION` from 18 to 19. There is no migration. Older versions remain unsupported because these are milestone saves and the tile schema changes.
- Implement the construction/cost semantics above with atomic validation and ledger posting.
- Ensure tile book-value increases exactly match accepted construction costs.
- Preserve existing event names and payloads. Do not change command shapes. Command semantics and costs change, but no command gains or loses fields.
- Add or update sim tests so:
  - initial tiles have `foundation: false`;
  - `build.floor` creates non-foundation floor and costs 10,000 pence per tile;
  - a 3 x 3 bare-ground foundation costs exactly 580,000 pence and produces the expected tile states/book values;
  - every perimeter wall tile in a new foundation has indoor floor and `foundation: true` beneath the wall;
  - existing interior walls and doors receive missing floor/foundation without being replaced or charged wall cost again;
  - ordinary floor can be upgraded for only the foundation premium;
  - laying ordinary floor first and then upgrading it costs the same total as creating that foundation floor directly;
  - overlapping foundations do not double charge;
  - foundation work over zoned floor preserves the zone, while newly built walls still clear zones;
  - item-overlap and insufficient-cash rejections remain atomic;
  - current demolition clears `foundation` while its existing whole-tile removal and half-refund behaviour otherwise remain unchanged;
  - premises ledger balance equals the sum of tile book values after foundations, upgrades and demolition;
  - save version 19 serialises/deserialises, malformed foundation states are rejected, and older save/replay versions are rejected.

Open a draft PR after this checkpoint.

## Checkpoint B: room requirement, item placement and screen

- Implement the shared `inside-foundation` requirement definition, ordering, evaluation and live `(currently N of M tiles)` text.
- Implement the item-placement foundation rule and exact rejection reason.
- Update the existing unit-test fixtures minimally as needed so `pnpm check` still passes before pushing this checkpoint. Checkpoint C covers the broader pace/stress/helper audit.
- Add or update sim tests so:
  - a foundation-built otherwise valid room can satisfy `inside-foundation`;
  - a manually walled and ordinarily floored enclosed room passes `fully-floored` but fails `inside-foundation`;
  - mixed foundation coverage produces the exact live count text;
  - the requirement is evaluated independently of enclosure, area-fill, minimum area and item requirements;
  - the non-foundation `room.assign` command itself is accepted and posts no ledger transaction;
  - an otherwise complete opening bank cannot open when its banking hall, vault or records office is not on foundation;
  - vaults/offices without foundation do not contribute vault cash capacity or filing-cabinet account capacity;
  - items cannot be placed on ordinary non-foundation floor, including either tile of a two-tile desk;
  - items can be placed on open foundation floor.
- Verify the neutral/static room requirements popup shows the exact foundation line for every room type without adding game-package rule logic.
- Verify a hovered mixed/non-foundation room shows the live count text generated by sim evaluation.
- The popup must still fit at 1280x720 without covering the cursor or toolbar. Only make layout changes if the new line causes real overflow.
- Add or update UI tests for static rows, live rows and preview rejection text. Do not weaken existing panel-side or precedence tests.

## Checkpoint C: fixtures, docs and finish

- Update existing room/bank fixtures, helpers, pace banks and stress banks so intended valid rooms and item placements are on foundations. Do not weaken what those tests check. List the changed fixtures in the PR.
- For fixtures currently built from manual walls plus `build.floor`, either replace the shell with a suitable `build.foundation` sequence or overlay `build.foundation` to upgrade the existing shell. Preserve the intended layout and test purpose; do not simply delete inconvenient assertions.
- Keep or add deliberate tests for ordinary non-foundation floor so the distinction remains covered.
- Before making any simulation or fixture changes, capture current `pnpm pace` output as a baseline. After the change, run it again and report day-28/day-56 figures per seed and plot, explaining any differences caused by construction cost, timing or layout changes.
- Update `docs/ARCHITECTURE.md` and `docs/DESIGN.md` with:
  - the tile-level foundation model and the no-rectangle-object decision;
  - ordinary floor versus foundation meanings;
  - construction cost split and perimeter-floor behaviour;
  - upgrade behaviour for manual floors/walls;
  - the universal room requirement and exact popup text;
  - item placement requiring foundation;
  - current demolition clearing foundation;
  - save version 19.
- Update this brief's status checkboxes as work is completed.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- Default `pnpm stress` passes.
- CI is green.
- The PR is marked ready but not merged.
- The PR description includes a summary, test plan, explicit note that there are no new dependencies, and an interface note covering:
  - the exported `Tile` world-state shape gaining `foundation`;
  - `SAVE_VERSION` 19 with no migration;
  - the changed value/meaning of exported `FLOOR_COST_PENCE`;
  - unchanged command and event shapes;
  - changed command semantics/costs for `build.foundation`, `build.floor`, `item.place` and current `build.demolish`.

## Out of scope

- Bulldoze/demolish/sell splitting or selective demolition redesign.
- Selling floors, walls, doors or foundation material.
- Rectangular foundation objects, foundation ids, building selection UI, merge/split user interface or roof rendering.
- Removing, renaming or redesigning the Floor toolbar tool.
- A pad-only structural foundation-floor tool or smarter foundation expansion/merging UI.
- Multiple floor materials or decorative floor types.
- Distinct rendering for ordinary floor versus foundation floor; both may use the existing indoor-floor presentation in this milestone.
- Weather, lighting, heating, comfort or other indoor/outdoor simulation effects beyond room/item validity.
- Automatic removal of unsupported doors.
- Movement, queueing, staffing, customer or economic rule changes beyond the direct cost/validity consequences described here.
- Multi-branch browser controls.

## Report back

Report the PR link, head commit, pace figures per seed and plot, stress result, fixture/layout differences caused by foundations, exact interface changes, and anything that differs from this brief.
