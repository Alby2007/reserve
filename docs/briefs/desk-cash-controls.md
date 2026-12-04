# Brief: player-facing desk-cash controls (capacity/float per counter)

## Context

The autopsy review of the service-collapse run concluded that the capacity-slider
GUI milestone "looks less like polish and more like a missing core mechanic": the
player has no lever on the desk-cash band. The band-retune milestone (prerequisite —
must merge first) fixes the constants and, critically, produces the measured
transaction-size distributions that should inform sane slider ranges. This milestone
gives the player the lever — deliberately second, so its ranges are evidence-backed
rather than exporting a design bug to the player.

## Signed direction

- Player-facing control of desk-cash capacity (and float — see open question below)
  per teller counter.
- The per-counter settings data model already exists (capacity/float were designed
  as data in the cash-logistics milestone precisely so this is a UI-mostly change).
  Honor that: no new sim semantics beyond exposing what exists.

## Open design questions — implementer investigates and proposes, owner signs at review

1. **What exactly is controllable**: capacity only, float only, or both? Proposal
   guidance: both, but as independent inputs with validation that float < capacity
   and mid-band restoration remains coherent. If the settings model couples them,
   disclose and propose the cleanest honest version.
2. **UI placement**: the counter inspect/hover already shows cash — the natural
   home is a counter-selected panel or an extension of the existing hover/inspect
   surface. Implementer proposes the lightest option consistent with existing UI
   patterns (no new chrome systems); the Bank tab is the wrong home since settings
   are per-counter.
3. **Input shape**: stepped values (e.g. £250 or £500 steps) rather than freeform —
   consistent with fee/rate controls elsewhere. Ranges derived from the retune
   milestone's measurements, stated in the PR.
4. **Live edits**: changing capacity below current desk cash must not strand or
   destroy cash — money is never created or destroyed by a settings change. Specify
   honest behavior: the desk simply sits over-capacity until normal overflow logic
   drains it (no forced trip spawn — investigate and disclose what emerges).

## Required changes

- Settings commands (`counter.set-capacity` or however the existing settings
  machinery is shaped — investigate first) validated through the usual command
  path: rejections for invalid values, no mutation on failure.
- UI to read/write them per counter.
- Serialization: per-counter settings already persist; verify and pin.
- Docs update per the standing rule.

## Explicitly out of scope

- No re-tuning of constants (done in the prerequisite).
- No vault-capacity controls — desk band only.
- No automation (auto-reorder thresholds, standing instructions).

## Verification

- Unit pins: validation bounds, float<cap coherence, live-edit edge cases.
- Browser evidence: adjust a counter's band mid-game, show the new values governing
  subsequent trip behavior.
- Full `pnpm check` green.
