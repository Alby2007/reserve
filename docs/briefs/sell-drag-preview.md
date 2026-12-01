# Sell drag preview correction brief

Goal: fix the remaining sell-tool preview inconsistency in PR #30. A moved sell drag correctly commits no sale, but its live preview can still show a refund quote for the tile under the cursor. The preview must describe what will actually happen.

Branch: continue directly on `selective-demolition`; do not create a separate PR. Keep this small. Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [ ] Brief recorded on `selective-demolition`.
- [ ] Moved-sell preview corrected with regression tests.
- [ ] Browser behaviour verified and the fix pushed to PR #30.

## Agreed behaviour

Sell remains strictly click-only:

- press and release on the same tile commits `asset.sell` for that tile;
- pressing on one tile and releasing on another commits nothing;
- moving back onto the original pressed tile before release is allowed, because press and release then target the same tile.

While a sell drag is currently moved away from its pressed tile:

- do not quote or highlight the tile under the cursor as a sale;
- show the pressed tile as the relevant tile in the invalid/red preview style;
- show exactly this preview text:

```text
No sale: release on the pressed tile
```

When the drag returns to the pressed tile, resume the normal `asset.sell` quote and affected-tile ghost for that tile.

Do not change bulldoze, demolish, construction, room or item-placement previews.

## Implementation guidance

- Centralise the “moved sell drag” predicate rather than duplicating the start/end comparison in both preview and commit paths. `commandForCommit` should use the same predicate.
- It is acceptable to extract a small pure helper for the drag-preview state/text if that makes the logic testable without a browser.
- Do not duplicate sim eligibility logic in the game package. Same-tile sell previews should still come from `quoteCommand` and `quote.affectedTiles`.
- Keep the change UI-only. Do not change command shapes, quote shapes, event shapes, simulation rules, save version, dependencies or documentation except for updating this brief's checkboxes.

Add or update UI tests so:

- a moved sell drag is classified as committing no sale through the shared predicate;
- the cancelled-drag preview text is exactly `No sale: release on the pressed tile`;
- returning to the original tile once again produces the normal sell command/quote state;
- non-sell rectangle tools are unaffected;
- `commandForCommit` behaviour is unchanged.

## Browser verification

At 1280x720, verify with a real browser/Puppeteer session that:

1. hovering or clicking a sellable wall/door/item normally shows the ordinary sell quote;
2. pressing on a sellable tile and dragging to a different tile no longer shows that second tile's refund quote;
3. the moved drag shows `No sale: release on the pressed tile` and highlights the pressed tile as invalid;
4. releasing after the moved drag commits nothing;
5. dragging back to the pressed tile before release restores the normal sell preview and can commit the sale.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI on PR #30 is green after the push.
- No new dependencies are added.
- `SAVE_VERSION` remains 20.
- Command, quote and event shapes are unchanged.
- The fix is pushed to the existing PR #30 rather than opened as a separate PR.

## Out of scope

- Changing the strict click-only rule.
- Confirmation dialogs or undo.
- Changing sell eligibility, refunds, write-offs or any simulation semantics.
- Re-running or changing stress/pace unless an unexpected sim change accidentally occurs; this should be UI-only.

## Report back

Report the additional commit, verification results, browser evidence, and confirmation that PR #30 is still ready and unmerged.
