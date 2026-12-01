# Neutral inspect mode brief

Goal: introduce a neutral inspect mode as the game's default tool state — no build tool armed, no ghosts, no accidental construction — entered by toggling the active menu entry, by layered Escape, or by a clean right-click. Construction flyout menus become persistent palettes that no longer close when a tool is selected.

Branch: `neutral-inspect` from current `main`. Presentation-only milestone. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `neutral-inspect`.
- [x] Nullable/neutral tool state implemented with toggle, Escape and right-click entry paths.
- [x] Menus persist after tool selection.
- [x] Tests, browser verification and documentation complete; `pnpm check`/`pnpm build` green; PR opened.

## Product behaviour

### Neutral inspect mode

- The game is always in exactly one of two states: **neutral inspect mode** (no tool armed) or an active build tool. Neutral is the absence of a tool — it must not appear as a menu entry, category or button (no placeholder entries).
- Neutral is the **default state when a new game starts**. Today the controller arms `foundation` immediately, so every stray click is a construction attempt; neutral-as-default eliminates that class of mistake.
- In neutral mode:
  - left-clicking or dragging on the map does nothing — no commands, no ghosts, no cursor quote preview;
  - hover inspection continues to work exactly as it does today: the room-requirements popup still appears when hovering a derived room, and person hover text still appears (both are already tool-independent — pin this with tests);
  - pressing R does nothing;
  - no menu category is highlighted as active;
  - the rail's active-tool summary reads exactly `Inspect` so the mode is visible and named.

### Paths into neutral

1. **Toggle**: clicking the active tool's entry in a flyout deselects it into neutral. Clicking any other entry selects that tool as before. (The controller's current same-tool no-op needs reworking — specify behaviour in tests.)
2. **Layered Escape**: pressing Escape closes the open flyout if one is open; otherwise, if a tool is active, it deselects into neutral; otherwise it does nothing. One press resolves one layer — never both at once. Like the existing keyboard handling, Escape must not act when the target is an editable input.
3. **Clean right-click**: pressing and releasing the right mouse button on the canvas without dragging deselects the active tool into neutral. Constraints:
   - right-drag cancellation of an in-progress construction drag is unchanged and takes precedence — a right-click that cancels a drag must not also deselect;
   - movement with the right button held is not a clean click; use movement thresholds consistent with the existing input code;
   - the browser context menu over the canvas is already suppressed — keep it that way;
   - a clean right-click in neutral mode does nothing.

### Persistent menus

- Selecting a tool from a flyout **no longer closes the flyout**. The flyout is a persistent palette: it closes only by clicking its category again, clicking the × control, or Escape (layered, as above).
- Only one flyout open at a time — unchanged. Switching categories switches the flyout — unchanged.
- Clicking the map never dismisses or is swallowed by the flyout — unchanged.
- The flyout will now sit open over the bottom-left of the plot much of the time. That is an accepted consequence of the palette model; it stays non-modal and closable.
- Active-entry styling (`aria-pressed`, active class) must remain correct in the persistent palette so the player can see which entry a second click would toggle off.

## Architecture constraints

- Tool state is UI-only controller state: it is not part of the save format or replay. This milestone must not change `packages/sim`, command/quote/event shapes, `SAVE_VERSION` (remains 20), or any save/replay behaviour.
- `commandForDrag`, `commandForCommit` and related input helpers must handle the absent tool explicitly, with tests — neutral input produces no command, never an error or a phantom drag.
- Menu metadata (`buildMenu.ts`) remains presentation-only; inspect mode is not menu data.
- Update helpers such as `activeToolSummary`/`categoryForTool` for the neutral state with focused unit tests.

## Verification

Add regression tests for: toggle deselection and reselection, layered Escape ordering (flyout-first, one layer per press), editable-input guarding, clean right-click versus right-drag cancellation versus movement, neutral drag/commit producing nothing, the `Inspect` summary string, no active category in neutral, and menu persistence after selection.

Use a real browser/Puppeteer session at 1280x720:

1. start a new game and confirm neutral is the initial state: rail reads `Inspect`, no category active, no cursor ghost, left-clicking the map does nothing;
2. open Walls & Doors, select Wall — the flyout stays open, the entry shows active styling, and wall ghosts appear on the map;
3. click the active Wall entry — tool deselects to neutral (`Inspect` in the rail), flyout still open, ghosts gone;
4. select Wall again, close the flyout, press Escape once — neutral mode entered;
5. select a tool, open a flyout, press Escape once — only the flyout closes (tool still active); a second Escape deselects;
6. select Wall, clean right-click on the map — neutral entered;
7. start a wall drag with the left button, cancel it with the right button — the drag cancels and the tool remains active (no deselection);
8. confirm hover inspection in neutral: hovering a zoned room shows its live popup, hovering a person shows their text;
9. regression: full construction flow still works — foundation drag with exact cost, item placement with R rotation, sell/moved-sell preview text unchanged;
10. confirm the opening checklist and management panels are unaffected.

Repeat the layout-relevant checks at approximately 800px wide.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI green and PR opened, ready and unmerged.
- `docs/ARCHITECTURE.md` and `docs/DESIGN.md` updated: neutral inspect as default, the three entry paths, persistent palette menus.
- No dependencies added.
- `SAVE_VERSION` remains 20; no simulation, command, quote, event or save-format changes.
- Stress/pace not rerun — presentation-only change.

## Out of scope

- Rich click-to-inspect features: entity detail panels, staff/item/customer inspection beyond existing hover text. Neutral mode is the foundation for those, but they are a future milestone.
- Keyboard shortcuts for individual tools or categories.
- Rebinding or customising controls.
- Any change to what tools exist or what they do.

## Report back

Report commits, test results, browser evidence for each numbered check above, and any deviations.
