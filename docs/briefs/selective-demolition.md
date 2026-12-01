# Selective demolition and selling brief

Goal: replace the one-size-fits-all demolition system with distinct bulldoze, demolish and sell tools, matching the agreed product model:

| Tool     | Behaviour                                                                                      | Money back? |
| -------- | ---------------------------------------------------------------------------------------------- | ----------- |
| Bulldoze | Removes the entire structure, including foundations, turning the area back into outdoor space. | No          |
| Demolish | Removes walls but keeps the building foundation and indoor space intact.                       | No          |
| Sell     | Removes eligible objects or materials in exchange for money.                                   | Yes         |

Branch: `selective-demolition` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. Commit and push after each checkpoint, and open a draft PR after Checkpoint A. If context runs low, stop at a pushed checkpoint and say which.

This brief assumes the explicit-foundations work is merged and the baseline `SAVE_VERSION` is 19.

## Status checklist

- [ ] Brief recorded on `selective-demolition`.
- [ ] Checkpoint A: simulation commands, selective removal semantics, sale accounting, write-off quotes, serialization validation and regression tests.
- [ ] Draft PR opened after Checkpoint A.
- [ ] Checkpoint B: toolbar, input mapping, ghost previews, write-off preview text and 1280x720 browser verification.
- [ ] Checkpoint C: fixture/helper/stress migration, documentation, verification and ready PR.

## Agreed high-level rules

- **Bulldoze** is the nuclear rectangle tool. It destroys items, structures, floor, foundation and zones, returning tiles to open ground. Nothing is refunded.
- **Demolish** is the structure-only rectangle tool. It removes walls, doors and vault doors while preserving floor, foundation, items and zones. Nothing is refunded.
- **Sell** is a single-target click tool. It is never a rectangle or multi-select tool. It refunds half of the removed component or item book value, rounded down, and writes off the remainder.
- Demolition and bulldozing themselves cost nothing. “No money back” means no refund, not an additional labour charge.
- Foundation and floor are never sellable. They are installed building/paving material with no piecemeal resale value; bulldoze is the way to remove them.
- Ordinary walls, doors, vault doors and items are sellable. Walls are sellable one tile at a time. Doors are sellable as objects mounted in a wall, so selling a door reverts the tile to a wall rather than opening a hole.
- The economic tradeoff is deliberate: selling recovers money but is slow and single-target; bulldoze/demolish are convenient mass tools but lossy.

## Tile capital components and validation

Create one shared internal sim helper for tile capital-value decomposition. Commands and serialization validation must use the same logic. Do not duplicate this in the game package and do not export the helper publicly unless there is a concrete need.

For a valid version-20 tile, `bookValue` must exactly equal the sum of these present components:

```text
floor component      = floor === 'indoor' ? FLOOR_COST_PENCE : 0
foundation component = foundation ? FOUNDATION_COST_PREMIUM_PENCE : 0
wall component       = structure is wall/door/vault-door ? WALL_COST_PENCE : 0
door premium         = structure === 'door' ? DOOR_COST_PREMIUM_PENCE : 0
vault premium        = structure === 'vault-door' ? VAULT_DOOR_COST_PREMIUM_PENCE : 0
```

Thus structure removal values are:

- wall: 50,000 pence;
- door: 200,000 pence (wall + door premium);
- vault door: 1,050,000 pence (wall + vault-door premium).

Extend serialization validation so version-20 saves must satisfy this exact component sum, in addition to the existing premises ledger invariant and the foundation/floor invariant. Reject malformed or inconsistent states. This is necessary because selective removal depends on knowing which portion of a tile's aggregate book value belongs to structure versus floor/foundation.

## Commands and public interface

Add:

```ts
export interface BuildBulldozeCommand {
  type: 'build.bulldoze';
  x: number;
  y: number;
  width: number;
  height: number;
  branchId?: string;
}

export interface AssetSellCommand {
  type: 'asset.sell';
  x: number;
  y: number;
  branchId?: string;
}
```

Redefine the existing `build.demolish` command shape in place; its fields do not change. Export both new command types from `packages/sim/src/index.ts`.

Remove `item.remove` from the command union and public exports. `asset.sell` replaces it. Do not keep a hidden compatibility alias: save/replay compatibility is already broken deliberately by the version bump, and two removal commands would duplicate rules.

Add `build.bulldoze` and `asset.sell` to branch-aware command resolution. Remove `item.remove` there.

Bump `SAVE_VERSION` from 19 to 20. There is no migration. Older saves and replay files remain unsupported. Event shapes do not change. Command shapes change only as described here; `build.demolish` keeps its fields but changes semantics.

## CommandQuote write-offs

