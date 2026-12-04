# Desk cash hover text brief

Goal: hovering a teller counter shows how much cash the desk currently holds as a fraction of its capacity, so the player can see transfer trips coming before they happen. Tiny UI-only milestone.

Branch: `desk-cash-hover` (brief already recorded here). One focused PR.

## Status checklist

- [x] Counter hover shows current desk cash / capacity.
- [x] Tests updated; browser capture.

## Spec

- Extend the existing counter hover text (the one that currently reads e.g. `Counter — works as a teller counter`) with the desk's cash position in the form `Cash £850.00 / £2,000.00`, using the existing money formatting.
- `getDeskCashBalance` is already exported from the sim's public interface and capacity is data (`DESK_CASH_CAPACITY_PENCE` until the GUI milestone makes it per-counter editable — read whichever the world exposes, not a hardcoded copy).
- Show the line for teller counters only — office desks hold no cash. If the hover already distinguishes counter states (usable/unusable), the cash line simply appends regardless; it is information, not a validity signal.
- Edge cases to handle honestly: a counter with zero cash reads `£0.00 / £2,000.00`; if desk-cash somehow has no meaning on Edge of Town or pre-logistics saves, verify what the ledger returns and report — zero is the honest answer either way.
- No sim changes; no layout restructuring — one line of hover content.

## Verification

- Unit-test the text composition if it lives in a pure helper (the established `previewText` pattern); browser capture of a hover mid-game showing a partial fill, plus one after a deposit-heavy spell showing near-full if convenient — one capture suffices if not.
- `pnpm check` green.
