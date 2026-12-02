# Foundation hover ghost brief

Goal: shrink the foundation tool's pre-drag hover ghost from the 3×3 square to a single 1×1 tile, while keeping the cost label and red/green validity feedback exactly as they are.

Branch: `foundation-hover-ghost` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. One small PR.

## Status checklist

- [x] Brief recorded on `foundation-hover-ghost`.
- [x] Hover ghost renders 1×1 with the 3×3-derived quote, with regression tests.
- [x] Browser behaviour verified and PR opened ready for review.

## The problem and the constraint

Hovering with the foundation tool currently ghosts a 3×3 square under the cursor. That size exists because the sim enforces `foundation must be at least 3 x 3`: `commandForHover` synthesises a minimum-size 3×3 command so the quote produces meaningful cost and validity instead of a guaranteed rejection. The quote behaviour is correct and stays.

But the visual is wrong-scale noise: a big green/red square jumping around before the player has even pressed the button. The player only needs positional feedback at hover — the real rectangle appears the moment they drag. Agreed behaviour (user decision): **draw a 1×1 ghost at the hovered tile, but keep quoting the synthetic 3×3** so the cost label and the green/red validity colouring are unchanged.

## Agreed behaviour

- Pre-drag hover with the foundation tool: ghost exactly the single hovered tile. Its colour (valid green / invalid red) and the cursor cost-or-reason text still come from the synthetic 3×3 quote, exactly as today.
- Once a drag starts, nothing changes: the dragged rectangle ghosts at its true size with its own live quote — including a real 3×3 drag, which must still ghost the full 3×3, not collapse to one tile.
- Every other tool's hover and drag previews are untouched.

## Implementation guidance

- UI-only change in `packages/game`. No sim, command, quote, event, save or dependency changes. `SAVE_VERSION` stays 20.
- The hover/drag distinction matters structurally: `commandForHover` feeds only the hover path, but a real drag can also produce a 3×3 foundation command, so the single-tile rendering must be keyed off the hover path, not the command shape. Do not collapse inside `positionsForCommand` or `ghostPositionsForPreview` — both are shared with the drag path.
- Preferred shape: a small pure helper in `buildCommands.ts` (for example `ghostPositionsForHover(tool, command, quote)`) that returns the single anchor tile for the foundation tool and delegates to `ghostPositionsForPreview` for everything else, wired into the hover preview call site. Follow existing style either way.
- `commandForHover` itself is unchanged — the synthetic 3×3 command is still what gets quoted.

Add or update UI tests so:

- foundation hover ghosts exactly one tile — the hovered anchor — while the quote remains the 3×3 one (cost text and validity unchanged);
- a non-foundation hover still delegates to the shared positions logic;
- the drag path is unaffected: a dragged 3×3 foundation command ghosts all nine tiles;
- rejected hover quotes (for example over existing construction) still colour the single tile red with the reason text.

## Browser verification

In a real 1280x720 browser session:

1. Foundation tool, hover open ground: single green tile under the cursor with the cost label — no 3×3 square. Capture it.
2. Hover overlapping existing construction: single red tile with the reason text. Capture it.
3. Drag a foundation rectangle: full rectangle ghosts with live cost; complete the drag and confirm it still builds. Capture mid-drag.
4. Drag out exactly 3×3 and confirm the mid-drag ghost is the full nine tiles.
5. Regression: wall/floor drag previews and item placement ghosts unchanged.
