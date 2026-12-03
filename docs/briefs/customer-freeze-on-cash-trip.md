# Customer freeze during cash trips — bug brief

Goal: fix the confirmed live defect — when a teller leaves their desk for a cash trip, customers freeze in place wherever they are instead of continuing to behave sensibly.

Branch: new branch `fix-customer-freeze` off latest `main`. Regression test first per project convention.

## Status checklist

- [x] Failing regression test reproducing the freeze.
- [x] Root cause fixed; suite green.
- [x] Browser verification of correct behaviour.

## Confirmed evidence (user-reported, live game)

Screenshot shows two customers frozen mid-journey — one on the pavement, one near the plot edge — while the teller is away on a cash trip. Customers stop moving entirely wherever they are, including customers still walking in who never reach the bank.

## Expected behaviour

A teller absence must never freeze anyone. Sensible specifics, matching the machinery that already exists:

- Customers **walking in** keep walking — to their queue position or counter as normal; the unstaffed-wait tolerance (`CUSTOMER_UNSTAFFED_WAIT_TICKS`, 10 min) only governs how long they tolerate waiting once there.
- Customers **in queue** wait and burn the unstaffed patience, then give up and leave as they already do for other absences.
- Customers **mid-service** when the teller steps away: service pauses and resumes on return, or the customer waits with the same tolerance — match whatever already happens when a teller leaves for shift end, since that path presumably worked before cash trips existed. Investigate and state what the coherent rule is.
- The freeze is especially wrong for walkers-outside-the-bank, since they cannot even see that the counter is unstaffed yet.

## Investigation starting points

- The unstaffed machinery already exists: `unstaffedSinceTick` is set at `customers.ts` ~933/981 with the 10-tick tolerance, so this is a defect in how the cash-trip absence interacts with the customer state machine — not missing machinery. Key question: does the cash-trip departure mark the counter unstaffed the same way shift-end/leaving does? The trip uses a new staff state — check everywhere customer logic keys off teller presence/at-chair status rather than the staffed-counter derivation.
- Check whether walking-in customers re-target or stall when `counterId`'s usability changes mid-walk, and whether mid-service interruption (`interruptService`) is or isn't invoked for trip departures.
- Reproduce deterministically in a test: staff a counter, queue/walk customers, trigger a desk-cash trip, assert every customer keeps moving or waits-with-purpose — nobody's position stays constant for N ticks while not queuing/being-served/waiting-with-tolerance.

## Verification

- The regression test fails before the fix and passes after — mandatory.
- `pnpm check` green; stress harness green.
- Browser evidence: teller leaves for a cash trip with customers inbound — they keep walking, queue, and either get served on the teller's return or give up honestly. Capture or describe with positions.