Extend successful `CommandQuote` results with these required fields:

```ts
writeOff: Money;
removedItemCount: number;
```

`writeOff` is the amount that will be debited to the `write-offs` expense account. For removal commands, `refund + writeOff` equals the removed book value. Construction and other non-removal commands normally have `writeOff` of zero.

`removedItemCount` is the number of items the command will remove. It is zero for normal construction, room and demolition commands, one when `asset.sell` targets an item, and the full count of intersecting items when bulldozing. The game needs this for honest bulldoze warnings because item destruction is otherwise hidden inside the total write-off.

These are public sim interface changes and must be called out in the PR. They are required so the browser can stop displaying misleading `Refund £0` text for destructive no-refund tools and can warn when bulldozing destroys items.

## Bulldoze semantics

`build.bulldoze` is a rectangle command with the same dimension, integer and bounds validation style as the old demolition command.

For every tile in the rectangle:

- set `floor: 'ground'`;
- set `foundation: false`;
- set `structure: 'none'`;
- set `bookValue` to zero;
- clear `zone`.

Remove every item whose footprint intersects the rectangle, even if only one tile of a two-tile desk intersects it. The whole item is removed. The quote/plan affected-tile set should include the full footprints of removed items, including any part outside the bulldoze rectangle, as well as the tiles being reset. Deduplicate and order that set deterministically.

There is no refund. The full removed tile book value is credited from `premises`, the full removed item book value is credited from `equipment`, and the combined value is debited to `write-offs`. No `reserves` entry is posted.

Use the exact no-op rejection:

```text
bulldoze would not change any tiles
```

Dimension and bounds rejection text should use `bulldoze` rather than `demolition` while otherwise following existing validation style.

Bulldozing remains allowed in occupied areas. Existing staff/customer reconciliation after layout change must handle removed workstations, blocked paths and invalid rooms. Do not add confirmation or undo.

## Demolish semantics

`build.demolish` remains a rectangle command but is now structure-only.

For every tile in the rectangle whose `structure` is `wall`, `door` or `vault-door`:

- set `structure: 'none'`;
- subtract the full structure removal value defined above from `bookValue`;
- preserve `floor`, `foundation` and `zone`;
- do not remove items.

There is no refund. The removed structure value is credited from `premises` and debited to `write-offs`. No `reserves` or `equipment` entries are posted.

Demolishing a door or vault-door tile removes the complete structure on that tile — both the underlying wall component and the door premium. It does not leave a wall behind. This is the difference between demolishing and selling a door. For example, an ordinary door on a foundation tile has 220,000 pence of book value; selling its door component leaves 70,000 pence (foundation pad plus wall), while demolishing the whole structure leaves only the 20,000-pence foundation pad.

Floor/foundation tiles without structures are ignored. Items are ignored. If the rectangle contains no structure that would change, reject atomically with:

```text
demolition would not change any structures
```

Keep the existing dimension and out-of-bounds rejection style. Keep the existing rule that a door left unsupported by removal of neighbouring walls is not automatically removed.

Demolishing walls must not clear interior room zones. Rooms may become invalid through loss of enclosure, but their zoning remains so the player can repair the wall without re-zoning. This is intentional.

## Sell semantics

`asset.sell` is single-target. Resolve the target in this priority order:

1. **Item:** if any item footprint occupies the tile, sell the whole item. This includes either tile of a two-tile desk.
2. **Door:** if the tile structure is `door`, sell only the door premium. The tile structure reverts to `wall`; floor, foundation and wall value remain.
3. **Vault door:** if the tile structure is `vault-door`, sell only the vault-door premium. The tile structure reverts to `wall`; floor, foundation and wall value remain.
4. **Wall:** if the tile structure is `wall`, sell only the wall component. The tile structure becomes `none`; floor and foundation remain.

Thus selling a door tile completely is two deliberate clicks: first sell the door and revert to wall, then sell the wall. Demolishing the same tile removes both at once with no refund.

Floor and foundation are not sellable. If the tile has no item or sellable structure but has indoor floor and/or foundation, reject with:

```text
floor and foundation cannot be sold
```

If the tile is empty ground with no item or sellable structure, reject with:

```text
tile has nothing sellable
```

Position validation should follow existing single-tile command style. Use `sale position must be a non-negative integer tile` and `sale position is out of bounds`.

For every sale:

- remove only the selected component or item;
- refund half its removed book value, rounded down, to `reserves`;
- credit the full removed value from `premises` for wall/door materials or `equipment` for items;
- debit the unrecovered remainder to `write-offs`;
- preserve atomic validation and the ledger invariants.

Item sales must have the same economic result as the old `item.remove`: half refund, remainder written off.

