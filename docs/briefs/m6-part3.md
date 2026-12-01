# M6 part 3 brief: Customer personalities

## Status checklist

- [ ] Checkpoint A: named people, personalities, pending-visit propagation, bargain blend and impatient patience.
- [ ] Draft PR opened after Checkpoint A.
- [ ] Checkpoint B: holder mood, per-account leaving chances and nightly mood recovery.
- [ ] Checkpoint C: payday/market/quiet calendar and weather multipliers for routine and loan visits.
- [ ] Checkpoint D: always-visible day/weather, customer hover people data, personality/mood town counts and loans-off notice.
- [ ] Checkpoint E: save version 16, regression/stress/pace coverage, docs, verification and ready PR.

## Checkpoint A: people

- Each deposit account belongs to a named person with personality and mood.
- Personalities: ordinary, loyal, bargain, impatient, worrier.
- At least 40 first names and 40 surnames; duplicates allowed.
- Joiner person data is decided at midnight and follows pending visit -> customer -> account.
- Bargain hunters react twice as strongly to price; product joiner counts use the specified blended price part.
- Joiner personality weights are ordinary 60, loyal 10, impatient 10, worrier 10 and bargain weighted by bargain price part.
- Loan applicants get flat-weight name/personality on arrival.
- Impatient people have 0.6 times normal patience, rounded up.

## Checkpoint B: mood and leaving

- Mood is per account, integer 0-100, starting at 70.
- Apply all specified service, refusal, closing, loyal-halving and nightly +1 recovery rules.
- Replace nightly total/random leaver selection with per-account chances and a per-product 15% cap.
- Leaving still applies while services are off; accounts already leaving stay flagged.
- Midnight order: trust/service, leaving rolls, mood recovery.

## Checkpoint C: busy and quiet days

- Day modulo 7: day 3 market x1.15, day 5 payday x1.4, otherwise x0.9.
- Weather is fine x1.05 (85%) or bad x0.75 (15%).
- World stores today's and tomorrow's weather and advances/draws at midnight.
- Calendar and weather multiply routine account and loan visits only, never joiners or leavers.

## Checkpoint D: screen

- Always-visible today/tomorrow day type and weather.
- Customer hover shows name, personality, account-holder mood band and existing purpose.
- Town panel shows personality and mood-band counts.
- Lending panel explains when personal loans are switched off.
- Fits 1280x720.

## Checkpoint E: tests and finish

- Bump `SAVE_VERSION` to 16; validate all new state and replay.
- Cover all requested personality, mood, calendar, weather, patience and determinism cases.
- Stress validates people fields and mood range.
- Report savings-only pace ranges and the both-products run with unhappy/fed-up counts.
- Update architecture/design docs.
- Finish only when check, build, CI and default stress pass; mark ready but do not merge.
