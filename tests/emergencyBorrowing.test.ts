import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  decideLoanApplication,
  deserialise,
  emergencyBorrowingLimitPence,
  getEmergencyBorrowingOwed,
  getNetWorthBalance,
  getReservesBalance,
  hashWorld,
  localEconomyEmergencyStigmaTrustCost,
  postTransaction,
  replay,
  serialise,
  step,
  toMoney,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { stripInsolvencyState } from './helpers/stripInsolvency.js';
import { paceBankCommands } from '../scripts/paceBank.ts';

// Determinism snapshot hashes for the pace-bank scenario below, captured
// through the stripping pipeline in stripSnapshotState. This is not a parity
// comparison with main: the values have been recaptured after intentional
// behaviour changes, and the strip removes far more than the emergency
// facility's own state. What the pin proves: the stripped projection of this
// scenario is unchanged since capture, so a behaviour change in any state
// that survives stripping breaks it.
// Pin history: first captured on main (03a4daa) by
// .artifacts/emergency/captureEmergencyParity.ts. The wall price cut (£500
// to £350) intentionally changed construction costs, so the pace bank
// capitalises less and every downstream balance differs from day 1.
// Re-captured by .artifacts/wallprice/captureParity.ts, which reproduced the
// previous pins exactly at the old price first.
// Town-register milestone: replacing the borrower pool with the persistent
// 2,000-resident register reseated creation-time draws and every downstream
// sequence. The values below were re-captured after that migration with
// exactly this scenario and stripping pipeline; they are within-version
// regression pins, not cross-version evidence.
// Town-register follow-up: newcomers now arrive banking with Castlegate and
// flip only when the first account opens, instead of carrying the affiliation
// from the arrival moment. Behaviour is unchanged — the seeds 1-10 harness
// parity is exact — but the affiliation field is hashed state, so capture
// points inside the arrival-to-opening window (three of fifteen: 1:day4,
// 4:day1 and 4:day4 in every ladder) moved; the other twelve pins are
// bit-identical to the migration's captures.
// Castlegate-lends milestone: the society now lends off-screen and in-market
// residents choose a lender, so loan demand splits from the first day and
// credit memory entries carry lender tags. Behaviour diverges genuinely and
// pervasively — every capture point in the ladder moves, with no selective
// subset to point at. Re-captured with exactly this scenario and stripping
// pipeline; within-version regression pins, not cross-version evidence.
// Castlegate-lends final tuning: the society's normal rates settled at
// 7.5%/9.5% after the measurement programme, which changes its acceptance
// behaviour and therefore the resident-level memory state the strip leaves
// in place — every capture point moves again. Re-captured with exactly this
// scenario and stripping pipeline; still within-version regression pins.
// Resident-money milestone: wages, spending, standing orders and reasoned
// counter visits replace the random holder traffic, so every capture point
// moves — the midnight money movement and the new visit mix reseat every
// downstream draw from day 1. Re-captured with exactly this scenario and
// stripping pipeline; still within-version regression pins.
// Wages-followup milestone: borrowers now protect every repayment falling due
// before their next payday, not just the one tonight, so midnight spending
// and cash withdrawals diverge wherever a loan is outstanding. Behaviour
// moves genuinely and selectively — the stripped projections cannot reproduce
// the pre-followup values, and the pins are within-version regression pins
// re-captured with exactly this scenario and stripping pipeline.
// Auto-cash milestone: the standing cash rule and withdrawal notices now
// start enabled in auto, and these scenarios leave the default in place —
// the snapshot is today's game, so the rule now acts inside it: ordering up
// when the vault is thin, sweeping down past the busy-day floor, booking
// large withdrawals a day ahead once the weekly check re-reads the
// threshold. Behaviour moves genuinely — every capture point in the ladder
// moves. Re-captured with exactly this scenario and stripping pipeline;
// within-version regression pins, not cross-version evidence.
const SNAPSHOT_HASHES: Record<string, string> = {
  '1:day1': 'd3743134921b2083',
  '1:day2': '538d3d0d56529919',
  '1:day3': '28bf0d7df6e6bfec',
  '1:day4': '40f0e85b1e842b5b',
  '1:day5': 'dbc3f9081dc844e8',
  '3:day1': '55ad6fc1870b7da0',
  '3:day2': '812c61e5f2ec99d6',
  '3:day3': '82e7404a0f27ec29',
  '3:day4': '4b5373957ce569b3',
  '3:day5': '3c7d36f729e017bf',
  '4:day1': 'b032f33cd6e5a105',
  '4:day2': 'bc5e118d9a1c8cc3',
  '4:day3': '1079f195508bbdb3',
  '4:day4': '7c6ef7070ff2c175',
  '4:day5': '8b4a30f7b6fb6142',
};

