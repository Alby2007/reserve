import { describe, expect, it } from 'vitest';

import { createWorld, hashWorld, step } from '@reserve/sim';
import {
  stripBankRunState,
  stripEmergencyLenderState,
  stripInsolvencyState,
  stripLivelihoodState,
  stripMoneyFiguresState,
  stripRivalState,
} from './helpers/stripInsolvency.js';

// These pins lock the exact hash output for fixed worlds. The determinism
// infrastructure's value is cross-version comparability — before/after evidence
// in refactors depends on the same world always producing the same hash — so the
// algorithm's output is frozen here, not merely checked for internal consistency.
// If either pin fails, either world semantics or the hash function changed;
// neither may change silently.
// Pin history (why values legitimately change):
// - cash-collection milestone: the chart of accounts gained `transit-fees` at
//   creation (zero balance), so even a fresh world's serialization differs.
//   No behavior changed for worlds that never ship cash; the pins below are
//   the post-account-addition values, verified deterministic across runs.
// - borrower-population milestone: world creation now draws the latent borrower
//   pool (300 borrowers) from the seeded PRNG and serializes it, so both the byte
//   stream and every downstream draw differ. Verified deterministic across runs;
//   the pins below are the post-population values.
// - credit-memory milestone: creation additionally draws each borrower's hidden
//   creditworthiness, shifting the byte stream again.
// - recoveries milestone: borrowers gain hidden means, the world gains credit
//   and local-economy generator state plus pending recoveries, and the chart of
//   accounts gains recoveries. The legacy customer/town generator stream itself
//   is deliberately unchanged. Verified deterministic; pins updated.
// - risk-pricing milestone: the flat loan rate becomes three band rates and
//   regulator last-lift day enters the world, so the hash input
//   changes even before any notice is lifted;
//   cumulative per-band lending statistics enter the world, so the hash input
//   changes even before any command runs. The legacy generator draw order is
//   deliberately unchanged. Verified deterministic; pins updated.
// - staff-pool milestone: candidate state and staff cosmetic looks enter the
//   world, so both pins changed even though pool commands never consume the
//   legacy customer/town stream.
// - staff-portrait-menu milestone: the neutral staff-name list expanded from 8
//   to 60 entries. Draw count and ordering are unchanged, but the chosen names
//   are different world bytes, so only the name-dependent pins move.
// - standing-cash-rule milestone: branches gain a disabled cashPolicy record; behaviour without the rule is unchanged (verified against main via stripped-field hashes in tests/cashPolicy.test.ts)
// - loan-size-by-means milestone: population-borrower loan asks now scale with
//   hidden means and the local economy, the world gains loanBandCapsPence, and
//   applications record requestedAmount alongside the offered amount. The
//   single amount draw per application is preserved, so legacy walk-in draws
//   are unchanged, but population asks resolve to different amounts. Verified
//   deterministic across runs; pins updated.
// - cash-warnings milestone: branches gain the display-only withdrawal-history
//   fields (withdrawnTodayPence and the seven-entry withdrawnHistoryPence), so
//   the serialization bytes change while no behaviour does — verified against
//   main via stripped-field hashes in tests/withdrawalHistory.test.ts and
//   byte-identical pace output. Pins updated for the shape change only.
// - regulator-choice milestone: the world gains regulatorEnabled. Nothing else
//   moved: with the flag stripped, both worlds hash exactly to the previous
//   pins, verified by the stripped-flag regression test below. Pins updated.
// - insolvency milestone: the world gains `insolvency` and each staff member
//   `unpaidDays`. With both stripped, the previous pins (38260408347804dd,
//   816072f447a5efd6) reproduce exactly, and with regulatorEnabled stripped too
//   the two before them do. Pins updated.
// - emergency-lender milestone: the world gains `emergencyLender` and a zero
//   `loans-seized` ledger account. With both stripped, the previous pins
//   (55d65b8dfd575594, 38b047615ed1b6c9) reproduce exactly, and with the
//   insolvency state stripped too the three generations before them do.
// - bank-runs milestone: the world gains `bankRun` and the two closing-queue
//   peak figures (counting only account-closing customers; renamed from the
//   first draft's withdrawal-queue fields when the counting narrowed). With
//   them stripped, the previous pins
//   (ce3a3c3b21b59cbb, fc140287cadd5238) reproduce exactly — these two worlds
//   have no customers, so no news, queue or cap behaviour can fire and the
//   shape change alone moves the pins. Behavioural neutrality when the rules
//   are zeroed is by construction: noteBadNews returns before mutating when its
//   cost is zero, the queue loss is guarded by `queueLoss > 0`, and the leaver
//   cap is flat when both shares are equal — none of the three paths consumes
//   a PRNG draw, so a zeroed-rules run is bit-identical to legacy. The PR
//   verifies that once against a worktree of main; the pace suites (63 pins,
//   scenarios with customers) reproduce unchanged.
// - local-downturns milestone: the world gains `livelihoodShocks` and the
//   `livelihoodPrng` stream, and every person gains a `livelihood`. The
//   livelihood draws consume only their own stream and every shock mechanic
//   draws only the shock stream, so a game without shocks is bit-identical to
//   one where the machinery does not exist; the two pinned worlds end before
//   the first midnight, so no inception draw has even happened in them. With
//   the livelihood state stripped, the previous pins (2e3ae612f4793241,
//   afede0bf47ff7df2) reproduce exactly. Pins updated for the shape change.
//   Within the same PR the rumour-caution roll gained its own stream so the
//   shock schedule cannot depend on player behaviour; the state shape gained
//   `cautionPrng` and the pins moved again (stripped pins unmoved).
// - living-rival milestone: the town gains `rival` (the society's own stream,
//   offer and season tallies), `log` and `rivalCurrentAccountFeePence`, and
//   every account gains `lastPartMoveDay`. Castlegate's rolls draw only from
//   its dedicated stream, and the pinned worlds end before the first
//   midnight, so no review, offer or part-move roll has even happened in
//   them. With the rival state stripped, the previous pins (19b68f459eb3879b,
//   867ed7d6c0e05d50) reproduce exactly. Pins updated for the shape change.
// - daily-profit milestone: the world gains `moneyFigures` — the per-day
//   income/expense balance snapshots. The state is derived by reading ledger
//   balances only: it consumes no PRNG draws and nothing in the simulation
//   reads it back, so behaviour is bit-identical by construction. With the
//   record stripped, the previous pins (015edfbce47f1b26, f0e7cc596b226fbd)
//   reproduce exactly. Pins updated for the shape change only.
describe('hashWorld pinned values', () => {
  it('hashes a fresh seed-1 world to the pinned value', () => {
    expect(hashWorld(createWorld({ seed: 1 }))).toBe('006c9361a5d445de');
  });

  it('hashes a stepped seed-1 world to the pinned value', () => {
    const world = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(world);
    expect(hashWorld(world)).toBe('04bdbea6b83fac45');
  });

  it('reproduces the pre-profit pins exactly when only the money figures are stripped', () => {
    expect(hashWorld(stripMoneyFiguresState(createWorld({ seed: 1 })))).toBe('015edfbce47f1b26');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripMoneyFiguresState(stepped))).toBe('f0e7cc596b226fbd');
  });

  it('reproduces the pre-rival pins exactly when only the rival state is stripped', () => {
    expect(hashWorld(stripRivalState(createWorld({ seed: 1 })))).toBe('19b68f459eb3879b');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripRivalState(stepped))).toBe('867ed7d6c0e05d50');
  });

  it('reproduces the pre-downturn pins exactly when only the livelihood state is stripped', () => {
    expect(hashWorld(stripLivelihoodState(createWorld({ seed: 1 })))).toBe('2e3ae612f4793241');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripLivelihoodState(stepped))).toBe('afede0bf47ff7df2');
  });

  it('reproduces the pre-run pins exactly when only the bank-run state is stripped', () => {
    expect(hashWorld(stripBankRunState(createWorld({ seed: 1 })))).toBe('ce3a3c3b21b59cbb');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripBankRunState(stepped))).toBe('fc140287cadd5238');
  });

  it('reproduces the pre-lender pins exactly when the lender state is stripped', () => {
    expect(hashWorld(stripEmergencyLenderState(createWorld({ seed: 1 })))).toBe('55d65b8dfd575594');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripEmergencyLenderState(stepped))).toBe('38b047615ed1b6c9');
  });

  it('reproduces the pre-insolvency pins exactly when the insolvency state is stripped', () => {
    const fresh = stripInsolvencyState(createWorld({ seed: 1 }));
    expect(hashWorld(fresh)).toBe('38260408347804dd');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripInsolvencyState(stepped))).toBe('816072f447a5efd6');
  });

  it('reproduces the previous pins exactly when the new flag is stripped', () => {
    // Proof that only the flag moved: deleting regulatorEnabled reproduces the
    // pre-flag pins exactly. Kept as regression evidence for cross-version
    // comparisons, in the style of tests/cashPolicy.test.ts.
    const strip = (world: object): object => {
      const clone = stripInsolvencyState(world as never) as unknown as Record<string, unknown>;
      delete clone['regulatorEnabled'];
      return clone;
    };
    expect(hashWorld(strip(createWorld({ seed: 1 })) as never)).toBe('8e0e0726617aa0ef');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(strip(stepped) as never)).toBe('4d876cdc865e16ec');
  });
});
