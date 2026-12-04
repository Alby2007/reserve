# Safe sprite brief

Goal: replace the current safe sprite with the proper PA vault locker sprite the user located in the objects atlas. Small art-only milestone — do this after the teller-cash-logistics PR lands; branch fresh off whatever `main` is then.

Branch: `safe-sprite` (brief already recorded here). One focused PR.

## Status checklist

- [x] Safe renders with the new sprite in-game.
- [x] Provenance documented per project convention.
- [x] Browser verification captures.

## The sprite (user-located, exact)

- **File**: the main objects atlas (`objects.png` — already extracted under `.artifacts/prison-architect-assets/main/data/`)
- **Sprite**: `GuardLocker` at **x=672, y=272, 32×48 px** — units 42,17, sized 2×3 in `objects.spritebank` terms
- Extract through the existing art pipeline following the spritebank-style provenance comment convention used for doors/furniture. Note the aspect ratio is portrait 2:3 — fit it to the single-tile safe following however the existing item sprites handle non-square source art; report the approach in the PR.

## Requirements

- The safe sprite replaces whatever the safe currently renders with, in-world and in the placement ghost (shared item-art helper means this should follow automatically — verify).
- Safes are directional items in the placement system (they rotate with R). Investigate whether the atlas carries orientations of this locker; if it is single-orientation, report that honestly and either mirror/rotate per project art rules or keep one orientation — implementer's evidence-based call, disclosed in the PR.
- Art-off fallback keeps its procedural safe unchanged.
- No sim/quote/save changes — pure renderer art. `pnpm check` green.

## Verification

- Browser captures, art on: safe placed in a vault readable as the locker sprite at whatever orientation(s) the decision lands on; zoomed close-up and normal zoom; art-off regression check.
