# Drag dimension indicator polish brief

Goal: three small visual tweaks to the dimension indicators, per user review of the working implementation. UI-only.

Branch: continue directly on `drag-dimension-indicators`; push to the existing PR. Keep this tiny.

## Status checklist

- [x] Two labels instead of four.
- [x] Labels 35% larger.
- [x] Dark backing removed.
- [x] Browser verification captures updated.

## The three tweaks (user-signed)

1. **Only two numbers, not four.** Show the width once and the height once — drop the duplicated labels on the opposite edges. Keep the width label on the top edge and the height label on the right edge unless the implementer finds a legibility reason to prefer otherwise; say which in the PR.
2. **35% bigger.** Scale the label font size up by 35% relative to the current implementation.
3. **Remove the dark backing plates.** Bare numbers only, no badge/plate behind them.

## One honest-report clause

The backing plates existed for legibility over mixed terrain (bright pavement, dark asphalt). They are removed because the user prefers the cleaner look after seeing the real thing — do not re-add them or substitute heavy outlines. If bare text is genuinely illegible over some terrain at some zoom, report it honestly with a capture rather than silently compensating; a _subtle_ text shadow or thin stroke is acceptable only if needed and must be disclosed in the PR.

## Verification

- Browser captures mid-drag: a large rectangle and a wall line, over both dirt and the road/pavement if visible in frame, art on and art off.
- Update any tests pinning label count, positions, or font sizing. `pnpm check` green.
