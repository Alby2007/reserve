# Door orientation art brief

Goal: fix door leaf artwork so doors in vertical wall lines render with the purpose-drawn vertical leaf sprites the art sheet actually ships, instead of a rotated flat slab. Pure rendering change — no simulation impact.

Branch: `door-orientation-art` from current `main`. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `door-orientation-art`.
- [x] Vertical doors use the purpose-drawn vertical leaf frame; horizontal doors verified against the sheet's own frame layout.
- [x] Browser verification at multiple zoom levels in both orientations complete.
- [x] Documentation corrected; `pnpm check`/`pnpm build` green; PR opened.

## Diagnosis (established by investigation — do not re-litigate)

- The orientation **detection** in `worldRenderer.ts` (`doorOrientation`) is correct and verified live: east/west wall neighbours mean a horizontal wall line, otherwise vertical. It must not change.
- The wrongness is the **artwork provenance** in `buildDoorArt` (`artState.ts`): vertical doors currently render the front-on flat leaf rotated 90 degrees, producing a featureless plank. No rotation of that sprite can look right — it carries no thickness or projection.
- PA's spritebank entry `Door x 16 y 0 w 2 h 2 RotateType 6` (32px units) uses RotateType 6, which the modding documentation defines as a five-frame family laid out in a row: south, north, west, east facing frames with sprite-width gaps between them, then the toolbar sprite directly alongside east. **The registered coordinates point at the toolbar frame**, not the south frame.
- Extracting row y0–1 of `objects.png` (source pixels, 64x64 per 2x2-cell block) and mapping backwards from the registered toolbar frame at x512 (cells x16–17):
  - x0–1: a paneled front-on wooden door face (precedes the family; likely a construction or blueprint frame);
  - **x2–3: a purpose-drawn thin vertical door leaf with handle plates — the south frame**;
  - x4–5: diagonal leaf (gap frame — door swing/opening artwork);
  - x6–7: flat horizontal leaf — the north frame;
  - x8–9: diagonal leaf (gap);
  - **x10–11: a second purpose-drawn vertical leaf with mirrored hardware — the west frame**;
  - x12–13: diagonal leaf (gap);
  - x14–15: flat horizontal leaf — the east frame (visually identical to north);
  - x16–17: diagonal leaf — the registered toolbar frame.
- The horizontal artwork the game already uses (the unregistered block at x448, cells 14–15) is in fact PA's east frame — correct for horizontal wall lines. The vertical frames simply need extracting the same way.
- Other PA door types follow the same pattern (RotateType 1: contiguous south/north/west frames, east mirrored), confirming purpose-drawn orientation frames are the norm — but they are out of scope here.

## Required changes

### 1. Use the purpose-drawn frames, no rotation

- **Vertical** doors must render one of the purpose-drawn vertical leaf frames (x2–3 south or x10–11 west — source pixels x64 and x320 respectively, y0, 64x64). Choose by direct visual comparison against Prison Architect: handle plate placement and shading must match what PA shows for a door in a vertical wall. State the choice and the reason in the report.
- **Horizontal** doors should continue using the flat horizontal leaf — but verify against the sheet whether x6–7 and x14–15 are pixel-identical duplicates or subtle variants, and use whichever matches PA's horizontal-wall doors. Report what was found.
- No rotation of the flat sprite for either orientation. If `rotatedLeaf` becomes dead code as a result, remove it; if rotation machinery is still used elsewhere, leave it intact.
- The paneled front-on frame at x0–1 is evidence for the comparison, not a requirement — do not use it unless visual comparison against PA proves it is the correct artwork for some orientation (if so, explain).
- Reading unregistered frame blocks is already the established pattern in this code (the current flat leaf is unregistered); centralise the block extraction so the vertical frame is one clearly-named constant, not scattered magic numbers.

### 2. Keep everything else intact

- `doorOrientation` detection logic: unchanged.
- Graceful degradation: if the door frames are missing or outside the sheet, the existing warn-and-draw-flat fallback must keep working.
- Vault doors: unchanged (procedural flat graphics, no art sprites).
- The doorway floor underneath: unchanged.
- The stale comment above `buildDoorArt` — which documents a ±45-degree diagonal-rotation design the code never actually followed — must be rewritten to describe the frame-extraction reality.
- `.artifacts` content is diagnostic only — do not commit it.

## Verification

Real browser/Puppeteer session at 1280x720 with art enabled:

1. build a horizontal wall run with a door mid-run and a vertical wall run with a door mid-run; screenshot both at default zoom and zoomed in — the vertical door must read as a thin leaf with visible handle plates lying flush in the wall line, matching PA's appearance;
2. build two stacked vertical doors and a door in a horizontal run adjacent to a corner junction — orientation must remain correct and the artwork consistent;
3. direct comparison against Prison Architect for both orientations (use the PA screenshot in the conversation or a live PA instance): leaf thickness, hardware side, shading;
4. regression: doors still render with art disabled (flat colour fallback), no console warnings about missing door sprites when the art pack is present;
5. check the vertical leaf at high zoom for correct centring within the tile — the leaf is much thinner than the tile and must sit flush in the wall line, not drifted to one side.

Unit-test what is testable (frame extraction constants or parsing if extended); the core of this milestone is visual and must be evidenced with screenshots.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI green and PR opened, ready and unmerged.
- `docs/ARCHITECTURE.md` updated to describe the door frame-extraction pipeline accurately, including the RotateType 6 layout.
- No dependencies added.
- `SAVE_VERSION` remains 20; no simulation, command, quote, event or save-format changes.
- Stress/pace not rerun — rendering-only change.

## Out of scope

- Vault door artwork.
- Door open/close animation or the diagonal swing frames.
- Other door types' sprites (jail door, staff door families) — Reserve has one door type.
- Orientation detection changes, including junction heuristics.
- Any other sprite or material work.

## Report back

Report commits, test results, browser evidence with screenshots for each numbered check, which vertical frame was chosen and why, whether x6–7/x14–15 are duplicates, and any deviations.
