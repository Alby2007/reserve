# Reserve design context

Reserve (working title) is a 2D top-down management game about running a bank, inspired by
Prison Architect's building style. The player starts with a flat plot and a small budget,
draws buildings, and fills them with items to make valid rooms.

The player runs a small regional bank in a fictional British town. They choose accounts and
rates, lend out deposits, and try to survive bank runs if cash runs short. Later milestones may
add a regulator with licence tiers, a rival bank, a limited local population, and expensive
plots in busier areas. All branches share one balance sheet.

The intended tone is light tycoon on top with believable banking underneath. The simulation
should therefore remain legible and deterministic even when the presentation becomes more
playful.

## Milestone 0 scope

M0 provides only the foundation:

- deterministic time at one tick per in-game minute;
- a seeded world and reproducible hashing/replay;
- a double-entry ledger with opening capital;
- one debug spending command;
- a headless runner;
- a browser shell with flat ground, a HUD, speed controls, and the debug spend control.

Grid, camera, building, rooms, items, people, pathfinding, banking products, interest, art,
audio, menus, and mobile support are deliberately out of scope.
