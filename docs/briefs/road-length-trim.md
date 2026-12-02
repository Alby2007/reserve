# Road length trim brief

Goal: trim the High Street road to exactly the plot's height — remove the overrun rows extending beyond the plot's north and south edges. Review finding on PR #42; the road is otherwise perfect.

Branch: continue directly on `high-street-road`; do not create a separate PR. Keep this small.

## Status checklist

- [x] Brief recorded on `high-street-road`.
- [x] Road vertical extent trimmed to the plot height exactly, with tests updated.
- [x] Browser behaviour verified and pushed to PR #42.

## The change

The road currently renders plot-height + 24 rows so panning never shows the ends. The user has seen it and wants the opposite: the road spans exactly the plot's own height — no rows beyond the northern or southern plot edge, ending flush with both. The mockup marks the overrun sections for removal explicitly.

- Trim the row range to the plot height exactly in both the art and fallback paths (the geometry is shared, so this should be one change — verify both rather than assuming).
- Horizontal composition, placement flush against the plot's west edge, camera behaviour and everything else are unchanged — the visible road ends at the plot corners are the intent, not a regression to hide.
- Update any test that pins the extended row count.

## Browser verification

In a real 1280x720 browser session, art on, High Street plot:

1. Zoomed out: the road's north end aligns flush with the plot's north edge, same at the south — no overrun rows visible in either direction. Capture both ends.
2. Edge cases: panning to the clamp limits shows the road ending exactly at the plot corners with void beyond — intended.
3. Art off: same trimmed geometry in the fallback.
4. Edge of town: still no road.
