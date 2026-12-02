# Item sprite art brief

Goal: give the vault door, teller counter and filing cabinet purpose-drawn Prison Architect sprites, applying the lesson of the door-orientation milestone: use the directional frame families the sheet ships, never procedural rotation of a single frame. Pure rendering change — no simulation impact.

Branch: `item-sprite-art` from current `main`. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `item-sprite-art`.
- [x] Vault door renders the solitary door frames in both orientations.
- [x] Teller counter renders the fancy desk frames in all four facings.
- [x] Filing cabinet renders its frame family in all four facings.
- [ ] Browser verification complete; documentation corrected; `pnpm check`/`pnpm build` green; PR opened.

## Established facts (verified by investigation — do not re-derive)

All frames below are in `objects.png` in 32px spritebank units; one tile is 64x64 source pixels. PA sprite frames are unregistered — the spritebank registers only one frame per family and the rest sit adjacent, exactly as the wooden door family did.

### Vault door — SolitaryDoor family (`x 2 y 2 w 2 h 2 RotateType 11`)

- RotateType 11 is undocumented, but empirical extraction shows the family pattern matches the other doors:
  - **x2–3 y2–3: flat front-on riveted metal door face** (registered frame) — hatch slot, keyhole plate — the horizontal-wall leaf, exactly analogous to the wooden door's flat horizontal frames;
  - **x4–5 y2–3: thin vertical edge-on metal leaf** — the vertical-wall leaf, same proportions and position-in-family as the wooden door's vertical leaf.
- The same x4–5 vertical-leaf position holds in the jail door row directly below (y4–5), confirming the pattern is structural, not coincidence.
- Reserve's `doorOrientation` detection already treats vault doors as wall connections and applies to any wall structure tile — reuse it unchanged.
- Vault doors currently render procedurally (purple tile, dark inner rect, gold bar) and there is no art path for them at all — the door overlay pipeline only covers `door` tiles. That procedural rendering becomes the fallback when art is unavailable.

### Teller counter — FancyDesk object, OakDesk sprite (`x 26 y 62 w 4 h 2 RotateType 1`)

- PA's `FancyDesk` object (materials_dlc.txt) uses sprite `OakDesk`. RotateType 1 means three contiguous purpose-drawn frames in the row — south, north, west — with east auto-mirrored from west. Verified visually:
  - **south x26–29 y62–63** (128x64px): ornate executive desk, carved front edge, leather writing pad, book/papers on the right;
  - **north x30–33 y62–63**: purpose-drawn north variant, hardware mirrored;
  - **west x34–35 y60–63**: reversed dimensions (64x128px) per the RotateType 1 rule — bottom-aligned in the row, which is why it starts two rows higher;
  - east does not exist on the sheet — mirror the west frame horizontally.
- **The user has chosen the teller counter for this sprite** — not the office desk item. The teller counter is a 1x1-footprint item and currently renders procedurally (brown box with a yellow facing arrow); there is no item art path for it at all.
- The OakDesk frames are 2 tiles wide — fitting them into a 1x1 footprint requires scaling. Fit-to-footprint (stretching the frame to the tile rect, as the existing desk art already does) is the expected approach, but the honest-report clause applies: if the squashed proportions read badly in-game, say so with comparative screenshots rather than shipping a poor result.
- Facing mapping matters: the counter's facing points at the customer side. The ornate carved edge of the desk must face the customer — verify which PA frame orientation achieves that and state the mapping in the report.

### Filing cabinet — FilingCabinet family (`x 10 y 41 w 2 h 3 RotateType 3`)

- RotateType 3: contiguous south, north, west frames with **the same** dimensions (unlike RotateType 1), east auto-mirrored. Verified visually:
  - **south x10–11 y41–43** (64x96px): green cabinet face-on, white drawer handles;
  - **north x12–13 y41–43**: purpose-drawn rear view, no handles visible;
  - **west x14–15 y41–43**: side variant;
  - east: mirror west horizontally.
