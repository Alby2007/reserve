# Pavement slab alignment fix brief

Goal: fix the visible vertical-rhythm misalignment between the two east pavement columns of the High Street road — adjacent rows currently read as jittery, mismatched slabs instead of continuous pavement. Review follow-up on PR #42.

Branch: continue directly on `high-street-road`; do not create a separate PR. Keep this small.

## Status checklist

- [x] Brief recorded on `high-street-road`.
- [x] Pavement slab alignment fixed with tests updated.
- [x] Browser behaviour verified at high zoom and pushed to PR #42.

## Root cause (investigated with measurements)

The horizontal grout edges themselves align exactly — measured at identical screen positions (y 334/410/486/564/640) in both east columns. The misalignment is inside the slabs: the concrete variants are **not interchangeable copies of one another**. Per-cell brightness profiles show the variants differ in vertical shading structure — some carry the inner bevel/shadow near the top of the slab (row ~3), others near the bottom (row ~60). They are effectively different vertical orientations (and possibly different vertical halves of the sheet's pavement texture), not interchangeable variants of one uniformly-lit slab.

Because `roadTextureAt` scatters variants **independently per column** (different hash salts) and per row, adjacent rows within a column — and the same row across the two columns — flip between these orientations arbitrarily. The eye reads the inconsistent bevel/shading positions as slabs vertically offset from each other: the visible misalignment. Within one column it passes as texture; across the two-column boundary it reads as a broken, annoying mismatch.

PA's actual pavement is uniform, repetitive slabs — the variation we're using was never there in the reference.

## Agreed fix direction

Make the pavement read as continuous uniform slabs. Preferred implementation: **drop the per-row scatter for pavement columns entirely** — pick one plain variant and one kerbed variant with matching vertical shading orientation, and use them consistently down the length of the road. PA's pavement is uniform; repetition is correct here, not a cost.

The chosen plain and kerbed variants must share the same vertical shading geometry (check the brightness profiles — the inner bevel positions must match) so the kerbed column and the plain columns read as one continuous pavement. The west pavement follows the same rule for consistency.

If the implementer finds full uniformity reads as flat repetition at high zoom, an acceptable alternative is synchronised scatter: the same row-hash pick across all pavement columns in each row, using only variant sets verified to share identical vertical shading geometry. But start with uniformity — it is what the reference looks like.

- Asphalt columns, edge lines, centreline, kerb positions, column count and all geometry: unchanged. This is purely which texture each pavement cell resolves to.
- The fallback path draws flat colours and is unaffected.
- Update tests that pin scatter behaviour; add coverage pinning uniform (or synchronised) selection.

## Browser verification

In a real 1280x720 browser session, art on, High Street plot, zoomed in close on the east pavement:

1. The two east columns read as one continuous pavement — horizontal features continue straight across the column boundary, no per-row jitter or offset. Capture it.
2. The kerb channel still reads correctly on the road-facing edge of the kerbed column.
3. West pavement consistent with the same rule.
4. Zoomed out: no visible repetition artifacts that read worse than before — honestly report if uniformity looks flat.
