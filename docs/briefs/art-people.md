# Brief: People art part 1 — whole-person sprites for staff and customers

## Status checklist

- [x] Checkpoint A: loading (allow-list, catalog, picks parser, textures, preview)
- [x] Checkpoint B: people in the game (sprites, facing, dots, draw order)
- [x] Checkpoint C: finish (tests, cleanup, docs, final report)

## Goal

Draw staff and customers with the whole-person sprites in people.png instead of
coloured circles. Game package only: nothing in packages/sim changes and
SAVE_VERSION stays the same. No new dependencies.

## Hard rules for the art

- .artifacts/prison-architect-assets is read-only. Never commit, paste or upload
  its files, crops, sprite coordinates, or screenshots showing them. Screenshots
  go in .artifacts/art-screens only.
- Sprite positions for people are NOT in the repo. They live in the owner's local
  file .artifacts/people-picks.json (gitignored). Do not copy its contents into
  code, tests, docs, the PR or comments. Test fixtures are invented.
- The game must still run, and look as it does now, when people.png or the picks
  file is missing.

## What has been checked

- people.png is 2048x2048 with no spritebank. It is a grid of 64x64 cells.
- Each person is 4 frames side by side in one row. Expected order: front, back,
  side, front with a different expression. The side frame appears to face left.
  Confirm by eye in the preview before relying on it.
- Pixel art: nearest-neighbour. A 64 px frame is one source tile, so draw it at
  TILE_SIZE_PX (32) as the floors are.
- .artifacts/people-picks.json: { sheet, cellPx, frames, roles: { teller:
  [[col,row],...], loan-officer: [...], customer: [...] } }. [col,row] is the
  first of a person's four frames, in 64 px cell units. Treat it as untrusted:
  validate shape and bounds, and ignore bad entries with one console warning.

## Checkpoint A: loading

- Extend the dev-only plugin allow-list with exactly two more keys: people.png
  from the data folder, and people-picks.json from .artifacts (outside the data
  folder). Keep the same safety rules: no directory listing, no paths built from
  the request, a malformed URL returns 404 not 500 (fix the bad percent sequence
  500), nothing copied into the build.
- Load both in the existing art catalog; pure parser/validator for the picks file
  in packages/game.
- Per-cell canvas textures with mipmaps and nearest scaling, cached, shared and
  never destroyed by sprites. Make WorldRenderer.destroy() safe for those shared
  textures (today app.destroy(true, true) destroys them).
- Add a "People" section to the /?art preview: each role's picks showing all four
  frames labelled, so the owner can check facing.
- Draft PR.

## Checkpoint B: people in the game

- Replace the circle for staff and customers with sprites when art is on. Keep
  the flat circle when it is off or unavailable, with one warning.
- Choose the look from the role's list, stable per person: teller and loan
  officer by staff id, customer by a stable hash of the customer id (or their
  person data if one exists). Never Math.random or the sim PRNG.
- Facing from motion: moving south = front, north = back, east and west = side
  (flipped for the other way). Standing still keeps last facing; new arrivals
  start front. Staff idle at a counter or desk should face the way the counter
  or desk faces if easy; otherwise last facing.
- Keep what the circle colour told the player: a small coloured dot at the feet
  (staff blue or purple, loan visitors green, others orange), so loan visitors
  are still obvious at a glance.
- Draw order: people sorted so lower on screen is in front.
- Stack-count labels, hover text, door-opening logic and click targets keep
  working. Hover and click use tile position, not sprite size.
- Reuse sprites per person; remove them when the person leaves. No leaks.
- Look at it in the real game at zoom 0.4, 1 and 3: queues, a full hall,
  pavement walkers, loan desk, vault trips. Judge overlap in busy queues.
- No noticeable slowdown at 4x with a full hall.

## Checkpoint C: finish

- Tests (pass with no .artifacts folder): picks validation (valid, missing, bad
  shape, out of bounds), stable look choice, facing from motion for all four
  directions, fallback with no art.
- Remove the dev-only window.__reserveDev hook in App.tsx unless a test needs it.
  Add the .ts extension to the localArtPlugin import in vite.config.ts.
- pnpm check and pnpm build pass; dist holds nothing from the art folder or
  picks file. Fresh clone without .artifacts: looks the same as main.
- Update docs/ARCHITECTURE.md.
- Final report: PR number, head commit, what changed, differences from this
  brief, which way the side frame faces, any pick that looks wrong (by role and
  index, not coordinates), local screenshot paths, check results. Mark ready
  only if everything is done. Stop every dev server and browser started.
