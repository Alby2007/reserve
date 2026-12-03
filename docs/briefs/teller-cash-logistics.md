# Teller cash logistics brief

Goal: physicalise desk cash — teller counters hold real money, deposits fill them, withdrawals drain them, and tellers must physically walk cash to/from the vault through a slow-opening vault door. This is a major sim behaviour and economy change; declare it prominently in the PR per `AGENTS.md`.

Branch: `teller-cash-logistics` (brief already recorded here). One focused PR — it is large; do not sprawl beyond what is written here.

## Status checklist

- [x] Desk cash as real ledger money with float/capacity rules.
- [x] All four trip types implemented with movement and timing.
- [x] Vault door as the first functional door (slow open, quick close, held open while occupied).
- [x] Safe open/close timings.
- [x] Ledger honesty: per-counter accounts plus cash-in-transit.
- [x] Numbers validated against the pace harness; stress green.
- [x] Save migration story stated; regression tests throughout.

## User-signed design decisions

1. **Minimum float**: each teller desk keeps a minimum operating amount at all times — the float is never ferried back during overflow trips.
2. **Withdrawal fetch**: if a withdrawal exceeds what the desk holds, the teller fetches the difference **plus** the desk refill back to minimum.
3. **End of day**: tellers automatically empty desks into the vault before leaving for the night.
4. **Morning**: tellers refill desks to the minimum operating amount when they arrive.
5. **Overflow**: when deposits push the desk to capacity, the teller transfers the excess (everything above the float) to the vault.
6. **Emergence raw**: no softening of simultaneous trips, full-vault deadlocks or missing-vault deadlock — service halts and the player fixes the layout/capacity/staffing. Do not special-case any of it.
7. **Capacity as data**: desk capacity/float live as explicit world data, designed so a future GUI slider is a UI-only change. Not the GUI itself — future milestone.
8. **Functional door class**: the vault door is the first functional door — it blocks passage while closed/opening. Most future doors stay cosmetic; this is a distinct class, not a new default for doors.

## Proposed numbers — USER SIGN-OFF REQUIRED BEFORE IMPLEMENTING

One tick = one in-game minute; customer service 4–10 min; patience 15–30 min. Proposal:

- **Desk capacity £2,000, minimum float £500** — both per-counter, stored as data.
- **Vault door: 6 min to open, 2 min to close** — and it must remain open while anyone is inside the vault, closing only once empty.
- **Safe: 4 min to open, 1 min to close.**

Rationale: worst-case transfer overhead ~13 min when everything starts closed — a large fraction of one patience budget, making trips genuinely costly, but the held-open vault door means back-to-back trips amortise. Implementer must measure the real transaction-size distribution and walking times in the harness and report whether these values produce the intended rhythm (transfer every handful of customers per teller, queues that strain but don't collapse); if measurement says otherwise, come back with evidence rather than silently re-tuning.

## Required design shape

**Ledger honesty**: desk cash is real money — one ledger account per counter, plus a cash-in-transit account (or per-teller carried amount) so the double-entry invariant holds at every step including mid-walk. Deposits post into the desk account, not the vault; withdrawals pay out of the desk. The vault-capacity/overflow-to-reserves logic still applies at the vault end. Audit every existing money movement that assumed vault-direct settlement and update honestly — the design doc says withdrawals are paid only from the vault today; that doc and its tests will need careful revision.

**Trips**: implement as staff states layered on the existing movement system — the teller leaves the chair (counter becomes unstaffed exactly as when they leave for any reason), walks to the vault, waits at the vault door while it opens, enters, waits at the safe while it opens, transfers, quick-closes, walks back, resumes. All four trip types (overflow, fetch, morning refill, evening emptying) share the walking mechanism. Interactions with shift end, firing, and mid-trip events must be explicit and honestly reported.

**Vault door functional gating**: closed vault doors block movement; opening is triggered by someone needing passage and takes the slow time; the door holds open while anyone occupies the vault room; close is quick once empty. This is now sim state with serialization — cosmetic derivation no longer applies to vault doors (ordinary doors stay cosmetic). `SAVE_VERSION` decision: this one probably warrants a bump — state the reasoning either way in the PR; old saves have no desk-cash accounts, so either migration or rejection must be explicit.

**Safe interaction**: safes take their own open/close times while the teller stands at them. Closing the safe is very quick, closing the door much quicker than opening — both relative ordering requirements are user-signed.

## Verification requirements

- Determinism and serialization round-trips mid-trip (teller walking with cash, door half-open).
- Regression tests: float never ferried, fetch difference-plus-refill arithmetic, evening emptying/morning refill, ledger invariant throughout, vault door blocking/held-open logic, deadlock emergence unchanged (no softening).
- **Pace harness is mandatory and must include queue/patience impact evidence** — compare against pre-change baseline honestly: expect some pace cost; report the magnitude.
- Stress harness green; harness layouts may need vault-proximity rethinking — report what changed.
- Browser evidence: teller visibly walking cash to the vault, waiting at the slow door, safe interaction, queue forming behind an absent teller.