function send(world: World, command: Command): SimEvent[] {
  return applyCommand(world, command);
}

function accept(commandEvents: SimEvent[]): void {
  const rejection = commandEvents.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined && rejection.type === 'command.rejected') {
    throw new Error(`unexpected rejection: ${rejection.reason}`);
  }
}

function rejectionReason(world: World, command: Command): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection === undefined || rejection.type !== 'command.rejected') {
    throw new Error(`expected rejection for ${command.type}`);
  }
  return rejection.reason;
}

/** A world with a synthetic £1,000 loan book posted through the ledger. */
function worldWithLoans(outstandingPence: number, seed = 7): World {
  const world = createWorld({ seed });
  postTransaction(world.ledger, world.tick, 'Test loan book', [
    { accountId: ACCOUNT_IDS.loans, amount: toMoney(outstandingPence) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - outstandingPence) },
  ]);
  world.loans.push({
    id: 'loan-1',
    amount: toMoney(outstandingPence),
    outstanding: toMoney(outstandingPence),
    rateBps: 700,
    termDays: 28,
    assessment: 'low',
    pricingBand: 'low',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: 28,
    baseDefaultChance: 0.02,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
  });
  world.nextLoanNumber = 2;
  return world;
}

// What the snapshot strips, in total: stripInsolvencyState removes the whole
// later-feature cascade — the insolvency record and staff unpaidDays, the
// emergency lender's record and loans-seized ledger account, the bank-run
// record and closing-queue peaks, all livelihood state, and all living-rival
// state — and the deletions below remove the free-run flag, the regulator
// record and pending sim events, the withdrawal-notice bookkeeping, the
// deposit-movement and refusal-recovery records, the daily cash limit and
// the per-account cash tally. The snapshot is today's game with the listed
// state deleted, and the pins above are captures of exactly this projection.
function stripSnapshotState(world: World): World {
  const clone = structuredClone(stripInsolvencyState(world));
  delete (clone as unknown as Record<string, unknown>)['regulatorEnabled'];
  for (const figures of [clone.customerFiguresToday, clone.customerFiguresYesterday]) {
    delete (figures as unknown as Record<string, unknown>)['withdrawalsServed'];
    delete (figures as unknown as Record<string, unknown>)['withdrawalsBooked'];
    delete (figures as unknown as Record<string, unknown>)['withdrawalsLimited'];
  }
  delete (clone.town as unknown as Record<string, unknown>)['lastRefusalDay'];
  delete (clone.town as unknown as Record<string, unknown>)['depositMovementHistory'];
  delete (clone.town as unknown as Record<string, unknown>)['depositMovementToday'];
  delete (clone as unknown as Record<string, unknown>)['nextWithdrawalBookingNumber'];
  delete (clone as unknown as Record<string, unknown>)['dailyCashLimit'];
  delete (clone as unknown as Record<string, unknown>)['pendingSimEvents'];
  delete (clone as unknown as Record<string, unknown>)['regulator'];
  for (const branch of clone.branches) {
    const record = branch as unknown as Record<string, unknown>;
    delete record['noticeThreshold'];
    delete record['withdrawalBookings'];
  }
  for (const account of clone.savingsAccounts) {
    delete (account as unknown as Record<string, unknown>)['cashPaidTodayPence'];
  }
  return clone;
}

function stepToMidnight(world: World): void {
  do {
    step(world);
  } while (world.tick % 1440 !== 960);
}

