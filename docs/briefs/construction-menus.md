# Construction menu reorganisation brief

Goal: replace the flat construction toolbar with a Prison-Architect-inspired category rail and flyout menu system, organised for future content without adding placeholder systems or nearly empty tabs.

Branch: `construction-menus` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. Commit and push after each checkpoint, and open a draft PR after Checkpoint A. If context runs low, stop at a pushed checkpoint and say which.

This should be a game-package presentation milestone. It must not change simulation rules, command shapes, quote shapes, event shapes, save format or `SAVE_VERSION`.

## Status checklist

- [x] Brief recorded on `construction-menus`.
- [x] Checkpoint A: data-driven menu model, functional category rail/flyout, tool migration and unit tests.
- [x] Draft PR opened after Checkpoint A.
- [x] Checkpoint B: icons, detail panel, styling, responsive behaviour, keyboard/pointer interaction and browser verification.
- [x] Checkpoint C: documentation, final regression pass and ready PR.

## Agreed category organisation

Use this permanent top-level category order:

```text
Foundations | Walls & Doors | Flooring | Rooms | Objects | Remove
```

Map the existing tools exactly as follows:

| Category      | Entries                                           |
| ------------- | ------------------------------------------------- |
| Foundations   | Foundation                                        |
| Walls & Doors | Wall, Door, Vault door                            |
| Flooring      | Paving                                            |
| Rooms         | Banking hall, Vault, Office, Clear room           |
| Objects       | Teller counter, Chair, Desk, Filing cabinet, Safe |
| Remove        | Bulldoze, Demolish, Sell                          |

Important naming decisions:

- Keep the sim command and internal tool id `floor`/`build.floor` unchanged.
- Change the user-facing label of the current floor tool to exactly `Paving`.
- Keep `Demolish` as the entry label; its detail text must explain that it removes walls/doors while preserving foundation, floor and items.
- Keep `Sell` as the entry label rather than `Sell material`, because it sells items as well as wall/door materials.

Use sections inside a flyout where they clarify existing content, without introducing one-item tabs:

```text
Walls & Doors
  Walls: Wall
  Doors: Door, Vault door

Rooms
  Assign: Banking hall, Vault, Office
  Actions: Clear room
```

Do not render tab controls in this milestone. The other categories are too sparse for sections and may use a single grid.

Do not add Staff, Utilities, Quick Build, Planning, Logistics, Deployment, Intelligence or Emergencies categories. Do not add locked or empty placeholder entries. The menu data model should be extensible, but only real current tools are rendered.

## Flooring direction and scope control

The future flooring direction is a material/finish system: foundation buildings have an implied default interior finish, and later milestones may let players replace it with wood, carpet, tile or other indoor/outdoor surfaces with different properties. That future system is **not** part of this milestone.

Do not make any preparatory tile-schema change now:

- no `floorMaterial` or surface field;
- no change to `floor`, `foundation` or `build.floor` semantics;
- no save-version bump;
- no placeholder material constraints or pricing.

Adding unused schema now would be placeholder complexity. The correct preparation is only architectural: menu presentation must be data-driven and must not assume that `build.floor` will always be the only flooring entry. Today that tool is labelled `Paving` because, in the current rules, it only creates non-structural outdoor/aesthetic floor and does not create a building.

## Interaction model

Implement a slim permanent bottom category rail with a flyout menu above it.

Required behaviour:

- At most one category flyout is open at a time.
- Clicking a closed category opens its flyout.
- Clicking the open category closes it.
- Clicking a different category switches the open flyout.
- A visible close control and the Escape key also close the flyout.
- Selecting a tool activates that tool through the existing controller and closes the flyout.
- The active category is visually highlighted independently of the currently open category; opening a different category to browse it must not change the active tool.
- The rail also shows the active tool name. For item-placement tools it appends the current facing and `(R)` instead of the old permanent footer-facing text.
- Canvas input and existing tool behaviour are otherwise unchanged. In particular, this milestone does not add a neutral inspect/select mode and does not change right-drag panning, drag cancellation, item rotation or strict sell behaviour.
- Clicking the map while a flyout is open does not secretly reinterpret or suppress the click. The flyout is non-modal; it closes through selection, category toggle, close control or Escape. Do not add a full-screen invisible dismissal layer.

