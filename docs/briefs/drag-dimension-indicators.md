# Drag dimension indicators brief

Goal: PA-style width/height indicators while dragging out build rectangles and wall lines, so players can size constructions precisely without counting tiles. Pure UI affordance — no sim changes.

Branch: `drag-dimension-indicators` (brief already recorded here). One focused PR.

## Status checklist

- [x] Brief recorded on `drag-dimension-indicators`.
- [x] Dimension indicators implemented for rectangle and wall drags.
- [x] Browser verification with captures.

## The PA reference (user-supplied screenshot)

While dragging a foundation in PA, measurement labels appear **centred on each edge of the drag rectangle, outside the rectangle** — the width along the top and bottom edges, the height along the left and right edges — plus the cursor tooltip carries the dimensions. The labels are world-anchored: they measure the rectangle itself, so they pan and zoom with it.

## Agreed scope and design

- **Rectangle drags** (foundation, flooring, demolition/sell rectangles — everything that drags out a rectangle): show the tile-count length centred on each of the four edges, positioned just outside the rectangle so they never obscure the ghost tiles. Width on top/bottom, height on left/right, matching PA. Implement in the shared drag-preview path so every rectangle tool benefits uniformly — do not special-case per tool.
- **Wall/wall-like line drags**: show the line length as a single label near the midpoint of the drag line, offset perpendicular so it does not sit on top of the ghosted wall tiles.
- **Units**: plain tile counts — the game has no metre fiction in the UI today, so do not invent one; a bare number per edge is honest. (The cursor tooltip already carries cost/reason text and stays exactly as-is.)
- **Live updates**: labels update every frame as the drag rectangle changes, and must track pan/zoom correctly while dragging (the camera can move mid-drag via edge pan or keyboard panning).
- **Legibility**: small badge/plate behind each label or a font treatment that stays readable over bright pavement, dark asphalt, foundations and void alike — test visually over at least the dirt ground and the road. Keep the visual treatment consistent with the existing HUD/cursor tooltip styling.
- **Edge cases**: a 1×1 drag and single-cell hovers should not clutter — suppress or degrade gracefully at the implementer's judgment, honestly reported. Item placement (non-drag) gets no labels.
- Art on and art off both work — the labels are UI chrome, not tile art, so they render identically in both modes.

## Verification

- Unit tests for any pure geometry/positioning logic (edge-midpoint placement, label text derivation) following the established pattern of testing pure preview helpers.
- Browser evidence (real session): captures mid-drag of a foundation rectangle showing all four edge labels at multiple sizes (including a large rectangle where labels are far apart and a 1-wide strip); a wall line drag showing the length label; labels tracking correctly during a pan/zoom mid-drag; art-off mode.
- `pnpm check` green. No sim, command, quote, save or dependency changes expected — if any sneak in, flag them explicitly in the PR.