- The frames are 96px tall for a 1x1 item — the existing item renderer already bottom-aligns art textures and lets them overflow upward (`itemArt.filingCabinet` path), which matches PA's tall-object projection.
- The current implementation extracts only the registered south frame as a single facing-independent texture. That is the pre-door-fix pattern — replace it with the full per-facing family.

## Required changes

### 1. Generalise frame extraction

- `doorFrameRect` handles the RotateType 6 backwards-gapped layout. The RotateType 1/3 families are contiguous forward layouts with different per-orientation dimensions. Add whatever clean extraction is needed — named constants, no scattered magic numbers — without disturbing the working door extraction. Do not overengineer a general RotateType framework; three concrete families are enough.
- Add a horizontal-mirror texture helper for east frames. `quarterTurned` exists and may stay for any legitimate current use, but **no orientation may be produced by rotating a frame** — only mirroring for east, matching what PA itself does.

### 2. Vault door art

- Extend the door overlay pipeline (or add a parallel one) so `vault-door` tiles render the solitary frames using the same `doorOrientation` detection: horizontal → flat riveted face, vertical → thin vertical leaf.
- Verify visually whether any centring is needed for the thin vertical leaf within the tile, as with the wooden door.
- Procedural purple rendering remains the no-art fallback. The doorway floor treatment is unchanged.

### 3. Teller counter art

- New per-facing art path for `teller-counter` using the OakDesk family: south/north/west extracted frames, east mirrored.
- Sprite scaled to the 1x1 tile footprint; verify in-game that the proportions read acceptably, including **counters in a row** (the normal banking-hall arrangement) — adjacent frames must not overlap or z-fight.
- Correct facing orientation: ornate carved edge toward the customer side.
- The procedural brown box + yellow arrow remains the no-art fallback. Note the yellow facing arrow is part of the fallback only — the real sprite shows facing through its artwork and must not get an arrow drawn on top.

### 4. Filing cabinet art

- Replace the single-texture path with per-facing frames as established above, keeping the bottom-aligned upward-overflow rendering.
- east mirrored from west.

### 5. Guards

- Orientation detection, item footprints, interaction logic: unchanged. `doorOrientation` must not change.
- Everything degrades gracefully exactly as now when the art pack is absent — one warning, flat/procedural fallback.
- `.artifacts` content is diagnostic only — do not commit it.
- The office `desk` item is **out of scope**: it keeps its current OfficeDesk sprite and quarter-turn rendering even though that rendering has the same rotate-instead-of-frames flaw. Do not fix it here.

## Verification

Real browser/Puppeteer session at 1280x720 with art enabled:

1. build vault walls with a vault door in both a horizontal and a vertical run; screenshot both at default zoom and zoomed in — the vertical vault door must read as a thin riveted metal leaf flush in the wall line, the horizontal as the flat riveted face;
2. place teller counters facing all four directions, including two side by side in a row; screenshot zoomed in — carved edge toward the customer side in every facing, no overlap in the row;
3. place filing cabinets facing all four directions; screenshot — handles visible only where the purpose-drawn frames show them (south frame face-on), correct upward overflow;
4. regression: normal wooden doors unchanged, art-disabled fallback correct for all three (purple vault door, brown counter, procedural cabinet), no console warnings when the art pack is present;
5. direct visual comparison of the vault door against PA if feasible.

Unit-test what is testable (frame extraction math, mirroring helper); the visual core must be evidenced with screenshots.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI green and PR opened, ready and unmerged.
- `docs/ARCHITECTURE.md` updated — the RotateType 1/3 contiguous layout and mirroring rule documented alongside the existing RotateType 6 documentation.
- No dependencies added.
- `SAVE_VERSION` remains 20; no simulation, command, quote, event or save-format changes.
- Stress/pace not rerun — rendering-only change.

## Out of scope

- The office desk item's sprite or rotation handling.
- Chair, safe or any other item artwork.
- Door open/close animation or swing frames.
- Any simulation or interaction changes.

## Report back

Report commits, test results, browser evidence with screenshots for each numbered check, the counter facing mapping chosen and why, whether the 1x1 counter scaling reads acceptably (with comparative evidence if marginal), anything learned about RotateType 11 worth documenting, and any deviations.
