# Staff portrait menu evidence

Part 3 implementation evidence: candidate portraits, local-art fallback, cosmetic names and gameplay parity.

## Sprite grouping inspection

The runtime `.artifacts/people-picks.json` contains only `note`, `sheet`, `cellPx`, `frames`, and flat per-role arrays under `roles`. It has no sex, presentation, age or other grouping metadata, and no grouping keys for the game to consume. Visual inspection of the locally available staff picks shows a mixture of masculine- and feminine-presenting sprites, but inferring labels from pixels would invent art metadata that the repository is forbidden to contain. Part 3 therefore uses one expanded neutral name list and no presentation group. The list has 60 unique neutral names. The sim still performs exactly one name draw per generated candidate; only the cardinality of the cosmetic choice changed.

## Portrait mapping

Staff walking sprites now use `cosmeticPeopleLookIndex(look, rolePickCount)`, a game-layer modulo mapping of the sim-owned cosmetic look. Candidates and hired people use the same mapping for menu portraits, so a hired person's portrait and walking sprite match. Customers still use their previous id-hash visual choice because customers do not own a cosmetic look. The sim never interprets `look`.

## Cosmetic hash movement

The two intentional world-hash pins moved only because generated candidate names changed when the neutral name list expanded:

- fresh seed-1 world: `101dbdf8df633b9e` -> `7b6d14f16cf9bb44`
- after 50 steps: `81a61e41c168f2d5` -> `f3a75f66d993bfcf`

No save-format field changed, so `SAVE_VERSION` remains 24. Regression tests verify candidate hire/pass consume no world-stream draws and legacy role-only hiring still consumes exactly one name draw.

## Visual verification

At a 960x700 browser viewport with local art present, the staff panel fit at the right without covering the opening checklist. It showed three teller and three loan-officer portrait slots in stable order, rarity-coloured borders, whole front-facing pixelated sprites, and 8-day labels. Hovering a portrait showed name, capitalised rarity, role, both labelled stat bars with numbers, wage/day, days left and the required plain-language descriptions; the fixed-position card opened leftwards inside the viewport. Selecting a portrait enabled Hire and Pass; hiring cleared selection, emptied the slot, showed its refill text, and created a hired row with the same small sprite.

With art switched off, all visible candidate and hired portraits became flat rarity-coloured boxes with initials. The local picks file was then temporarily hidden and the game reloaded with art enabled: the same six initials fallbacks appeared while the rest of the flat-coloured world continued to render. The file was restored byte-identically afterwards. Empty slots remained dim dashed boxes with "Arriving in N days".

## Economic parity

The all-50 balanced day-56 medians reproduce exactly:

- Edge of town: -£14,511.78
- High Street: -£19,118.30

The complete 20-combination `pnpm pace` output is byte-identical to the saved clean-main output after stripping shell wrapper lines (`cmp` exit 0). Stress, check and build results are recorded in the PR report.
