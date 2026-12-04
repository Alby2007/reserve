# HUD branch cash and staff button brief

Goal: two small HUD changes — the vault-cash readout becomes whole-branch physical cash, and the Staff button moves from the top bar into the bottom build hotbar with its own icon. UI-only.

Branch: `hud-branch-cash-staff-button` (brief already recorded here). One focused PR.

## Status checklist

- [ ] Top-bar readout shows branch cash (vault + desks + in-transit).
- [ ] Staff button lives in the bottom hotbar with its own symbol.
- [ ] Tests updated; browser captures.

## Spec 1 — branch cash readout

The top bar currently shows `Vault £X / £capacity`, which since the cash-logistics milestone under-reports the truth: money sitting in teller desks and being carried is invisible. Change the numerator to **total physical branch cash** — vault cash plus all per-counter desk cash plus anything in transit with a teller — so the player sees their real cash position at a glance.

- Derivation must come from the ledger/sim public interface, not parallel math that can drift — if a `getBranchCashBalance`-style derivation doesn't exist, add it to the sim honestly (small, pure) rather than summing ad hoc in the UI. Interface addition: declare it in the PR.
- The denominator stays vault capacity — it remains the capacity constraint. If the numerator can now exceed the denominator (desk cash doesn't count against vault capacity), that's correct and honest — don't clamp it; cash overflowing to reserves happens at the vault end as designed.
- Rename the label to match what it shows — `Cash` rather than `Vault` — since the old label would lie. Report the exact label chosen.
- Edge of Town / non-high-street: desk cash is zero there by design, so the readout degenerates to vault cash naturally — verify rather than assume.

## Spec 2 — staff button relocation

Move the **Staff** button out of the top bar and into the bottom build hotbar alongside Foundations/Walls & Doors/Flooring/Rooms/Objects/Remove, with its own little symbol in the same visual language as the existing hotbar icons.

- It is not a build tool — it opens the staff panel exactly as today — so make sure it doesn't arm/disarm like one unless that's genuinely the natural implementation; the panel-open behaviour must be unchanged. If the hotbar's structure assumes every button is a tool, report how that was reconciled.
- Icon: simple, readable at hotbar size, consistent with the existing glyph style (a person/figure motif is the obvious reading). Both art modes — it's UI chrome, unaffected.
- Keyboard shortcuts/panel semantics unchanged; update any hover text that references location.

## Verification

- Browser captures: the readout showing branch cash exceeding pure vault cash in a live game with desk money out (verify the number honestly against ledger state if practical); the relocated staff button opening the panel from the hotbar.
- Layout/CSS pinning tests updated per the established hudLayout pattern; `pnpm check` green.
