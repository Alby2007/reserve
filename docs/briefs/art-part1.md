# Art part 1 — local art loading, preview page, floors and walls

Owner brief: draw ground, floors and walls using the owner's local Prison
Architect art; add a preview page for checking sprites. Personal use only.
Game-package only — sim unchanged, SAVE_VERSION unchanged, no new dependencies.

Status checklist:

- [x] Brief saved
- [x] Checkpoint A: loader and preview page
  - [x] Dev-only Vite plugin serving exact allow-list under /local-art/
  - [x] Spritebank and materials parsers as pure functions in packages/game
  - [x] Preview page at /?art: ground/floors, walls, furniture+doors, people
  - [x] "Not available" handling
  - [x] Draft PR opened
- [x] Checkpoint B: floors and walls in the game
  - [x] 64px art drawn into 32px tiles
  - [x] Ground/floor material cell choice by position (position hash for RandomArea)
  - [x] Wall autotiling incl. doors as connected walls
  - [x] Neighbour redraws on build/demolish
  - [x] Softened room tint/grid with art on
  - [x] Owner choice of ground/floor/wall, localStorage persistence
  - [x] HUD Art on/off button
  - [x] Fallback rendering without art
  - [x] No seams/shimmer at zoom 0.4/1/3, no slowdown (136 fps at 4x)
- [x] Checkpoint C: checks and finish
  - [x] Parser/maths/autotile/fallback tests (pass without .artifacts)
  - [x] pnpm check and build pass; dist clean of art
  - [x] Browser check with art and fresh-clone check without
  - [x] docs/ARCHITECTURE.md note
  - [x] Final report + PR ready
