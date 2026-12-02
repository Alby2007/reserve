# Teller counter staff-side flip brief

Goal: invert the teller counter's facing semantics — the staff side becomes the side the counter faces, and customers approach from the opposite side. Sprite art mapping stays exactly as-is (user decision, made with the carved-front consequence explicit).

Branch: `counter-staff-side-flip` from latest `main`. Read `AGENTS.md` first. Do not overwrite unrelated user work. Declare the sim behaviour change in the PR per `AGENTS.md` interface rules.

## Status checklist

- [x] Brief recorded on `counter-staff-side-flip`.
- [x] Sim semantics inverted everywhere counter facing derives interaction geometry, with regression tests.
- [x] Fixtures, stress/pace harnesses, docs updated; verification evidence gathered.
- [x] Browser behaviour verified and PR opened ready for review.

## Agreed semantics (user decisions, already made)

For a counter facing **south** after this change (all other facings rotate correspondingly):

- the **staff** side is south: the chair belongs one tile south of either footprint tile, and the teller works there;
- the **customer** side is north: the interaction tile is one tile north of the anchor, and the queue extends northward from it;
- the exact inversion of today's arrangement.

The **sprite mapping does not change**: facing south still renders the south frame, east still mirrors west, and so on. The user chose this knowing the carved desk front then faces the staff side — do not "fix" the art to match, and do not flip the placement ghost arrow either; both stay consistent with the stored facing value.

Scope is the **teller counter only**. Office/loan desk semantics are unchanged.

## Where the semantics live

Every derivation flows from `facingOffset(counter.facing)` in a handful of places — all must invert consistently:

- `packages/sim/src/staff.ts` usability derivation: customer tile currently `counter + offset`, chair search at `tile − offset` per footprint tile.
- `packages/sim/src/staff.ts` `tellerCounterStatus` hover reasons: same pattern duplicated for hover text — invert in step with the derivation (they must never disagree).
- `packages/sim/src/rooms.ts` `counterSides` and the either-half staff-side logic: room requirement evaluation.
- `packages/sim/src/customers.ts` `counterInfoUncached`: the interaction tile `first` and the queue stepping direction. Note the queue extends away from the counter into the customer side — after the inversion it must extend into the _new_ customer side, which means the stepping direction inverts too. Implement it however is cleanest (for example a customer-side direction negated from the facing offset), but the observable geometry must match the agreed semantics exactly.

Prefer a shared expression of the counter's customer/staff sides over parallel sign flips at each site if the existing code structure allows it without wider refactoring; follow the codebase's current factoring either way.

Requirement and hover **text** stays unchanged — `A chair is on the staff side of a teller counter`, `no chair behind the counter` and friends name no directions and remain true.

## Compatibility decision

`SAVE_VERSION` stays **20**, following the wide-counter precedent, and the PR description must state the consequences plainly:

- old saves load, but every previously staffed counter becomes unstaffed (its chair is now on the customer side) until the player re-arranges;
- old replays are not expected to reproduce the same outcomes.

## Tests and fixtures

- Update or add sim regression tests pinning the new geometry for at least one horizontal and one vertical facing: customer interaction tile, chair validity on the new staff side (both footprint halves), chair rejection on the old staff side, queue direction extending into the new customer side.
- Update existing fixtures that place chairs/counters (rooms arrangements, wide-counter regression tests, m4/m6 suites as needed) — honestly, preserving each fixture's intent, not mechanically sign-flipping into degenerate layouts.
- Update the stress and pace harness bank layouts so chairs sit on the new staff side; rerun both. Stress must PASS. Compare pace against the post-wide-counter baseline and report honestly — the geometry is inverted but structurally similar, so results should be broadly comparable; say if they are not.

## Browser verification

In a real 1280x720 browser session, art on:

1. Build a banking hall, place a south-facing counter, and place a chair **south** of it (the new staff side): hover shows the counter staffed/working once a teller is hired; the same chair placed north does not staff it. Capture the staffed state.
2. Open for business and confirm customers queue on the **north** side of the counter. Capture the queue.
3. Confirm the counter art is unchanged — south-facing still renders the south frame, carved front toward the staff side, exactly as decided. Capture it.
4. Rotate a counter with R before placement and confirm the staff/customer sides track the new semantics through all four facings.

## Honest-report clause

This is a deliberate inversion of a consistent system, not a fix for inconsistency — the old arrangement matched the sprite art. Report anything that reads strangely in-game as a result (teller visually behind the carved front, queue direction surprises, arrow/cartography confusion) without trying to correct it back.