describe('emergency borrowing limit', () => {
  it('is zero with no loans', () => {
    const world = createWorld({ seed: 1 });
    expect(emergencyBorrowingLimitPence(world)).toBe(0);
    expect(rejectionReason(world, { type: 'reserves.borrow', amountPence: 10_000 })).toMatch(
      /above the current limit of £0\.00/,
    );
  });

  it('is the security value of the loan book minus what is owed', () => {
    const world = worldWithLoans(100_000);
    expect(world.loans[0]!.pricingBand).toBe('low');
    expect(emergencyBorrowingLimitPence(world)).toBe(60_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
    expect(emergencyBorrowingLimitPence(world)).toBe(40_000);
  });

  it('rejects non-multiples of £100, non-positive and above-limit amounts', () => {
    const world = worldWithLoans(100_000);
    expect(rejectionReason(world, { type: 'reserves.borrow', amountPence: 15_000 })).toMatch(
      /multiple of £100\.00/,
    );
    expect(rejectionReason(world, { type: 'reserves.borrow', amountPence: 0 })).toMatch(
      /positive integer/,
    );
    expect(rejectionReason(world, { type: 'reserves.borrow', amountPence: -5_000 })).toMatch(
      /positive integer/,
    );
    expect(rejectionReason(world, { type: 'reserves.borrow', amountPence: 70_000 })).toMatch(
      /above the current limit/,
    );
    // Rejections mutate nothing.
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
    expect(emergencyBorrowingLimitPence(world)).toBe(60_000);
  });

  it('reads zero when the owed amount outlives a shrinking loan book', () => {
    const world = worldWithLoans(100_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 50_000 }));
    world.loans[0]!.outstanding = toMoney(40_000);
    expect(emergencyBorrowingLimitPence(world)).toBe(0);
  });
});

describe('emergency borrowing draws and repayments', () => {
  it('moves reserves and the liability exactly, and net worth does not move', () => {
    const world = worldWithLoans(200_000);
    const reservesBefore = getReservesBalance(world);
    const worthBefore = getNetWorthBalance(world);
    accept(send(world, { type: 'reserves.borrow', amountPence: 30_000 }));
    expect(getReservesBalance(world)).toBe(reservesBefore + 30_000);
    expect(getEmergencyBorrowingOwed(world)).toBe(30_000);
    expect(world.ledger.balances[ACCOUNT_IDS.centralBankBorrowing]).toBe(-30_000);
    expect(getNetWorthBalance(world)).toBe(worthBefore);

    const events = send(world, { type: 'reserves.repay', amountPence: 10_000 });
    accept(events);
    expect(getReservesBalance(world)).toBe(reservesBefore + 20_000);
    expect(getEmergencyBorrowingOwed(world)).toBe(20_000);
    expect(getNetWorthBalance(world)).toBe(worthBefore);
    const repaid = events.find((event) => event.type === 'reserves.repaid');
    expect(repaid).toMatchObject({ amountPence: 10_000, owedPence: 20_000 });
  });

  it('rejects repayments above what is owed or above reserves', () => {
    const world = worldWithLoans(200_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
    expect(rejectionReason(world, { type: 'reserves.repay', amountPence: 30_000 })).toMatch(
      /above the £200\.00 owed/,
    );
    // Drain reserves below the owed amount; repayment must then be rejected.
    world.ledger.balances[ACCOUNT_IDS.reserves] = toMoney(5_000);
    expect(rejectionReason(world, { type: 'reserves.repay', amountPence: 10_000 })).toMatch(
      /above the £50\.00 in reserves/,
    );
    expect(rejectionReason(world, { type: 'reserves.repay', amountPence: 0 })).toMatch(
      /positive integer/,
    );
  });
});

describe('emergency borrowing interest', () => {
  it('accrues daily at 800 basis points a year with the shared rounding', () => {
    const world = worldWithLoans(400_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 100_000 }));
    // £1,000 owed at 800bps over a 28-day year: numerator 100000 x 800 = 80,000,000
    // over denominator 280,000 -> 285 remainder 200,000 on day one, then the
    // remainder carries: 286, 285, 286, 286 ... pinned exactly below.
    const expected: number[] = [];
    let remainder = 0;
    for (let day = 0; day < 6; day += 1) {
      const numerator = 100_000 * 800 + remainder;
      expected.push(Math.floor(numerator / 280_000));
      remainder = numerator % 280_000;
    }
    expect(expected).toEqual([285, 286, 286, 285, 286, 286]);
    for (const daily of expected) {
      const expenseBefore = world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0;
      stepToMidnight(world);
      expect(world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest]).toBe(
        expenseBefore + daily,
      );
    }
    // Net worth fell by exactly the interest paid: the cost is real.
    expect(getEmergencyBorrowingOwed(world)).toBe(100_000);
  });

  it('capitalises the shortfall when reserves cannot cover the day', () => {
    const world = worldWithLoans(400_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 100_000 }));
    // Leave only 100 pence of reserves: the day-one charge of 285 pays 100
    // from reserves and capitalises 185 into the amount owed. The synthetic
    // loan book is dropped so its midnight repayments cannot refill reserves.
    world.loans.length = 0;
    world.ledger.balances[ACCOUNT_IDS.reserves] = toMoney(100);
    stepToMidnight(world);
    expect(getReservesBalance(world)).toBeGreaterThanOrEqual(0);
    expect(getReservesBalance(world)).toBe(0);
    expect(getEmergencyBorrowingOwed(world)).toBe(100_000 + 185);
    expect(world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest]).toBe(285);
  });

  it('charges nothing once fully repaid and resets the remainder', () => {
    const world = worldWithLoans(400_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 100_000 }));
    stepToMidnight(world);
    const expenseAfterFirstNight = world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest];
    expect(expenseAfterFirstNight).toBeGreaterThan(0);
    accept(send(world, { type: 'reserves.repay', amountPence: 100_000 }));
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
    stepToMidnight(world);
    expect(world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest]).toBe(
      expenseAfterFirstNight,
    );
    expect(world.emergencyBorrowingInterestRemainder).toBe(0);
  });
});

