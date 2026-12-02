# High Street decorative road brief

Goal: render PA's standard 7-tile road as a decorative vertical strip off the west side of the High Street plot — pure visual scenery, no simulation impact.

Branch: `high-street-road` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. One focused PR.

## Status checklist

- [x] Brief recorded on `high-street-road`.
- [x] Road art extraction and renderer implementation with tests where testable.
- [x] Browser behaviour verified against the PA reference and PR opened ready for review.

## Agreed design (user decisions, already made)

- **Placement**: the road occupies the 7 tile-columns immediately west of the High Street plot boundary — tile x positions −7 through −1 in plot space, flush against the plot edge. It does not eat into the player's land: the plot grid, its dimensions and everything buildable are completely unchanged.
- **Vertical extent**: at least the full plot height, extending generously beyond the north and south ends (a dozen tiles or so each way) so the camera margin never reveals abrupt road endings while panning. Uninterrupted — no crossings, no entrance features.
- **Surroundings**: void/blackness west of the road, exactly as the user's mockup shows — no extra terrain strips anywhere. The east pavement column is flush against the plot boundary.
- **High Street plot only.** Edge of town gets no road. If both plots ever need roads that is a future decision, not this milestone.
- **Decorative only**: no gameplay interaction of any kind. Movement, spawning, pathing, zoning, camera logic and the simulation are untouched.

## The road, as PA builds it (investigated and verified)

Seven tiles wide, west to east, vertically tiling (reference: PA gameplay screenshot analysis and tileset examination):

1. concrete pavement, kerb edge facing the road (east side of the tile);
2. asphalt with the solid white edge line on its west edge;
3. plain asphalt;
4. asphalt carrying the dashed white centreline — the dashes tile vertically down the road's length;
5. plain asphalt;
6. asphalt with the solid white edge line on its east edge;
7. concrete pavement, kerb edge facing the road (west side of the tile).

The result reads as two lanes separated by the dashed centreline, white edge lines where asphalt meets pavement, and kerbed concrete pavements on both sides.

**The pieces are in `tilesetpadded.png`** (padded cells: 72px stride, 4px padding, 64px art — the existing `tilesetCellSource` machinery applies directly):

- concrete pavement family around cells (10–14, 6–7), including kerb-edge variants;
- asphalt family around cells (15–19, 6–7): plain asphalt, the white-edge-line pieces, and the dashed-centreline piece.

The exact cell assignment is the implementer's job to pin down visually — the ranges above are investigation guidance, not gospel. Document final coordinates with spritebank-style provenance comments as in previous art milestones. Mirroring a piece horizontally is acceptable where only one edge orientation exists on the sheet (consistent with the project's east-frame mirroring rule); arbitrary rotation is not — these pieces are already oriented for a vertical road.

## Implementation guidance

- **Renderer-only.** No sim changes of any kind: no grid changes, no command/quote/event shapes, no save version, no serialization. Nothing in `packages/sim` should change. Declare this explicitly in the PR.
- Follow the existing art pipeline: extract the needed cells as textures at load time alongside the other tileset extraction, wire them through the art state, and render the strip in world space at negative x before/under the plot tiles. The road pieces are opaque full tiles, so no terrain needs drawing underneath.
- The camera already permits panning beyond the plot edge — verify rather than assume, and adjust nothing unless the road is unreachable in the pan range.
- **Art-off fallback**: consistent with everything else in the game, the road needs a procedural fallback — flat dark asphalt strip, lighter pavement edge columns, simple painted dashes. Same geometry either way.
- Vary the asphalt/plain concrete tiling texture across rows if the sheet offers multiple plain variants, the way ground floors scatter — PA's road is not a single repeated tile — but keep the edge-line and centreline columns consistent.
- Tests: pin whatever is pure and pinnable (cell coordinates, column-composition logic, the west-to-east ordering) following the existing art-test patterns. The visual assembly itself is verified in the browser.

## Browser verification

In a real 1280x720 browser session, art on:

1. Buy the **High Street** plot: the road is visible off the west edge, flush against the plot — capture it at default zoom.
2. Zoom in close and verify the composition reads correctly: kerbed concrete pavements, white edge lines, dashed centreline, two lanes — capture alongside the PA reference look.
3. Pan north and south within the camera margin: no abrupt road endings visible.
4. Buy the **Edge of town** plot in a fresh session: no road anywhere.
5. Art disabled: the procedural fallback renders the same geometry legibly.
6. Regression sweep: nothing else about either plot changed — ground textures, building, hover previews all normal.

## Honest-report clause

If any piece doesn't tile cleanly at the available resolution (dash spacing looks wrong, kerb edges ambiguous, seams visible), report it with comparative screenshots rather than silently shipping a road that doesn't read as PA's. If the tileset turns out to contain better-suited pieces than the ranges given here, use them and document the correction in the PR.
