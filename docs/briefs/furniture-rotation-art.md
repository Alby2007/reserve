# Furniture rotation art brief

Goal: make chairs and office desks use their purpose-drawn directional frame families, so rotation is visibly correct — completing the frame-extraction pattern across every rotating item. Pure rendering change — no simulation impact.

Branch: `furniture-rotation-art` from current `main`. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `furniture-rotation-art`.
- [x] Chair renders per-facing frames in all four facings.
- [x] Office desk renders per-facing frames in all four facings; procedural rotation removed.
- [x] Browser verification complete; `pnpm check`/`pnpm build` green; PR opened.

## Diagnosis (established by investigation — do not re-litigate)

Both items are RotateType 1 families in `objects.png` — contiguous south/north/west frames, east auto-mirrored — and both are currently mishandled in the two ways this project has already catalogued:

- **Chair** (`OfficeChair x 0 y 40 w 2 h 2 RotateType 1`): extracted as a single texture with no facing handling at all — rotating a chair changes nothing visually. Frames verified visually: **south x0–1 y40–41** (chair back view, 64x64px), **north x2–3 y40–41** (front view), **west x4–5 y40–41** (side profile). Square frames, no dimension reversal. East: mirror west.
- **Office desk** (`OfficeDesk x 0 y 42 w 4 h 2 RotateType 1`): only the registered south frame is extracted and the other facings are produced by `quarterTurned` procedural rotation — the exact anti-pattern the door milestone eliminated. The real frames exist, verified visually in the same family layout as OakDesk: **south x0–3 y42–43** (128x64px), **north x4–7 y42–43** (purpose-drawn — monitor, papers and coffee genuinely rearranged, not a rotation), **west x8–9 y40–43** (reversed dimensions 64x128, bottom-aligned, spilling two rows up exactly like the OakDesk west frame). East: mirror west.

## Required changes

### 1. Extract the families properly

- New named constants `OFFICE_CHAIR_FRAMES` and `OFFICE_DESK_FRAMES` alongside the existing `TELLER_COUNTER_FRAMES`/`FILING_CABINET_FRAMES`, same `FrameSpec` style, comments documenting spritebank provenance.
- Build both with the existing `facingFrames` helper (south/north/west extracted, east mirrored). Do not rotate anything.
- `ItemArt.chair` becomes `Readonly<Record<ItemFacing, Texture>> | null` like the others; the desk's record is produced by `facingFrames` instead of `deskByFacing`.
- **`quarterTurned` and `deskByFacing` become dead** — remove them. Verify no other consumer exists first; if one does, report it rather than keeping dead code.

### 2. Renderer lookup

- The chair path in `redrawItems` currently uses the generic single-texture branch; give it the per-facing lookup exactly as the filing cabinet does. Chair frames are square 64x64 — they fit the tile with no overflow, same as today.
- The desk path already reads `deskArt[item.facing]` and sizes by footprint — it should need no structural change, but verify the west/east frames (portrait aspect) render correctly sized rather than distorted.

### 3. Correctness of orientation

- The facing-to-frame mapping is direct (facing → same-named frame), consistent with the counter/cabinet milestones. Verify visually that the chair's backrest and the desk's detail arrangement match what PA shows for each facing — particularly that an east-facing chair reads as the mirrored profile, not a copy of west.
- Procedural fallbacks (blue circle chair, brown desk rectangles) remain unchanged for art-off.

## Verification

Real browser/Puppeteer session at 1280x720 with art enabled, inside a foundation:

1. place chairs facing all four directions; zoomed screenshot — four visibly distinct orientations: back view, front view, and mirrored profiles; the chair visibly changes when rotating with R before placement;
2. place desks facing all four directions; zoomed screenshot — the north-facing desk must show genuinely rearranged detail (monitor/papers in different positions), not a rotated copy of south; east/west read as portrait desks with correct proportions;
3. regression: counters, filing cabinets, doors unchanged; art-off fallbacks unchanged; no console warnings when the art pack is present.

Unit-test the frame constants and the east-mirroring invariant exactly as the existing `itemSpriteArt.test.ts` does.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI green and PR opened, ready and unmerged.
- `docs/ARCHITECTURE.md` updated if the frame-family documentation needs it.
- No dependencies added.
- `SAVE_VERSION` remains 20; no simulation, command, quote, event or save-format changes.
- Stress/pace not rerun — rendering-only change.

## Out of scope

- Chair or desk sprite **choices** (e.g. switching the chair to LeatherChair/SwivelChair) — this milestone is rotation correctness only.
- Safe artwork, vault contents, any other item.
- People/staff sprites and seating animations.

## Report back

Report commits, test results, browser evidence with screenshots for each numbered check, confirmation that `quarterTurned`/`deskByFacing` are fully removed (or what still uses them), and any deviations.
