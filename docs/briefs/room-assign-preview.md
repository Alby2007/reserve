# Room assignment area preview brief

Goal: when using a room tool, the ghost preview must show the actual tiles the command will affect — the whole enclosed area for `room.assign`, the connected zoned group for `room.clear` — instead of the single hovered tile shown today. Same QoL class as the foundation drag rectangle: the player can see exactly what they are about to create before committing.

Branch: `room-assign-preview` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. One small PR.

## Status checklist

- [x] Brief recorded on `room-assign-preview`.
- [x] Preview uses quote affected tiles for room assign/clear, with regression tests.
- [x] Browser behaviour verified and PR opened ready for review.

## The problem, precisely

Rooms are **not** drag-rectangle creations in the current model. `room.assign {x, y}` assigns every tile in the enclosed area containing the target tile; the drag rectangle is ignored entirely and only the press/release tile matters. `room.clear {x, y}` clears the connected same-type zoned group containing the tile. Both are documented model facts (`docs/ARCHITECTURE.md`), not bugs.

But the preview lies by omission: `positionsForCommand` returns the single target tile for both commands, so hovering or dragging with a room tool highlights one tile even though committing will zone (or clear) an entire area. Foundations, floors, demolition and bulldoze all preview their true footprint; rooms are the odd tool out.

The good news: no sim work is needed. `quoteCommand` already computes the exact affected tiles — `freeRoomPlan` fills `quote.affectedTiles` with every tile the assignment or clearing will mutate. The game package simply never uses them for these two command types.

## Agreed behaviour

While hovering or dragging with a room assign tool (`room-banking-hall`, `room-vault`, `room-office`):

- when the target tile lies inside an enclosed area, ghost-highlight **every tile of that enclosed area** in the valid/green style — exactly the tiles the commit will zone;
- when it does not, keep the current behaviour: the single target tile in the invalid/red style with the existing rejection reason text (for example `tile is not inside an enclosed area`).

While hovering or dragging with the room clear tool:

- when the target tile is zoned, ghost-highlight the whole connected same-type zoned group that would be cleared, in the valid style;
- when it is not zoned, keep the single-tile invalid preview with the existing reason.

During a drag the ghost follows the release tile, re-highlighting whatever enclosure or group lies under the cursor — this is correct and honest, since only the release tile determines the command. Do not add any drag-rectangle rendering for room tools: the rectangle means nothing in this model and drawing it would mislead.

Reassigning an already-zoned enclosure to a different room type previews exactly the same way (the whole enclosure green), since that is what the command will rezone.

## Implementation guidance

- UI-only change in `packages/game`. Do not change command shapes, quote shapes, event shapes, simulation rules, room rules, `SAVE_VERSION`, or dependencies.
- Extend the existing pattern in `showCommandPreview`: removal commands already use `quote.affectedTiles` when the quote is ok. Room assign/clear should use the same source. Do not re-derive enclosures or zoned groups in the game package — the quote is the single source of truth.
- Prefer extracting a small pure helper (for example `ghostPositionsForPreview(command, quote)`) into a testable module such as `buildCommands.ts`, covering the removal-command and room-command cases plus the `positionsForCommand` fallback, rather than growing the inline conditional. Follow existing code style either way.
- Check how large enclosures render through `renderer.drawGhost` — foundation drags already ghost large rectangles, so no performance concern is expected, but verify in the browser pass rather than assuming.
- `ghostFacingForCommand` is unaffected; room commands have no facing.

Add or update UI tests so:

- an ok `room.assign` quote ghosts the quote's affected tiles rather than the single target tile;
- an ok `room.clear` quote ghosts the quote's affected tiles;
- a rejected room quote (not enclosed / not zoned) still ghosts the single target tile in the invalid style with its reason text;
- non-room, non-removal commands still use `positionsForCommand`;
- removal commands are unaffected.

## Browser verification

In a real 1280x720 browser session:

1. Build a walled enclosure with a door on a foundation, select a room assign tool, and hover inside: the **entire interior** ghosts green, not one tile. Capture it.
2. Hover outside any enclosure: single red tile with the not-enclosed reason. Capture it.
3. Assign the room, then hover the clear tool inside it: the whole zoned room ghosts. Capture it.
4. Drag slowly from inside the enclosure to outside it and confirm the highlight tracks the enclosure under the cursor, flipping to the red single tile as it leaves — capture at least the inside state mid-drag.
5. Regression: foundation and wall drag previews unchanged (rectangle ghosts still correct).

## Honest-report clause

This milestone deliberately does **not** change the room creation model: assignment remains enclosure-based and the drag rectangle remains meaningless for room tools. If in-game use suggests players expect PA-style rectangle-drag room assignment, that is a separate sim-level milestone — note the observation in the PR, do not implement it here.

Report anything that surprises you, especially enclosure shapes that preview awkwardly (donut shapes, multi-tile-wide walls, enclosures larger than the screen).
