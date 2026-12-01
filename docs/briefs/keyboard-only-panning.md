# Keyboard-only camera panning brief

Goal: remove mouse-driven camera panning so panning is exclusively WASD/arrow keys, and pin the emergent mid-drag deselection behaviour with a regression test. Ships as part of PR #33.

Branch: continue directly on `neutral-inspect`; do not create a separate PR. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `neutral-inspect`.
- [x] Mouse panning removed; right-click deselect and drag cancellation unaffected.
- [x] Mid-drag deselection regression test added.
- [x] Browser verification and documentation complete; `pnpm check`/`pnpm build` green; pushed to PR #33.

## Required changes

### 1. Remove mouse-driven panning entirely

Camera panning is exclusively the existing keyboard input (WASD and arrow keys via `CameraKeyInput`). This means removing mouse panning for **all** mouse buttons — the right button and the middle button both currently start a `panDrag` when the build input is idle. "Exclusively keyboard" admits no mouse exception.

- Delete the pan-drag state machine and its pointer-capture bookkeeping — dead code must not survive.
- After this change the right mouse button has exactly two behaviours, both already implemented: cancelling an in-progress construction drag (press) and clean-click deselection into neutral (press-release without movement). Right-drag no longer does anything at all.
- The clean-right-click tracker's movement threshold stays as it is: a draggy right press-release must still not deselect. The logic is tested and working — do not loosen it.
- Build-drag cancellation with the right button is unchanged, including the no-deselect precedence.
- Keyboard panning itself is untouched — speed, key set, editable-input guarding and blur handling.

### 2. Pin mid-drag deselection with a regression test

PR #33 review established emergent behaviour worth keeping: because preview and commit read the tool at event time rather than capturing it at drag start, deselecting mid-drag (Escape) kills the drag — the ghost disappears and the release commits nothing. This is the desired semantics: Escape is a universal back-out. A future refactor capturing the tool at drag start would silently revert it to the worse version (Escape, then release still commits), so pin it.

Add a regression test demonstrating: a drag begun with a construction tool commits nothing when the tool has been deselected before release. If the commit path in `PixiStage` is not directly unit-testable, extracting the minimal pure decision logic is acceptable — but keep it small, and do not restructure the input pipeline for its sake. Existing null-tool command tests are necessary but not sufficient: the point of this test is the drag-lifecycle interaction, not the null handling alone.

### 3. Browser verification

Real browser/Puppeteer session at 1280x720:

1. WASD and arrow keys pan the camera as before;
2. right-drag on the map does not pan (camera position unchanged) and middle-drag does not pan either;
3. a clean right-click still deselects the active tool into neutral;
4. right-button cancellation of an in-progress wall drag still works and still does not deselect;
5. mid-drag Escape: start a wall drag, press Escape, release — nothing commits, reserves unchanged, ghost gone, tool deselected;
6. regression: normal construction flow (foundation drag with exact cost, item placement) still works.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI on PR #33 is green after the push.
- `docs/ARCHITECTURE.md` and `docs/DESIGN.md` updated: keyboard-only panning and the pinned mid-drag deselection semantics.
- No dependencies added.
- `SAVE_VERSION` remains 20; no simulation, command, quote, event or save-format changes.
- Pushed to existing PR #33, not a separate PR.
- Stress/pace not rerun — presentation-only change.

## Out of scope

- Camera zoom controls or edge-of-screen panning.
- Touch/gesture panning support (touch never used the removed button-driven path).
- Rebinding or customising controls.
- Any change beyond panning removal and the regression pin.

## Report back

Report commits, test results, browser evidence for each numbered check above, and any deviations.