The active tool remains persistent after the flyout closes, as it does today. A future follow-up may consider a neutral inspect mode or right-click deselection, but that is out of scope here.

## Layout and visual design

Copy the useful Prison Architect organisation, not its exact art or inventory:

- slim bottom rail with icon + label category buttons;
- one floating flyout panel anchored above the bottom rail;
- large grid entries with a simple icon and text label;
- a detail area inside the flyout;
- visually clear active, hover and keyboard-focus states;
- dark management-game presentation consistent with Reserve, optionally using blueprint-like line icons/accents without copying PA assets.

The bottom rail should be meaningfully slimmer than the current always-expanded toolbar, so the canvas gains vertical space when no flyout is open. The rail itself must remain one row: at narrower widths use compact labels or horizontal scrolling rather than wrapping into a taller toolbar.

The flyout is anchored at the bottom-left above the rail rather than chasing the cursor. It must fit at 1280x720 without covering the whole plot. It may scroll internally if future content overflows. It should use a responsive width and remain usable at narrower desktop widths; do not let it overflow off-screen.

Use visually distinguishable icons for every category and entry. Prefer small inline SVG/CSS pictograms or another dependency-free implementation. Do not add an icon/font dependency and do not copy Prison Architect artwork. Icons may be simple schematic symbols, but entries must always retain text labels.

## Detail area

The flyout has a detail area driven by the hovered or keyboard-focused entry. When nothing is hovered/focused, it shows the first entry in the open category so the area is never blank.

Every entry needs concise presentation description copy. Critical meanings must be accurate:

- Foundation: creates a roofed building pad with floor and perimeter walls; exact cost depends on rectangle size and existing construction.
- Paving: lays outdoor non-structural paving only; it does not create a building.
- Bulldoze: destroys items, structures, floors, foundations and zoning in the dragged area with no refund.
- Demolish: removes walls/doors while preserving foundation, floor, items and zoning, with no refund.
- Sell: sells one item, wall or door component for half its removed value, rounded down.
- Doors/vault doors: explain that they are premiums applied to suitable existing wall tiles.

For simple fixed costs that are already exported by the sim, the detail area must show exact costs using those exported constants rather than hard-coded numbers. This includes paving, walls, door/vault-door premiums and placeable objects. Do not export new cost constants or create a sim catalog solely for this milestone. For shape-dependent construction such as foundations, qualitative copy plus the existing live cursor quote is sufficient.

For room entries, show the static requirement list using `requirementDefinitionsFor` or another existing public sim export. Do not duplicate room requirement text in the game package. The list may be compact and scrollable. `Clear room` only needs action description copy.

The detail area is informational only. It must not implement eligibility or pricing rules. Exact placement cost, refund and write-off feedback remain the job of the existing cursor quote.

## Utility controls and footer cleanup

Remove the current flat Build/Remove/Rooms/Items footer groups entirely; do not keep a duplicate old toolbar.

The category rail has construction categories on the left/center and a visually separated utility area on the right. Move the existing non-tool controls there rather than mixing them into categories:

- `Indoor` remains a view overlay toggle;
- `Export replay` remains a utility/debug action;
- neither opens a construction flyout;
- neither is counted as a build category.

The old standalone facing-status footer text is removed. Facing information appears in the active-tool summary only when an item-placement tool is active.

## Architecture requirements

- Replace `TOOL_GROUPS` with a data-driven build-menu definition or rework it into that form. Do not maintain two parallel menu organisations.
- Menu configuration may own presentation metadata: category order, labels, icons, descriptions, sections and tool membership.
- Menu configuration must not own simulation rules: eligibility, room requirements, pricing logic, refund/write-off behaviour or placement validation.
- `BuildTool` ids and command mapping remain unchanged unless a purely internal rename is clearly beneficial. `build.floor` remains the command for the Paving entry.
- Keep menu open/close and active-entry logic in pure testable helpers where practical rather than embedding all state transitions directly in JSX.
- Use real buttons with accessible names, keyboard focus states and appropriate `aria-pressed`/`aria-expanded` state.
- Do not add dependencies.
- Do not change `packages/sim` unless an unexpected integration defect is discovered. If any sim public interface change becomes necessary, stop and call it out explicitly in the PR.

## Checkpoint A: functional menu shell

Implement the functional replacement before visual polish:

