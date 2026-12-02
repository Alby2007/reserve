# Pavement alignment, second pass brief

Goal: actually fix the east pavement misalignment — the first pass made the columns uniform but chose two cells whose internal shading geometry does not match, so the slabs still read as vertically offset. Review follow-up on PR #42.

Branch: continue directly on `high-street-road`; do not create a separate PR. Keep this small.

## Status checklist

- [x] Brief recorded on `high-street-road`.
- [x] Pavement shading mismatch genuinely fixed, measured and visually verified.
- [x] Pushed to PR #42.

## Why the first pass failed — measured evidence

The uniform-texture change landed as claimed, but uniformity was never the whole problem. Measurement of the rendered game screen shows:

- Edge grout rows align trivially (they share the grid) — the first pass's browser verification ("grout lines run straight across both columns at identical heights") was **vacuous**; it would hold for any per-column uniform textures.
- The real defect: cell (10,6) carries a broad dark bevel/shadow band across the lower half of the slab that cell (12,7) does not have — the kerbed slab interior is essentially flat. The eye tracks that strong internal shadow as the slab edge, so the plain column reads as vertically offset from the kerbed column even though the true grout aligns.
- The implementer's own numbers admitted this: cross-correlation 0.77 was merely the best pair within the immediate family — it is far too weak a match for pieces that must read as one continuous surface.

## Agreed fix direction

The two east columns must use textures whose internal vertical shading geometry genuinely matches — not the best available mismatch. Investigate in this order:

1. **Search the tileset properly.** `tilesetpadded.png` is 4608×4608 and the original road investigation only scanned the immediate neighbourhood. Kerbed pieces in this tileset are typically a base slab plus a kerb channel drawn on top — the matching kerb-free base slab very likely exists somewhere on the sheet, possibly in a different region from the kerbed variants. Scan programmatically: extract candidate concrete-looking cells sheet-wide, compute vertical brightness profiles, and compare against the chosen kerbed cell. Acceptance threshold: the pair must correlate strongly (≳0.95) **and** the internal dark-band positions must coincide within a couple of pixels. Report what was found honestly — including if nothing on the sheet qualifies.
2. If a genuinely matching kerb-free base exists, use it for the plain column (mirroring rules unchanged) — done.
3. If nothing matches, fall back to using **the same plain slab cell for both east columns and accept losing the kerb piece**, or propose an alternative composition (e.g. a different kerbed/plain family pair that does match) — but surface the trade-off in the PR honestly rather than shipping another weak pair. Do not vertically flip sprites to force a match: the light direction would invert.

Uniform per-column rendering stays as-is — that part was correct. Asphalt, edge lines, centreline, kerb orientation, geometry: unchanged.

## Verification — the bar is higher this time

In a real browser session, art on, zoomed close on the east pavement:

1. **Measure, don't eyeball**: capture the rendered screen and compare vertical brightness profiles sampled inside each of the two east columns. The internal dark-band positions must coincide; profiles must track each other closely down several rows. Include the numbers in the PR.
2. Visual captures at high zoom and zoomed out — the two columns read as one continuous pavement with no perceived vertical offset.
3. **Reproduce before fixing**: before changing anything, confirm the misalignment is visible/measurable on the current head so the before/after comparison is honest. If it cannot be reproduced, say so plainly in the PR rather than claiming a fix.
