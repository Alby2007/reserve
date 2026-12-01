# Construction menu polish brief

Goal: fix the three small review findings in PR #31 before merge: indistinct room icons, a stale architecture-doc sentence, and narrow-width category labels being hidden.

Branch: continue directly on `construction-menus`; do not create a separate PR. Keep this small and presentation-only. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [ ] Brief recorded on `construction-menus`.
- [ ] Distinct room icons implemented with regression tests.
- [ ] Narrow-width rail label behaviour fixed and browser-verified.
- [ ] Architecture documentation corrected and the fix pushed to PR #31.

## Required fixes

### 1. Distinct room entry icons

The three room-assignment entries currently reuse the same dashed-room pictogram. Reuse existing pictograms instead; no new artwork or dependencies are needed:

- Banking hall → `counter` icon;
- Vault → `safe` icon;
- Office → `desk` icon.

Keep the dashed `room` icon for the Rooms category itself and the `clear` icon for Clear room.

Add or update tests asserting those exact icon ids and that the three room-assignment entries do not all share one icon.

### 2. Correct stale architecture documentation

`docs/ARCHITECTURE.md` still says the bottom toolbar may wrap at 800px. Replace that leftover wording with the implemented rule: the construction rail remains one row, using compact spacing and horizontal scrolling at narrower widths rather than wrapping into a taller toolbar. Preserve the surrounding explanation that the canvas takes the remaining vertical space.

### 3. Keep category labels present at narrow widths

The current `max-width: 900px` rule hides `.menu-category span` entirely. Remove that hiding rule.

Required responsive behaviour:

- category buttons must retain visible text labels at the tested widths — do not make the rail icon-only;
- category buttons must have accessible names;
- compress spacing, padding, icon size or font size first where reasonable;
- the category strip may scroll horizontally when all categories do not fit;
- if horizontal space is scarce, hide or ellipsis the active-tool summary before sacrificing category labels;
- keep the Indoor and Export replay utility controls visible and usable;
- the rail must remain one row and must not wrap into a taller toolbar.

It is acceptable for the category strip to scroll at approximately 800px. It is not acceptable for category labels to disappear.

## Verification

Add/update focused tests where practical, especially for icon metadata and accessible category naming. CSS/layout behaviour must be browser-verified.

Use a real browser/Puppeteer session:

1. at 1280x720, confirm the Rooms flyout visibly uses different icons for Banking hall, Vault and Office;
2. at approximately 800px wide, confirm the rail remains one row, category labels remain visible, and horizontal scrolling is used if needed;
3. confirm the active-tool summary may compress/disappear before labels, while Indoor and Export replay remain usable;
4. confirm opening/switching/selecting categories still works after the responsive CSS change.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI on PR #31 is green after the push.
- No dependencies are added.
- `SAVE_VERSION` remains 20.
- No simulation, command, quote, event or save-format changes are made.
- The fix is pushed to existing PR #31, not opened as a separate PR.
- Stress/pace are not rerun; this is presentation/docs-only.

## Out of scope

- New icon artwork or icon dependencies.
- Broader responsive redesign.
- Persistent menu panels, neutral inspect mode or keyboard shortcuts.
- Any simulation or public-interface change.

## Report back

Report the additional commit, test results, browser evidence at 1280x720 and approximately 800px, and confirmation that PR #31 remains ready and unmerged.