describe('the lending freeze', () => {
  it('declines every application with the emergency reason while owed, and counts it', () => {
    const world = worldWithLoans(200_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
    const before = world.lendingFiguresToday.declinedEmergencyBorrowing;
    const application = decideLoanApplication(world);
    expect(application.result).toBe('declined');
    expect(application.reason).toBe('emergency-borrowing');
    expect(world.lendingFiguresToday.declinedEmergencyBorrowing).toBe(before + 1);
  });

  it('lifts the moment the owed amount reaches zero', () => {
    const world = worldWithLoans(200_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
    accept(send(world, { type: 'reserves.repay', amountPence: 20_000 }));
    expect(getEmergencyBorrowingOwed(world)).toBe(0);
    const before = world.lendingFiguresToday.declinedEmergencyBorrowing;
    decideLoanApplication(world);
    expect(world.lendingFiguresToday.declinedEmergencyBorrowing).toBe(before);
  });
});

describe('stigma', () => {
  it('costs trust by the economy condition on the first draw only', () => {
    for (const [condition, cost] of [
      ['strong', 0],
      ['steady', 0],
      ['soft', 5],
      ['slump', 15],
    ] as const) {
      const world = worldWithLoans(200_000);
      world.town.trust = 80;
      world.localEconomy.condition = condition;
      const events = send(world, { type: 'reserves.borrow', amountPence: 10_000 });
      accept(events);
      expect(world.town.trust).toBe(80 - cost);
      const borrowed = events.find((event) => event.type === 'reserves.borrowed');
      expect(borrowed).toMatchObject({ trustCostApplied: cost, owedPence: 10_000 });
      // A second draw in the same episode carries no further stigma.
      const again = send(world, { type: 'reserves.borrow', amountPence: 10_000 });
      accept(again);
      expect(world.town.trust).toBe(80 - cost);
      expect(again.find((event) => event.type === 'reserves.borrowed')).toMatchObject({
        trustCostApplied: 0,
      });
    }
  });

  it('applies again on a fresh episode after full repayment, clamped at zero', () => {
    const world = worldWithLoans(200_000);
    world.town.trust = 12;
    world.localEconomy.condition = 'slump';
    accept(send(world, { type: 'reserves.borrow', amountPence: 10_000 }));
    expect(world.town.trust).toBe(0);
    accept(send(world, { type: 'reserves.repay', amountPence: 10_000 }));
    world.town.trust = 50;
    accept(send(world, { type: 'reserves.borrow', amountPence: 10_000 }));
    expect(world.town.trust).toBe(35);
  });

  it('exposes the condition table next to the other local-economy factors', () => {
    expect(localEconomyEmergencyStigmaTrustCost('strong')).toBe(0);
    expect(localEconomyEmergencyStigmaTrustCost('steady')).toBe(0);
    expect(localEconomyEmergencyStigmaTrustCost('soft')).toBe(5);
    expect(localEconomyEmergencyStigmaTrustCost('slump')).toBe(15);
  });
});

describe('determinism and serialization', () => {
  it('makes no PRNG draws on a draw or a repayment', () => {
    const world = worldWithLoans(200_000);
    const before = {
      prng: { ...world.prng },
      credit: { ...world.creditPrng },
      economy: { ...world.localEconomy.prng },
    };
    accept(send(world, { type: 'reserves.borrow', amountPence: 10_000 }));
    accept(send(world, { type: 'reserves.repay', amountPence: 5_000 }));
    expect(world.prng).toEqual(before.prng);
    expect(world.creditPrng).toEqual(before.credit);
    expect(world.localEconomy.prng).toEqual(before.economy);
  });

  it('serialises the owed amount and the interest remainder bit-identically', () => {
    const world = worldWithLoans(400_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 100_000 }));
    stepToMidnight(world);
    const restored = deserialise(serialise(world));
    expect(getEmergencyBorrowingOwed(restored)).toBe(getEmergencyBorrowingOwed(world));
    expect(restored.emergencyBorrowingInterestRemainder).toBe(
      world.emergencyBorrowingInterestRemainder,
    );
    expect(restored.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest]).toBe(
      world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest],
    );
  });

  it('serialises applications declined with the emergency reason', () => {
    const world = worldWithLoans(200_000);
    accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
    decideLoanApplication(world);
    const application = world.loanApplications[world.loanApplications.length - 1];
    expect(application?.reason).toBe('emergency-borrowing');
    const restored = deserialise(serialise(world));
    expect(restored.loanApplications.length).toBe(world.loanApplications.length);
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('same seed and same commands produce the same hash', () => {
    const run = () => {
      const world = worldWithLoans(200_000, 11);
      accept(send(world, { type: 'reserves.borrow', amountPence: 20_000 }));
      for (let index = 0; index < 2000; index += 1) step(world);
      accept(send(world, { type: 'reserves.repay', amountPence: 20_000 }));
      for (let index = 0; index < 500; index += 1) step(world);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });
});

describe('determinism snapshot with the facility never used', () => {
  it('reproduces the captured snapshot hashes with later-feature state stripped, 3 seeds x 5 days', () => {
    for (const seed of [1, 3, 4]) {
      const world = createWorld({ seed, plotId: 'edge-of-town' });
      for (const command of [
        ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
        { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
        { type: 'service.set', service: 'current', enabled: true },
        { type: 'loans.set-strictness', strictness: 'loose' },
        { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' },
      ] as Command[]) {
        send(world, command);
      }
      for (let day = 1; day <= 5; day += 1) {
        while (world.tick < day * 1440) step(world);
        // The comparison is only meaningful with Castlegate frozen: these seeds
        // are chosen because no offer fires inside the window, and reviews
        // cannot happen before day 7, so the society never acts in them.
        expect(world.town.rival.offer).toBeNull();
        expect(world.town.rivalSavingsRateBps).toBe(200);
        expect(hashWorld(stripSnapshotState(world))).toBe(SNAPSHOT_HASHES[`${seed}:day${day}`]);
      }
    }
  }, 240_000);
});

describe('emergency borrowing replay', () => {
  it('a replay containing borrow and repay verifies to the same hash', () => {
    const config = { seed: 7, plotId: 'edge-of-town' } as const;
    const world = createWorld(config);
    const setup: Command[] = [
      ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
      { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'service.set', service: 'personal-loans', enabled: true },
      { type: 'loans.set-band-rate', band: 'high', rateBps: 1000 },
      { type: 'loans.set-band-rate', band: 'medium', rateBps: 800 },
      { type: 'loans.set-band-rate', band: 'low', rateBps: 700 },
      { type: 'loans.set-strictness', strictness: 'loose' },
    ];
    const commandLog: { tick: number; command: Command }[] = [];
    for (const command of setup) {
      send(world, command);
      commandLog.push({ tick: 0, command });
    }
    // Step until the loan book is big enough to borrow against, then draw and
    // repay inside the recorded run.
    while (world.tick < 960 * 45 && emergencyBorrowingLimitPence(world) < 20_000) {
      step(world);
    }
    expect(emergencyBorrowingLimitPence(world)).toBeGreaterThanOrEqual(20_000);
    const borrowTick = world.tick;
    const borrow: Command = { type: 'reserves.borrow', amountPence: 20_000 };
    send(world, borrow);
    commandLog.push({ tick: borrowTick, command: borrow });
    for (let index = 0; index < 2000; index += 1) step(world);
    const repay: Command = { type: 'reserves.repay', amountPence: 10_000 };
    send(world, repay);
    commandLog.push({ tick: world.tick, command: repay });
    for (let index = 0; index < 2000; index += 1) step(world);
    const result = replay(config, commandLog, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  }, 240_000);
});
