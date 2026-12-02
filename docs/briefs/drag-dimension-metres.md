# Dimension labels: metres suffix brief

Goal: append `m` (metres) to the drag dimension labels — `9` becomes `9m` — matching PA's presentation. Tiny UI-only text change.

Branch: continue directly on `drag-dimension-indicators`; push to the existing PR. Keep this minimal.

## Status checklist

- [x] Labels render with the `m` suffix.
- [x] Tests updated; `pnpm check` green.

## Spec

- Every dimension label (rectangle edge labels and wall line-length labels) renders as `<count>m` — lowercase m, no space, matching PA (`18m`).
- This establishes the fiction that one tile is one metre, consistent with PA — acceptable precisely because it is a label-only affordance; no other UI text or simulation unit changes. Do not touch anything else: cost tooltip, sizing, stroke treatment, placement all stay exactly as they are.
- Update tests pinning label text. Browser capture optional at this size — one mid-drag shot showing the suffix is plenty.
