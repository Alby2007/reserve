# Menu hover flicker fix brief

Goal: fix the Rooms menu flicker bug — hovering the Clear room entry makes the flyout jump/flicker until the pointer moves away. Root cause identified; the fix is a small layout-stability change plus verification.

Branch: `fix-menu-hover-flicker` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. One small PR.

## Status checklist

- [x] Brief recorded on `fix-menu-hover-flicker`.
- [x] Flyout geometry stabilised with regression coverage.
- [x] Browser behaviour verified across all menus and PR opened ready for review.

## Root cause (confirmed by measurement)

The flyout's height is content-driven, and the detail pane's content varies by entry:

- Room entries (Banking hall, Vault, Office) render the long requirement lists, pinning the flyout at its `max-height` of 384px.
- Clear room has no requirements — hovering it collapses the detail pane, and the flyout height drops to ~192px (measured live: `384 ↔ 192`).

Because `.menu-flyout` is bottom-anchored (`bottom: 100%`), that height change makes the entire menu jump vertically by ~190px while the pointer is stationary. Worse, the jump can slide the entries column out from under the cursor: hover then lands on a different entry, the detail re-expands, the menu jumps back, and the cycle repeats — a hover/layout feedback loop that reads as the menu phasing in and out until the pointer leaves. Whether the loop sustains or the menu merely jumps once depends on exact cursor position and viewport size, which is why reproduction is geometry-sensitive — but the height swing itself is the bug and is always wrong.

The same class of instability applies in principle to any entry in any category whose detail content differs in height (cost lines, description length, requirement lists). Hovering within an open menu must never change the menu's geometry, in any category.

## Agreed fix direction

Make the flyout's geometry **independent of which entry is hovered**. The detail pane already scrolls (`overflow-y: auto`), so height stability costs nothing but whitespace. Acceptable implementations include pinning the flyout height (for example to the existing `min(24rem, 70vh)` max-height) or giving `.menu-flyout-body`/`.menu-detail` a stable height — implementer's choice within these constraints:

- hovering any entry in any category must not move or resize the flyout, the entries grid, or any button — measured by bounding rects, not just eyeballing;
- long detail content still scrolls inside the detail pane exactly as today;
- the flyout still adapts to viewport size as it does now (the `70vh` relationship and the small-screen media query behaviour are preserved);
- no changes to what the detail pane shows, menu structure, tool selection behaviour, or any other UI.

UI-only change — no sim, command, quote, save or dependency changes. Expect the fix itself to be CSS-only or nearly so; if it isn't, explain why in the PR.

## Regression coverage

This is layout behaviour, which unit tests can only partially reach — but pin what is pinnable (for example that the detail model for `room-clear` is intentionally requirement-less, or any helper the fix introduces) and cover the rest in the browser pass honestly. Do not add brittle pixel-perfect assertions.

## Browser verification

In a real 1280x720 browser session:

1. Open the Rooms menu, hover every entry slowly in sequence — Banking hall, Vault, Office, Clear room, back and forth — and confirm the flyout does not move or resize at all. Capture hovering Clear room.
2. Position the cursor near the top edge of the Clear room button (the worst-case oscillation geometry) and hold it there for several seconds: no flicker, no movement.
3. Repeat the hover sweep in Objects, Foundations, Walls & Doors, Flooring and Remove menus: no geometry change anywhere.
4. Confirm long requirement lists still scroll inside the detail pane, and the menu still positions correctly at a smaller window size.

## Honest-report clause

If measurement shows the flyout still moves in some geometry after the fix, or the fix trades off something visible (dead whitespace in small menus, scrolling behaviour changes), say so plainly with screenshots rather than claiming a clean win.