Sales remain allowed while the branch is open or people are present. Existing staff/customer reconciliation applies. Do not add confirmation or undo.

## Zones, rooms and layout

- Bulldoze clears zones on affected tiles.
- Demolish and wall/door sales preserve zones.
- Item sales do not affect zones directly.
- Room validity, opening status, vault capacity and account capacity must all follow naturally from the existing derived-room systems. Do not add special-case room mutation logic.
- Layout revisions must increment when tiles or items are removed/changed so staff and customer paths are recalculated.
- People are never deleted by these commands. Existing reconciliation decides how they respond.

## Checkpoint A: simulation

- Add the shared tile capital-component helper and exact serialization validation described above.
- Add `build.bulldoze`, redefine `build.demolish`, add `asset.sell`, and remove `item.remove`.
- Extend `CommandQuote` with `writeOff` and populate it correctly for every command.
- Bump `SAVE_VERSION` to 20.
- Keep command validation atomic. Rejected commands must leave the world and ledger unchanged.
- Preserve existing event names and payloads. Commands may emit tile/item/ledger events according to what they change, but do not add new event types or branch fields.
- Update tests and fixtures enough that `pnpm check` passes before pushing this checkpoint. Mechanical replacement is not enough: use `build.bulldoze` where an old test intended full tile reset, keep/use `build.demolish` where structure-only removal is now intended, and use `asset.sell` where an item or material is sold.

A low-risk implementation order within this checkpoint is: first add component decomposition/write-off plumbing and serialization validation; then add bulldoze; then add `asset.sell` and replace `item.remove`; finally redefine demolish and audit the tests whose old full-reset assumptions now fail. This order is guidance, not a requirement for separate checkpoint pushes.

Add or update sim tests so:

- exact tile component validation accepts valid constructed states and rejects hand-edited inconsistent book values;
- a bare-ground 3 x 3 foundation still has the expected exact componentised tile values;
- bulldozing a foundation tile resets every tile field, writes off the full tile value and refunds zero;
- bulldozing any part of a two-tile desk removes the whole desk and writes off its full value;
- bulldozing a mixed rectangle writes off tile and item value with no reserves refund;
- bulldozing empty ground is an atomic no-op with the exact rejection text;
- demolishing a wall on a foundation removes only the wall value, leaves indoor floor and `foundation: true`, and leaves the correct residual book value;
- demolishing a wall on ordinary non-foundation floor leaves that ordinary floor and its residual value;
- demolishing a door or vault door removes wall plus premium with no refund and does not leave a wall;
- demolishing ignores items and floor-only tiles;
- demolishing preserves interior room zones while making an opened room invalid through enclosure loss;
- demolishing a rectangle with no structures is an atomic no-op with the exact rejection text;
- unsupported doors are still not automatically removed;
- selling an item from either desk footprint tile removes the whole item, refunds half and writes off half;
- selling a door reverts it to a wall, removes only the door premium and leaves floor/foundation/wall value intact;
- selling a vault door follows the same rule with the vault premium;
- selling a wall after selling its door removes only the wall value;
- selling a wall on a foundation leaves the foundation pad intact and unsold;
- floor-only and foundation-only tiles reject with `floor and foundation cannot be sold`;
- empty ground rejects with `tile has nothing sellable`;
- refund plus write-off equals removed book value for item, door, vault-door and wall sales;
- premises and equipment ledger balances still equal tile/item book-value sums after sequences of build, demolish, bulldoze and sell commands;
- quote results expose accurate `writeOff` and `removedItemCount` values, including the full count for partial bulldoze/item intersections, and quoting never mutates;
- bulldoze affected tiles include the full footprint of a partially intersected multi-tile item, not only the part inside the rectangle;
- layout revision increments and existing staff/customer reconciliation still work after removing occupied workstations or openings;
- multi-branch `branchId` resolution works for both new/redefined branch commands;
- save version 20 serialises/deserialises, malformed component states are rejected, and older save/replay versions are rejected;
- a replay containing build, demolish, bulldoze and sell commands reproduces the expected deterministic hash.

Open a draft PR after this checkpoint.

## Checkpoint B: screen

Use a logical `Remove` toolbar group containing, in the screenshot's order:

```text
Bulldoze
Demolish
Sell
```

Move `Demolish` out of the Build group and replace the Items-group `Remove` tool with this unified `Sell` tool. Keep construction tools in Build and placeable objects in Items. If the extra group causes a real 1280x720 toolbar overflow, make the smallest layout adjustment needed; otherwise do not restyle the toolbar.

Input mapping:

