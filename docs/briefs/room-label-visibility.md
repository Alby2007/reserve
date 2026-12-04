# Room indicator visibility brief

Goal: the green room-area indicators (the `Vault ✓` / `Office ✓` / `Hall ✓` style overlays) stop cluttering the screen permanently — they render only while the player is in the Rooms build menu/tool, and not in any other mode. Small UI-only polish.

Branch: `room-label-visibility` (brief already recorded here). One focused PR.

## Status checklist

- [x] Room indicators hidden outside the Rooms tool.
- [x] Visible exactly when the Rooms build menu/tool is active.
- [x] Browser captures; `pnpm check` green.

## Spec

- Today the green room labels/validity indicators render always, so a finished bank carries permanent green signage. Suppress them in every mode except when the player has clicked into the **Rooms** build menu (the same activation condition the room tools themselves use).
- While the Rooms menu/tool is active the indicators appear exactly as they do now — labels, validity ticks, invalid states — nothing about their content or style changes.
- Edge cases to decide sensibly and state in the PR: the room-assignment drag preview and any invalid-room flashes still need to read while zoning (they are inside the Rooms mode anyway); the inspect tool hovering a room is _not_ Rooms mode, so indicators stay hidden there — inspect text already carries the information. If the implementer finds a genuine information-loss case, surface it rather than silently keeping a render path.
- No sim involvement; purely a render-condition change.

## Verification

- Browser captures: built bank in normal/no-tool mode — clean, no green overlays; same view after clicking Rooms — indicators appear. Confirm zoning previews still work inside Rooms mode.
- Update any layout/render pinning tests; `pnpm check` green.
