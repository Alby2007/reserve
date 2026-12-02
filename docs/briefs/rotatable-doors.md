# Rotatable doors brief

Goal: pressing R with the door tool armed rotates the door orientation, exactly the way item rotation already works — so the player controls which wall line a door sits in instead of relying on neighbour auto-derivation. Expected small.

Branch: new branch `rotatable-doors` off latest `main` (or off `drag-dimension-indicators` if PR #44 is still unmerged — state which in the PR). One focused PR.

## Status checklist

- [x] R rotates the door ghost orientation before placement.
- [x] Placement honours the chosen orientation; art follows it.
- [x] Regression tests + browser verification.

## Investigation findings (verified)

- Doors are tile structures, not items: `build.door` carries no facing. Orientation is derived at render time in `worldRenderer.ts` `doorOrientation(x,y)` — east/west wall neighbours mean a horizontal wall line, else vertical. The player has no control today.
- The rotation machinery already exists: `gameController.rotateItemFacing()` cycles `itemFacing` on R for items; the ghost preview already shows item facing. Reuse the pattern rather than inventing a parallel one.

## Why rotation matters

Auto-derivation is ambiguous exactly where it matters most: isolated wall tiles, wall ends, corners and T-junctions have neighbours in both or neither axis, so the door can be drawn/embedded in the wrong wall line with no recourse. Player-controlled rotation resolves placement intent in those cases.

## Required design

- **R rotates the door ghost** when the door (or vault-door) tool is armed, sharing the existing item-facing rotation state if that is the natural implementation — but doors are binary, not four-way: cycle the two meaningful orientations (horizontal wall line / vertical wall line). If sharing the four-step item cycle feels wrong in play, use a dedicated two-step toggle for doors — implementer's call, honestly reported.
- **Placement honours the chosen orientation.** This is the crux: orientation must stop being purely render-derived. Investigate whether the sim needs the orientation persisted on the door tile structure (preferred — explicit state beats re-derivation) and whether `build.door` gains an orientation field. Doors are passable tiles, so expect zero movement/pathing impact — but verify and state that explicitly in the PR. Keep the change minimal within the sim's serialization rules; if the tile structure gains a field, old saves load with a sensible derived default and `SAVE_VERSION` handling follows the established precedent — state the choice in the PR.
- **Auto-derivation stays as the default**: the initial ghost orientation for a hovered tile should still come from neighbour analysis where unambiguous, so the common case needs no rotation; R is the override. Persisted explicit orientation wins over derivation at render time from then on.
- **Ghost feedback**: the door ghost must visibly show the current orientation before placement, like item ghosts do.
- **Vault doors** share the treatment if they share the placement machinery — state either way in the PR.
- Renderer-only fallback (art off) must reflect orientation too.

## Verification

- Regression tests: explicit orientation round-trips through serialization; derivation unchanged when no explicit orientation set; command validation unchanged.
- `pnpm check` green; stress/pace unaffected expected — say so with evidence if sim files change.
- Browser evidence: door placed with each orientation on a straight wall; the decisive case — a corner/junction tile where auto-derivation picks wrongly — rotated with R and placed correctly; ghost visibly rotating before placement; art-off mode consistent.
