# Door slide direction and animation brief

Goal: fix two defects in the working-doors milestone reported from live play: the vertical-line slide direction is wrong, and the instant swap reads as teleporting. Cosmetic-only continuation — still zero sim involvement.

Branch: `door-slide-polish` (brief already recorded here). One focused PR.

## Status checklist

- [x] Vertical doors slide north instead of south.
- [x] Sliding is animated rather than instant. — 200ms wall-clock tween, both directions
- [x] Browser verification captures.

## The direction fix (user-reported)

Live evidence: the west-entrance door in a vertical wall line slides south and reads wrong — it should slide **north**. Flip the vertical slide direction. Horizontal doors currently slide east: keep east, since north-for-vertical and east-for-horizontal are the same rotational handedness (rotate the wall line 90° clockwise and one maps onto the other) — the pair then reads as one consistent rule rather than two arbitrary choices. Verify this claim visually in both orientations and correct the horizontal direction too if the handedness argument is wrong in practice; state what was chosen in the PR.

## The animation requirement

The instant swap reads as the leaf teleporting into the pocket and back. Animate the slide: the leaf should travel smoothly between closed and open positions over a short duration (tune visually — somewhere in the 100–300ms range at 1x is the likely band; it may scale with game speed or be wall-clock cosmetic — implementer's judgment, honestly reported, noting that people interpolation is already frame-based cosmetic so either is consistent with the codebase).

- Opening and closing both animate; a person lingering in the doorway just holds it open as today.
- The openness trigger (1.2-tile radius derivation) stays as-is — only the rendering of the transition changes.
- Both orientations, both door types (wooden and vault), art-off fallback sliding its flat leaf the same way.
- Per-frame redraw discipline already established must not regress — animating doors redraw, settled doors do not.

## Verification

- Browser evidence, real session, art on: the west-entrance vertical door visibly sliding north, captured mid-slide if feasible (or described frame-by-frame honestly); opening and closing motions both smooth; horizontal door consistent; vault door consistent; art-off.
- Unit tests unaffected or extended where pure logic exists; `pnpm check` green.