- Bulldoze drag rectangle → `build.bulldoze` for the normalised rectangle.
- Demolish drag rectangle → `build.demolish` for the normalised rectangle.
- Sell is strictly click-only: commit one `asset.sell` only when the press and release target the same tile. If the pointer moves to another tile before release, do not sell either tile and do not treat the drag as a rectangle selection. This tool-aware input handling is deliberate protection against accidental sales.

Preview and ghost requirements:

- Do not duplicate structure/item eligibility logic in the game package.
- For valid bulldoze/demolish/sell quotes, draw the ghost from `quote.affectedTiles` rather than geometrically assuming the whole drag rectangle is affected. In particular, demolish should highlight only actual structure tiles, and selling a desk should highlight its full footprint.
- For invalid quotes, it is acceptable to show the geometric target in red.
- Extend cursor preview formatting using the shared quote fields:
  - cost-bearing commands keep `Cost £X`;
  - a sale with both refund and write-off shows `Refund £X, write-off £Y`;
  - a no-refund destructive command shows `No refund, write-off £Y`;
  - refund-only behaviour remains `Refund £X` if write-off is zero;
  - when bulldozing one or more items, append honest count text such as `, destroys 2 items` (or the singular equivalent). Do not show this warning for demolish, because demolish preserves items.
- Prefer extracting this formatting into a pure tested helper rather than adding more untested inline formatting logic.

Add or update UI tests for:

- toolbar group contents/order;
- command mapping for bulldoze, demolish and sell;
- sell never becoming a rectangle command, and a moved sell drag committing no sale;
- quote-write-off preview text;
- exact affected-tile ghost selection for the three removal tools;
- command labels/status text no longer referring to generic item removal.

Browser verification at 1280x720 is required this time:

- the toolbar remains usable with the new Remove group;
- bulldoze/demolish ghosts visibly differ;
- demolish highlights walls only and leaves foundation/floor visibly intact after use;
- the preview shows no-refund write-off text for bulldoze/demolish and refund/write-off text for sell;
- the room popup remains usable after demolition-related invalidation.

## Checkpoint C: fixtures, stress, docs and finish

- Audit all remaining uses of old demolition/item removal semantics. Replace `item.remove` with `asset.sell`. Use `build.bulldoze` where full reset is intended and `build.demolish` where wall-only removal is intended. Preserve each test's purpose; do not simply delete inconvenient assertions.
- Update the explicit-foundations regression tests: full-reset cases should use bulldoze, while new demolish cases should assert that foundation/floor survive structure removal.
- Update `scripts/stress.ts` chaos mutations so they exercise all three tools: bulldoze, demolish and sell. Keep the mutation stream deterministic. Do not weaken invariant checks.
- `scripts/pace.ts` does not use removal tools directly, so pace output is expected to remain line-for-line identical unless you discover an indirect behavioural change. Capture the pre-change output before implementation, run the post-change output, and report/explain any difference.
- Update `docs/ARCHITECTURE.md` and `docs/DESIGN.md` with:
  - the bulldoze/demolish/sell table and exact meanings;
  - sale eligibility and door-then-wall behaviour;
  - no-refund write-off economics;
  - floor/foundation not being sellable;
  - command shapes and removal of `item.remove`;
  - `CommandQuote.writeOff`;
  - exact tile component validation;
  - save version 20;
  - input/toolbar behaviour.
- Update this brief's status checkboxes as work is completed.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- Default `pnpm stress` passes.
- CI is green.
- The PR is marked ready but not merged.
- The browser verification in Checkpoint B is actually performed, not only model-level verification.
- The PR description includes a summary, test plan, explicit note that there are no new dependencies, and an interface note covering:
  - `SAVE_VERSION` 20 with no migration;
  - new `build.bulldoze` and `asset.sell` command shapes;
  - changed `build.demolish` semantics;
  - removal of `item.remove`;
  - addition of `CommandQuote.writeOff` and `CommandQuote.removedItemCount`;
  - unchanged event shapes;
  - stricter exact tile-component save validation.

## Out of scope

- Confirmation dialogs, undo, construction crews, demolition labour time or labour cost.
- Selling floor, paving, foundation or roof material.
- Rectangle/multi-target selling.
- Automatically selling or salvaging items before bulldozing.
- A pad-only structural foundation-floor tool or smarter foundation expansion UI.
- Automatic removal of unsupported doors.
- Changing the 50% resale rate or introducing condition/age-based resale values.
- Roof rendering, weather effects or indoor/outdoor comfort effects.
- Multi-branch browser controls.

## Report back

Report the PR link, head commit, test counts, stress result, pace comparison, browser verification result, fixture/layout differences, exact interface changes, and anything that differs from this brief.
