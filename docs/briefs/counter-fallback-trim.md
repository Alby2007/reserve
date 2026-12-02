# Counter fallback trim fix brief

Goal: fix the teller counter's procedural fallback so east/west-facing counters render correctly with art disabled. One-line rendering fix, pushed to the existing `wide-teller-counter` branch and PR #36.

Read `AGENTS.md` first and do not overwrite unrelated user work.

## Status checklist

- [x] Brief recorded on `wide-teller-counter`.
- [x] Vertical fallback trim no longer covers the body.
- [ ] `pnpm check`/`pnpm build` green; pushed to PR #36.

## The bug (established by review — do not re-litigate)

In `worldRenderer.ts` the teller counter fallback draws two rects:

```ts
graphics.rect(4, 6, alongX ? length : 24, alongX ? 20 : length).fill(0x7c4a21);
graphics.rect(4, 6, alongX ? length : 24, alongX ? 3 : length).fill(0xd6a65a);
```

For vertical (`!alongX`) counters the trim rect is `(4, 6, 24, length)` — identical to the body rect drawn just before it. The light trim completely covers the dark body, so east/west-facing counters render as a flat light-wood rectangle. The horizontal case is correct (a thin 56x3 top strip), making this plainly a copy slip.

## Required change

- The vertical trim must be a narrow strip running along the counter's length, not a full cover — e.g. width `3` rather than `24` for the `!alongX` case, matching the horizontal case's thin-strip intent. Implement whichever narrow-strip geometry reads best, keeping both inset margins consistent.
- Compare the desk fallback just below, which insets its trim correctly in both orientations — stay consistent with the file's existing style.
- Nothing else changes: art rendering, sim logic, tests as they stand.

## Verification

- `pnpm check` and `pnpm build` green.
- Browser session with art **disabled** (`reserve.artEnabled` unset/false): place or inspect counters facing all four directions — horizontal counters show the dark body with the light top strip; vertical counters show the dark body with a narrow light strip along their length, not a solid light slab. Screenshot evidence.
- Art-on rendering unchanged (quick sanity screenshot).

## Done when

- `pnpm check` passes; `pnpm build` passes; pushed to `wide-teller-counter`; CI green on PR #36.
- No dependencies, no sim changes, `SAVE_VERSION` remains 20.

## Report back

Report the commit, test results, and the art-disabled screenshot evidence. Note explicitly that this closes the review finding.
