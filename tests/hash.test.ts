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

// These pins lock the exact hash output for fixed worlds. They are
// same-version regression pins: if one fails, current world semantics, the
// fixed-step trajectory, the strip helpers, or the hash function changed;
// none may change silently. The algorithm's output is frozen here, not merely
// checked for internal consistency.
// Pin history (why values legitimately change). Entries through daily-profit
// record the cross-version stripping ladder as it existed at those milestones;
// they are not claims about the current values. The final entry explains why
// that ladder cannot continue across the register migration.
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
//   pins, verified at that milestone by a stripped-flag regression test. Pins updated.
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
// - resident-money milestone: the world gains `moneyFlows` — the per-resident
//   cash, wage, spending and standing-order state behind reasoned counter
//   visits. The machinery runs at midnight, so the two pinned worlds (fresh,
//   and fifty ticks into day one) never exercise it: with `moneyFlows`
//   deleted, the previous pins (6947c6be4b0dc506, 37015bb020c2b731) reproduce
//   exactly, verified in this PR. Pins updated for the shape change only.
// - wages-followup milestone: new games now open with current accounts
//   enabled, so `services.current` is true at creation. The pinned worlds end
//   before the first midnight, so neither the repayment reserve nor the new
//   visit kinds can fire in them: with `moneyFlows` deleted and
//   `services.current` flipped back to false, the previous pins
//   (6947c6be4b0dc506, 37015bb020c2b731) reproduce exactly, verified in this
//   follow-up. Pins updated for the creation change only.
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
// - town-register milestone: the invented borrower pool is replaced by
//   Ashcombe's persistent register of 2,000 uniquely named residents. The
//   register reseats every seeded draw sequence in world generation, so no
//   stripping can reproduce the pre-register pins. The cross-version
//   comparability ladder ends here. Every pin in this file, including every
//   stripped-world pin, is a same-version regression pin recaptured at the
//   register milestone and verified deterministic across runs.
//
// Castlegate-lends milestone: the society lends off-screen and residents
// choose a lender, so the fifty-tick windows diverge from their first ticks
// and even fresh worlds carry the new state shape — per-band rival rates,
// the society's empty loan book, the lender-choice stream and lender-tagged
// memory. Every pin was re-captured at this milestone, then re-captured once
// more at the milestone's final tuning (the society's normal rates moved
// with measurement — the rates live in town data, so a fresh world's hash
// moves with them). The rival-stripped pins did not move at the re-tuning:
// the strip removes the rate state along with the book, evidence the strip
// cascade is complete.
//
// - auto-cash milestone: the standing cash rule and withdrawal notices now
//   start enabled in auto, so a fresh branch carries the auto flags and the
//   £3,000-£6,000 floor band instead of a disabled zero-band record. The
//   pinned worlds end before the first 08:00 cash cycle, so the rule never
//   acts in them: with the branch cash state reset to the pre-change shape
//   (disabled zero band, disabled £20 notice threshold, no auto flags), the
//   previous plain pins (ed48dbc0a0e30918, 53d3c45d674a19bf) reproduce
//   exactly, verified in this PR. Pins updated for the shape change only.
//
// The stripped-world tests therefore pin the exact output of each current
// strip cascade for this version only. They catch drift in either the world or
// the strip helper; they do not claim reproduction of any pre-register hash.
describe('hashWorld pinned values', () => {
  it('hashes a fresh seed-1 world to the pinned value', () => {
    expect(hashWorld(createWorld({ seed: 1 }))).toBe('5660f3b016ff5a91');
  });

  it('hashes a stepped seed-1 world to the pinned value', () => {
    const world = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(world);
    expect(hashWorld(world)).toBe('92a506fc1ccc7f2c');
  });

  it('pins the hash with the money figures stripped', () => {
    expect(hashWorld(stripMoneyFiguresState(createWorld({ seed: 1 })))).toBe('c8969c381c4fcf99');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripMoneyFiguresState(stepped))).toBe('6606433e9c4df044');
  });

  it('pins the hash with the rival state stripped', () => {
    expect(hashWorld(stripRivalState(createWorld({ seed: 1 })))).toBe('8e2a0ef7fd375353');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripRivalState(stepped))).toBe('f510bf0170359a04');
  });

  it('pins the hash with the livelihood state stripped', () => {
    expect(hashWorld(stripLivelihoodState(createWorld({ seed: 1 })))).toBe('2d1b0bda21b12149');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripLivelihoodState(stepped))).toBe('3e2c46ebc02475d0');
  });

  it('pins the hash with the bank-run state stripped', () => {
    expect(hashWorld(stripBankRunState(createWorld({ seed: 1 })))).toBe('84502fbc5060cc1b');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripBankRunState(stepped))).toBe('d5be47e2e02a712a');
  });

  it('pins the hash with the lender state stripped', () => {
    expect(hashWorld(stripEmergencyLenderState(createWorld({ seed: 1 })))).toBe('ee3c658ec9d217e6');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripEmergencyLenderState(stepped))).toBe('87ad9e68ab9a0591');
  });

  it('pins the hash with the insolvency state stripped', () => {
    const fresh = stripInsolvencyState(createWorld({ seed: 1 }));
    expect(hashWorld(fresh)).toBe('100b21fce4f88de3');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(stripInsolvencyState(stepped))).toBe('97f9c41195091122');
  });

  it('pins the hash with the insolvency cascade and regulator flag stripped', () => {
    // Regression pin for stripInsolvencyState plus the regulator flag. This is
    // same-version evidence only: it cannot reproduce pre-flag pins across the
    // register migration.
    const strip = (world: object): object => {
      const clone = stripInsolvencyState(world as never) as unknown as Record<string, unknown>;
      delete clone['regulatorEnabled'];
      return clone;
    };
    expect(hashWorld(strip(createWorld({ seed: 1 })) as never)).toBe('8353ebb725460381');
    const stepped = createWorld({ seed: 1 });
    for (let index = 0; index < 50; index += 1) step(stepped);
    expect(hashWorld(strip(stepped) as never)).toBe('2d67922d84c790ec');
  });
});