- data-driven category/entry definitions matching the agreed mapping;
- bottom category rail;
- one-open-at-a-time flyout;
- sections for Walls & Doors and Rooms;
- select-tool-and-close behaviour;
- active category/tool state;
- Escape and close-control behaviour;
- relocation of Indoor/Export utility controls and facing summary;
- removal of the old flat toolbar.

Add or update unit tests so:

- the category order is exactly `Foundations`, `Walls & Doors`, `Flooring`, `Rooms`, `Objects`, `Remove`;
- every current `BuildTool` appears exactly once in the correct category;
- the current floor tool label is `Paving`;
- no forbidden placeholder category or tab appears;
- Walls & Doors uses wall/door sections and Rooms uses assign/action sections;
- category open/toggle/switch/close transitions behave correctly;
- selecting an entry produces the same tool id the old toolbar would have selected;
- the active tool summary and facing text are correct;
- utility controls are not treated as build categories.

Open a draft PR after this checkpoint.

## Checkpoint B: polish and browser verification

Add the visual and informational layer:

- dependency-free category and entry icons;
- grid layout and flyout styling;
- detail area with accurate descriptions;
- room requirements rendered from sim-exported definitions;
- fixed-cost detail text derived from existing exported constants where shown;
- responsive behaviour and focus/hover/active states;
- any pure helper tests needed for detail-panel model logic.

Browser verification is required. Use a real browser/Puppeteer session at 1280x720 and verify:

1. the slim category rail fits on one row and gives the canvas more vertical space than the old toolbar;
2. each of the six categories opens the correct flyout and only one flyout is open at a time;
3. Walls & Doors and Rooms show their sections without tab controls;
4. entries have readable icons plus labels at 1280x720;
5. the detail area updates on hover/focus and room requirements remain readable;
6. selecting Foundation, Paving, a room and an object activates the correct existing tool and closes the flyout;
7. object placement still rotates with R and the active-tool summary shows the facing;
8. Bulldoze/Demolish/Sell still produce their existing cursor quotes and ghosts, including the moved-sell no-sale behaviour;
9. Escape and the close control close the flyout;
10. Indoor and Export replay still work and are visually separated from build categories;
11. the flyout does not overflow vertically or horizontally at 1280x720;
12. the menu remains usable at a narrower desktop width, approximately 800px, even if labels compress or the flyout layout stacks.

Also verify that no regression occurs in normal canvas interaction: drag a foundation, place a small object, use sell click-only protection and cancel a drag with the right mouse button.

## Checkpoint C: docs and finish

- Update `docs/ARCHITECTURE.md` so the browser-interface section describes the category rail/flyout model instead of the old flat toolbar.
- Update `docs/DESIGN.md` with the player-facing category organisation and the Paving/foundation distinction.
- Make sure the docs explicitly state that future flooring materials are out of scope and that no tile schema preparation was added.
- Update this brief's status checkboxes as work completes.
- Audit that the old toolbar copy/components are not left behind as dead duplicate UI.

## Done when

- `pnpm check` passes.
- `pnpm build` passes.
- CI is green.
- The PR is marked ready but not merged.
- The browser verification in Checkpoint B is actually performed.
- The PR description includes a summary, test plan, explicit note that there are no new dependencies, and an interface note covering:
  - no sim public-interface change;
  - no command, quote or event shape change;
  - `SAVE_VERSION` remains 20;
  - no tile-schema or flooring-material preparation was added;
  - this is presentation-only except for internal game-package menu state/components.
- Stress and pace do not need to be rerun unless simulation code is unexpectedly changed; if they are not rerun, say why.

## Out of scope

- Floor material/finish schema, default interior wood, replacement-floor commands, walk-speed effects or indoor/outdoor material constraints.
- New construction materials, floor types, room types, objects, staff types or unlockable content.
- Locked menu entries or placeholder future categories.
- Tabs inside flyouts.
- Staff, Utilities, Quick Build, Planning, Logistics, Deployment, Intelligence or Emergencies menus.
- A neutral inspect/select tool, right-click deselection or number-key menu shortcuts.
- Persistent/pinned flyout behaviour.
- Simulation rule, command, quote, event or save-format changes.
- Copying Prison Architect art assets.

## Report back

Report the PR link, head commit, test counts, browser evidence at both tested widths, exact interface confirmation, documentation changes, any dead code removed, and anything that differs from this brief.
