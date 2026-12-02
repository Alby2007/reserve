# Placement ghosts brief

Goal: when placing an object or door, show a translucent ghost of the actual sprite at the cursor — like PA's placement preview — instead of only flat coloured tiles. UI-only.

Branch: `placement-ghosts` (brief already recorded here). One focused PR.

## Status checklist

- [x] Item placement ghosts render the real sprite, rotating with R.
- [x] Door/vault-door ghosts render the real sprite in the current orientation.
- [x] Validity stays readable; art-off fallback unchanged in spirit.
- [x] Browser verification captures.

## Current state (verified)

- The placement ghost is `ghostGraphics` in `worldRenderer.ts`: flat green/red tile overlays, dark jamb strips for doors, and a facing arrow for items. No sprite preview exists.
- All the art needed already ships in the game: furniture sprites (PR #35) and door sprites (PR #34) render in-world through the existing padded-cell pipeline; rotation machinery exists for both items and doors.

## Required design

- **Items**: hovering a placement position renders the actual item sprite at the cursor, semi-transparent (alpha around 0.5 — tune for readability), at the correct size and footprint, including wide multi-tile items like the teller counter. Rotating with R rotates the ghost live, exactly like the placed object would render.
- **Doors and vault doors**: the ghost renders the actual door sprite in the current orientation, replacing the abstract jamb strips as the primary read. If jambs still help legibility they may stay subtly — implementer's call, honestly reported.
- **Validity feedback must stay unambiguous**: the existing green/red tile underlay may stay beneath the sprite ghost, or the sprite may be tinted — implementer's choice, but red-vs-green validity must be instantly readable at a glance in both cases. State the choice in the PR with captures of both valid and invalid placements.
- **Art-off fallback mode**: keeps a flat/procedural representation in the same spirit — do not regress it, since art-off has no sprites to ghost.
- Ghost never renders for positions where placement is impossible to even quote (out of bounds) — match the existing suppression behaviour.
- No sim, command, quote or save changes expected; flag explicitly if any sneak in.

## Verification

- Browser evidence (real session, art on): ghosted chair rotating through facings with R; wide teller counter ghost spanning both footprint tiles; door ghost in both orientations at a wall; valid green and invalid red cases each clearly readable; art-off mode capture.
- `pnpm check` green with any pure-geometry helpers unit-tested per the established pattern.
