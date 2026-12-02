# East pavement thickening brief

Goal: shift the High Street road one tile further west and fill the gap with an additional plain pavement column, so the east (plot-side) pavement is two tiles thick. The west pavement stays one tile thick. Review follow-up on PR #42.

Branch: continue directly on `high-street-road`; do not create a separate PR. Keep this small.

## Status checklist

- [x] Brief recorded on `high-street-road`.
- [x] Road shifted west, eighth plain pavement column added, tests updated.
- [x] Browser behaviour verified and pushed to PR #42.

## The change, precisely

The strip currently spans tile columns −7 through −1 flush against the plot's west edge. After this change it spans columns **−8 through −1** — everything flush against the plot as before, but one tile wider overall:

west to east —

1. concrete pavement with kerb facing the road (unchanged, now at column −8);
2. asphalt with the white edge line west;
3. plain asphalt;
4. dashed centreline asphalt;
5. plain asphalt;
6. asphalt with the white edge line east;
7. concrete pavement with kerb facing the road (the original east pavement);
8. **plain concrete pavement slabs — no kerb** — continuing the pavement to the plot boundary.

The critical sprite detail (user decision): the new eighth column must use **plain slab variants without any kerb channel** — it sits mid-pavement against the plot edge, and a kerb there would read as a spurious road edge. Plain variants exist in the same concrete family region of the tileset (roughly cells (10–12, 6–7), with the kerbed variants at (13–14, ·)) — pin the exact cells visually and document them with the same provenance-comment pattern. Scatter the plain variants by row hash exactly like the other pavement columns so the two east columns don't read as different materials.

West pavement stays one tile thick — do not touch it. Centreline, edge lines and asphalt columns are unchanged; the dash rhythm must not shift phase.

- Art and fallback paths move together — the fallback needs the same eighth plain column (same geometry, lighter slab colour, no kerb line on it).
- Update tests pinning the column count or composition; add coverage for the eighth column being kerb-free plain slab.
- Camera, placement flushness against the plot, vertical extent (exact plot height) and everything else unchanged.

## Browser verification

In a real 1280x720 browser session, art on, High Street plot:

1. Zoomed in on the east pavement: two slab columns thick, the road-facing one kerbed toward the asphalt, the plot-side one plain with **no kerb channel** — capture it.
2. Zoomed out: the whole road shifted one tile west with no gap or overlap against the plot — capture it.
3. The centreline dashes and white edge lines unchanged in position relative to the asphalt lanes.
4. West pavement still one column thick.
5. Art off: fallback shows the same 8-column geometry.
