# Vault door slide direction brief

Goal: a vault door in a horizontal wall line slides toward its lock. It should slide toward its hinges, which means west instead of east. Cosmetic only, no sim changes.

Branch: `vault-door-slide-direction`. One PR.

## Status checklist

- [x] Horizontal vault doors slide west, opening and closing.
- [x] Art-off fallback matches.
- [x] Tests updated, `pnpm check` green.

## Root cause (already checked)

`doorSlideDirection` in `packages/game/src/doorOpenness.ts` takes only the orientation, so both door types share one rule: east for horizontal, north for vertical. That suits the wooden door, whose horizontal frame has its handle on the west. The `SolitaryDoor` horizontal frame used for vault doors has its keyhole on the east, so the same rule moves it lock first.

## Required behaviour

| Door   | Wall line  | Slides             |
| ------ | ---------- | ------------------ |
| Vault  | horizontal | **west** (changed) |
| Vault  | vertical   | north (unchanged)  |
| Wooden | horizontal | east (unchanged)   |
| Wooden | vertical   | north (unchanged)  |

The vertical vault frame is edge-on with no visible lock, so leave it alone.

## Implementation notes

- Make the direction depend on door type as well as orientation, in the pure helpers (`doorSlideDirection` / `doorSlideOffsetPx`), not as a sign flip in the renderer.
- `worldRenderer.ts` calls `doorSlideOffsetPx` twice (art path and flat fallback). Both must pass the door type.
- Update the comments in both files that say all doors slide east on horizontal lines.
- Do not mirror or swap the sprite. Timing, interpolation and `vaultDoorSlideProgress` stay as they are.
- No layering rework. In art-off mode a westward leaf will draw over the neighbouring wall, as northward leaves already do. That is acceptable.

## Verification

- Extend `tests/doorOpenness.test.ts` to cover all four rows of the table, plus a partial-progress case for the westward slide.
- In the browser, watch a horizontal vault door during a teller cash trip: it opens westward and closes back eastward. Check art on and art off. If the local art is not available to you, say so in the PR.
- `pnpm check` green.
