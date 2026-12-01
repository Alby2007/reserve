# Opening checklist position brief

Goal: move the pre-opening checklist card out of the bottom-left corner, where it collides with the new construction flyout menus, to the top-left of the play area.

Branch: `opening-card-position` from current `main`. Small presentation-only change. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `opening-card-position`.
- [x] Checklist card repositioned and room-popup collision handled, with regression tests.
- [x] Browser verification at 1280x720 and approximately 800px complete.
- [x] Documentation updated, `pnpm check` and `pnpm build` green, PR opened.

## Required changes

### 1. Move the card to the top-left

The opening checklist (`opening-card` in `Hud.tsx`) is currently anchored bottom-left just above the construction rail. The construction flyout menus also anchor bottom-left, so they overlap or crowd the card exactly when the player is building before opening.

Reposition it:

- vertically anchored just below the status bar, using the same measured `panelTop` inset the management panels already use;
- horizontally at the existing left margin (8px);
- same width, content, minimise/show behaviour and visual styling;
- it still appears only before opening and disappears once the town opens;
- remove the now-unused bottom anchoring.

The card may overlay plot tiles in the top-left, as the management panels already overlay tiles on the right; it remains a normal DOM element that blocks canvas interaction only where it visibly sits. The minimised state must keep working and take up little space.

### 2. The room-requirements popup must not overlap the card

The room-requirements popup (`room-panel` in `PixiStage.tsx`) renders at the top-left or top-right of the stage depending on cursor position and whether a management panel is open. Pre-opening it appears constantly — zoning rooms is part of the checklist itself — so a persistent top-left card would frequently collide with it.

Required behaviour: while the opening checklist is visible, the room popup must not overlap it. When the popup would render on the left, shift it down so its top edge sits below the card's bottom edge (accounting for the minimised state, which is shorter). The right-side behaviour is unchanged.

Implementation is up to the implementer, but measuring the card's bounding rectangle at render time (the stage already creates and positions this DOM panel imperatively) is an acceptable simple approach. Do not add coupling from `sim` to UI state, and do not move UI state into the controller snapshot purely for this.

### 3. Everything else stays put

- Management panels (Staff, Today, Bank, Services, Town, Lending) stay right-aligned.
- Construction rail, flyout menus, cursor preview and status bar are unchanged.
- No change to checklist content, ordering, or the Open-for-business flow.

## Verification

Use a real browser/Puppeteer session at 1280x720:

1. start a new game and confirm the checklist sits top-left below the status bar, clear of the bottom rail;
2. open a construction flyout (e.g. Walls & Doors) and confirm it no longer overlaps or crowds the checklist — they occupy different corners;
3. select a room tool and hover the right half of the plot so the room popup chooses the left side: confirm it renders below the checklist with no overlap;
4. minimise the checklist and repeat: confirm the popup still does not overlap the smaller minimised card;
5. open a management panel on the right and confirm neither it nor the room popup overlaps the checklist;
6. complete the checklist, open for business, and confirm the card disappears;
7. confirm normal canvas regression: foundation drag, wall drag and item placement still work, including near/under where the card sits (the card blocks only its own visible area).

Repeat the layout checks at approximately 800px wide.

Add or update regression tests where behaviour is testable outside the browser (e.g. any pure positioning helpers).

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI green and PR opened, ready and unmerged.
- `docs/ARCHITECTURE.md` updated to describe the checklist's top-left position and the room popup's yielding behaviour.
- No dependencies added.
- `SAVE_VERSION` remains 20.
- No simulation, command, quote, event or save-format changes.
- Stress/pace not rerun — presentation-only change.

## Out of scope

- Redesigning the checklist content or the opening flow.
- Draggable or user-repositionable panels.
- Moving any other HUD element.
- Changes to the room popup's content or side-selection logic beyond the no-overlap requirement.

## Report back

Report commits, test results, browser evidence for each numbered check above, and any deviations.
