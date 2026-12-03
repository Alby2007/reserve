# Working doors brief

Goal: doors visually open when someone passes through them and close behind them, instead of standing permanently shut while people walk through solid leaves. Cosmetic only — doors remain passable exactly as today.

Branch: `working-doors` (brief already recorded here). One focused PR.

## Status checklist

- [x] Doors render open when a person is passing through, closed otherwise.
- [x] Vault doors share the treatment if practical. — included via procedural slide; the sheet carries no vault swing frames
- [x] Art-on and art-off both handled; browser verification captures.

## Key design decision (already made — do not deviate)

**Renderer-derived openness, zero sim state.** Doors are always passable in the sim, so open/closed is purely cosmetic. Do not add door state to the world: derive openness each frame from person positions the renderer already has. A door is open while any person occupies its tile or is within the immediate approach tiles passing through it (implementer's exact radius/timing judgment, tuned visually); otherwise closed. This keeps determinism trivially intact and the sim untouched — no serialization, no save version, no events.

## Opening mechanism (user-specified — exact requirement)

**No new sprites.** The door opens by sliding the existing leaf into the adjacent wall tile that touches its hinges — a pocket-door motion along the wall line. Closed: leaf centred in its own tile as today. Open: the leaf slides sideways (along the wall line, toward the hinge side) until it rests within the hinge-side neighbour tile, clearing the doorway. Partial sliding during transition is welcome but not required — instant or tweened is the implementer's visual judgment, honestly reported.

- The hinge side must be consistent per door and read correctly in both orientations, including explicitly rotated doors. If the leaf sprite implies a hinge edge, slide toward it; otherwise pick a consistent side and state which in the PR.
- The leaf sliding into the neighbour tile must layer sensibly — it should read as disappearing into the wall, not floating over the neighbouring room. Check z-ordering against wall rendering in both orientations.
- The art-off fallback mirrors the same slide with its flat representation.

## Behaviour details

- Orientation-aware: open state must read correctly in both wall-line orientations, including explicitly rotated doors from the rotatable-doors milestone.
- Multiple people / loitering in a doorway: door simply stays open — no complex logic needed.
- Animation may be instant swap or a short tween — implementer's judgment, tuned visually; instant is acceptable if it reads fine, but report which.
- Vault doors: include if they share the rendering path; if their nature (heavy/security) makes open frames wrong, exclude them and say why in the PR.
- No sim changes expected at all — flag loudly if any appear.

## Verification

- Browser evidence, real session, art on: a capture sequence or description with frames showing a door closed when empty, open while a customer/staff member passes through, closed after; both orientations; a rotated door at a junction; vault door whichever way the decision lands; art-off mode.
- `pnpm check` green. Test coverage only where pure logic emerges (e.g. occupancy-to-open derivation), otherwise visual evidence carries it.
