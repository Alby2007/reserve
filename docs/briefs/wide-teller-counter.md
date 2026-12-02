# Wide teller counter brief

Goal: make the teller counter a two-tile item like the office desk, so the OakDesk fancy-desk artwork renders at its natural scale instead of squashed into 1x1. **This is a simulation behaviour change** — the first in several milestones — and the PR must say so explicitly per the interface rules.

Branch: `wide-teller-counter`, stacked on the unmerged `item-sprite-art` branch (PR #35) — do not merge or close that PR; this work continues from it. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `wide-teller-counter`.
- [x] `itemTiles` footprint covers teller counters in all four facings.
- [x] Chair valid behind either half of the counter; hover text consistent.
- [x] Counter art renders footprint-sized at natural scale.
- [ ] Tests updated plus regression tests; stress/pace rerun; browser verification complete; PR opened.

## Established facts (verified by investigation — do not re-derive)

- **The footprint is central and generic**: `itemTiles` in `packages/sim/src/world.ts` special-cases only `desk` — two tiles, extending +1x when facing north/south and +1y otherwise. Every consumer derives footprints from it generically: placement collision (`commands.ts` several sites), movement blocking (`movement.ts`), sell/remove (`commands.ts`), serialization validation (`serialization.ts`), and the game's placement ghost (`buildCommands.ts`). No per-consumer changes should be needed for those.
- **The interaction model is anchor-based and stays that way** (`customers.ts`/`staff.ts`): customer interaction tile = anchor + facing offset, staff/chair tile = anchor − facing offset, queue tiles extend forward from the customer tile. The desk works identically — its second tile is pure furniture. **This model does not change**: one counter remains one workstation serving one customer; do not extend customer interaction to both front tiles.
- The OakDesk frames are exactly 2x1 tiles (south/north 128x64) and 1x2 tiles (west 64x128, east mirrored) — at the correct footprint the sprite fits naturally with no scaling distortion.
- Items serialize as type/x/y/facing; footprints re-derive on load. No save-format change.

## Required changes

### 1. Sim: the footprint

- Extend `itemTiles` so `teller-counter` follows the same two-tile rule as `desk`: facing north/south extends +1x (anchor is the west tile), facing east/west extends +1y (anchor is the north tile).
- Behavioural consequences follow automatically — placement collision on both tiles, movement blocking both tiles, sell/remove covering both tiles, ghost preview showing both tiles. Verify each rather than assuming.

### 2. Sim: chair valid behind either half

- In the usability derivation (`staff.ts`), the chair requirement currently demands a chair exactly behind the anchor. Extend it: a chair behind **either** footprint tile satisfies the requirement. The teller stands at the chair wherever it is — existing positioning logic should already handle this, verify rather than assume.
- Reachability checks must apply to the actual chair tile.
- `counterStatus` hover text must stay consistent with the derivation — when no chair exists behind either half the reason stays 'no chair behind the counter'; do not let the hover and the derivation diverge.
- One chair still serves one workstation; the chair-claim logic is unchanged in spirit.

### 3. Rendering

- The teller counter art path drops the 1x1 squash: size the sprite to the footprint exactly as the desk art does — 2 tiles wide x 1 tall facing north/south, 1x2 facing east/west. The OakDesk frames fit pixel-perfectly.
- Carved front edge continues to face the customer side; the facing-to-frame mapping is unchanged.
- The procedural brown-box fallback rendering must also become footprint-aware (it currently draws within a single tile) so art-off rendering covers the same two tiles — simple rectangles are fine, matching the existing flat style.

### 4. Explicitly unchanged

- Customer interaction stays anchor-front; queues unchanged.
- Counter cost unchanged (£2,000).
- **`SAVE_VERSION` stays 20 — user decision**: old saves load even though counters placed adjacently in them may now overlap. This is deliberate; note it in the PR description. Do not add migration logic.
- The office desk item is untouched.
- No command, event or quote shape changes. `itemTiles` output for teller counters changes behaviourally — declare this in the PR description as the sim interface impact it is.

### 5. Tests

- Existing tests assume the 1x1 counter footprint in many places (placement, usability, banking-hall requirements, opening flow, movement). Update them honestly — never weaken an assertion just to pass; where a test's geometry must change, keep its intent.
- New regression tests: footprint tiles per facing; placement collision on both halves; chair-behind-either-half usability including the negative case; serialization round-trip with a rotated counter.

## Verification

- `pnpm check` and `pnpm build` green.
- **Stress/pace rerun is required** — this is a sim behaviour change: run the documented stress/pace harness and report the comparison. Watch for movement/queue timing shifts from the changed blocking geometry.
- Real browser/Puppeteer session at 1280x720 with art enabled:
  1. place counters facing all four directions — the sprite must fill both footprint tiles at natural scale, ornate detail clearly readable, carved edge toward the customer side;
  2. a row of adjacent counters in a banking hall — no overlap, reads as a continuous counter run;
  3. usability end-to-end: chair behind the anchor half works; chair behind the extension half works; no chair fails with the correct hover reason; a working counter with hired teller ticks the opening checklist;
  4. placement collision: the second counter in a row must place adjacent without overlapping, and placing onto an occupied extension tile is rejected;
  5. art-off regression: fallback covers both tiles;
  6. sell-drag over a counter removes it whole.

## Done when

- `pnpm check` passes; `pnpm build` passes; CI green; PR opened, ready and unmerged.
- PR description declares the sim behaviour change (`itemTiles` footprint for teller counters) and the deliberate SAVE_VERSION-20 overlap decision.
- `docs/ARCHITECTURE.md` and any design docs updated for the two-tile counter.
- No dependencies added.

## Out of scope

- Customer interaction centring or dual-front-tile interaction.
- Counter pricing changes.
- Chair sprite artwork.
- Office desk sprite rotation-fix (still).

## Report back

Report commits, test results including the stress/pace comparison, browser evidence with screenshots for each numbered check, how the chair-either-half logic landed in the derivation, any tests that needed geometry changes and why, and any deviations.
