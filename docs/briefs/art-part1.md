# Art part 1 — local art loading, preview page, floors and walls

Owner brief: draw ground, floors and walls using the owner's local Prison
Architect art; add a preview page for checking sprites. Personal use only.
Game-package only — sim unchanged, SAVE_VERSION unchanged, no new dependencies.

Status checklist:

- [x] Brief saved
- [ ] Checkpoint A: loader and preview page
  - [ ] Dev-only Vite plugin serving exact allow-list under /local-art/
  - [ ] Spritebank and materials parsers as pure functions in packages/game
  - [ ] Preview page at /?art: ground/floors, walls, furniture+doors, people
  - [ ] "Not available" handling
  - [ ] Draft PR opened
- [ ] Checkpoint B: floors and walls in the game
  - [ ] 64px art drawn into 32px tiles
  - [ ] Ground/floor material cell choice by position
  - [ ] Wall autotiling incl. doors as connected walls
  - [ ] Neighbour redraws on build/demolish
  - [ ] Softened room tint/grid with art on
  - [ ] Owner choice of ground/floor/wall, localStorage persistence
  - [ ] HUD Art on/off button
  - [ ] Fallback rendering without art
  - [ ] No seams/shimmer at zoom 0.4/1/3, no slowdown
- [ ] Checkpoint C: checks and finish
  - [ ] Parser/maths/autotile/fallback tests (pass without .artifacts)
  - [ ] pnpm check and build pass; dist clean of art
  - [ ] Browser check with art and fresh-clone check without
  - [ ] docs/ARCHITECTURE.md note
  - [ ] Final report + PR ready
