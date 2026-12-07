# Staff candidate pool evidence

Part 2 implementation evidence: deterministic candidate slots, hire/pass timing, pool-stream independence and harness parity.

## Placeholder timing constants

One game day is 1,440 ticks. At 1x this is 288 real seconds (4.8 minutes); at 4x it is 72 real seconds (1.2 minutes).

| constant            |      game days | approximate real time at 1x | approximate real time at 4x |
| ------------------- | -------------: | --------------------------: | --------------------------: |
| candidate expiry    |              8 |                38.4 minutes |                 9.6 minutes |
| refill after hire   | 2 + jitter 0-2 |            9.6-19.2 minutes |             2.4-4.8 minutes |
| refill after pass   | 3 + jitter 0-3 |           14.4-28.8 minutes |             3.6-7.2 minutes |
| refill after expiry | 2 + jitter 0-2 |            9.6-19.2 minutes |             2.4-4.8 minutes |

All four timing values are explicitly provisional and uncalibrated. Day-boundary semantics are pinned in tests: a candidate arriving on day D is available through D+7 and leaves at the midnight beginning D+8; a refill day R is filled at the midnight beginning R.

## Generation and independence

- Every new world starts with exactly three teller and three loan-officer candidates.
- Candidate ids are `candidate-N`, generated from a dedicated serialized xorshift stream seeded with `seed ^ 0x51f15eed`.
- The fixed pool draw order is rarity, profile mean/split, cosmetic look, then name. Refill jitter is drawn when the slot is vacated.
- The pool never draws from `world.prng` or `creditPrng`.
- Unit evidence passes all visible candidates at tick 0, steps 100 ticks, and verifies every non-pool world field is exactly equal to an untouched same-seed world.

## Economic independence measurement

The all-50 staff baseline was rerun with the reduced measurement grid used by PR #76/#77: balanced style, flat 700 bps, normal strictness, seeds 1-3, both plots, day 56. Harness: the existing `scripts/loanBookWorker.ts` style runner, driven with six explicit balanced-style tasks (seeds 1-3 x both plots) after building `@reserve/sim`; each run is 80,160 ticks. No harness rule or economic constant was changed.

| plot         | seed results, operating profit through day 56 |          median | required PR #76/#77 median |
| ------------ | --------------------------------------------- | --------------: | -------------------------: |
| Edge of town | -£19,145.63 / -£14,511.78 / -£10,648.01       | **-£14,511.78** |            **-£14,511.78** |
| High Street  | -£19,118.30 / -£44,463.13 / -£11,737.98       | **-£19,118.30** |            **-£19,118.30** |

Both medians match exactly.

## Regression and anti-cycling evidence

`tests/staffPool.test.ts` verifies:

- initial slot counts, unique ids/names, in-range ratings and curve-exact wages;
- exact copied identity, rarity, ratings, look and wage on candidate hire;
- hire/pass refill windows and midnight arrival boundaries;
- unknown, expired and double-argument hire rejection without mutation;
- expiry after eight full days and expiry refill delay;
- save/load/replay round-trips mid-delay and with candidates;
- strict malformed-pool rejection;
- rarity frequencies near 60/28/10/2 over 10,000 deterministic draws;
- no legacy-state disturbance when only pass commands are used.

The anti-cycling test passes all three teller candidates on day 1, verifies no replacement exists before day 4 (the minimum pass delay), then repeatedly passes every visible candidate through day 10. It enforces the theoretical maximum cohort count `3 x (1 + floor((day - 1) / 3))`; with minimum jitter this permits at most the initial cohort plus replacements on days 4, 7 and 10. The test passes.

## Pace parity

`pnpm pace` was run for the complete 20-combination harness output. After stripping the single shell wrapper line, `.artifacts/pace-part2.out` is byte-for-byte identical to the clean-main baseline `.artifacts/pace-main.out` (`cmp` exit 0; 26 output lines). The output covers both plots, seeds 1-5, savings-only and savings+current configurations.

## Harness compatibility

`staff.hire` role-only and explicit-profile forms remain deliberate dev/harness seams for pace, stress and statistics scripts. The HUD no longer exposes them; player-facing controls send `candidateId` or `staff.pass`. `scripts/staffStats.ts` continues to compile against the same profile seam. Its Part 1 evidence file has only a note that the wage curve moved; historical figures were not edited.
