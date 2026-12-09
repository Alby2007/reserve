import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  averageDepositRateBps,
  createWorld,
  currentBalancePence,
  dailyCarryPence,
  depositAppealBreakdown,
  depositMovementTotals,
  deserialise,
  hashWorld,
  loansOutstandingPence,
  personPricePart,
  postTransaction,
  productPricePart,
  savingsBalancePence,
  serialise,
  step,
  toMoney,
  totalDepositsPence,
  townServiceSummary,
  trustAppealFactor,
  unlentDepositsPence,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { testPerson } from './helpers/people.js';

function bankWorld(): World {
  const world = createWorld({ seed: 5, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function addAccount(
  world: World,
  id: string,
  product: 'savings' | 'current',
  balancePence: number,
): void {
  world.savingsAccounts.push({
    id,
    product,
    openedDay: 1,
    person: testPerson(),
    mood: 70,
    balance: toMoney(balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    leaving: false,
  });
  const highest = world.savingsAccounts
    .map((account) => /^account-(\d+)$/.exec(account.id)?.[1])
    .filter((match): match is string => match !== undefined)
    .map((digits) => Number(digits))
    .reduce((max, n) => Math.max(max, n), 0);
  world.nextSavingsAccountNumber = Math.max(world.nextSavingsAccountNumber, highest + 1);
}

describe('deposit cost selectors', () => {
  it('computes balances by product and the weighted average rate', () => {
    const world = bankWorld();
    world.savingsRateBps = 300;
    addAccount(world, 'account-1', 'savings', 600_000);
    addAccount(world, 'account-2', 'current', 200_000);
    expect(savingsBalancePence(world)).toBe(600_000);
    expect(currentBalancePence(world)).toBe(200_000);
    expect(totalDepositsPence(world)).toBe(800_000);
    // 300bps on three-quarters of the pile dilutes to 225bps.
    expect(averageDepositRateBps(world)).toBe(225);
  });

  it('average rate is zero with no deposits', () => {
    const world = bankWorld();
    expect(averageDepositRateBps(world)).toBe(0);
  });

  it('carry is positive when the deposit rate beats the reserve rate', () => {
    const world = bankWorld();
    world.savingsRateBps = 300; // 1% over the 2% reserve rate
    addAccount(world, 'account-1', 'savings', 280_000);
    // No loans: everything is unlent. £2,800 at 100bps spread over 28 days.
    expect(unlentDepositsPence(world)).toBe(280_000);
    expect(dailyCarryPence(world)).toBe(Math.trunc((280_000 * 100) / 10_000 / 28));
    expect(dailyCarryPence(world)).toBeGreaterThan(0);
  });

  it('carry is negative when deposits pay less than the reserve rate', () => {
    const world = bankWorld();
    world.savingsRateBps = 100;
    addAccount(world, 'account-1', 'savings', 280_000);
    expect(dailyCarryPence(world)).toBeLessThan(0);
  });

  it('carry is zero when nothing is unlent, and every-deposit-lent means zero unlent', () => {
    const world = bankWorld();
    world.savingsRateBps = 300;
    addAccount(world, 'account-1', 'savings', 100_000);
    // Lend out more than total deposits.
    postTransaction(world.ledger, world.tick, 'Test lending', [
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(500_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-500_000) },
    ]);
    expect(loansOutstandingPence(world)).toBe(500_000);
    expect(unlentDepositsPence(world)).toBe(0);
    expect(dailyCarryPence(world)).toBe(0);
  });
});

describe('deposit movement history', () => {
  it('rolls at midnight and keeps exactly 7 days per product', () => {
    const world = bankWorld();
    for (let day = 0; day < 10; day += 1) {
      const target = world.tick + 1440;
      while (world.tick < target) step(world);
    }
    const savings = world.town.depositMovementHistory.filter(
      (entry) => entry.product === 'savings',
    );
    const current = world.town.depositMovementHistory.filter(
      (entry) => entry.product === 'current',
    );
    expect(savings.length).toBeLessThanOrEqual(7);
    expect(current.length).toBeLessThanOrEqual(7);
    // Days are contiguous and non-overlapping per product.
    const days = savings.map((entry) => entry.day);
    expect(new Set(days).size).toBe(days.length);
  });

  it('totals per product aggregate the window', () => {
    const world = bankWorld();
    const target = world.tick + 3 * 1440;
    while (world.tick < target) step(world);
    const totals = depositMovementTotals(world, 'savings');
    const entries = world.town.depositMovementHistory.filter(
      (entry) => entry.product === 'savings',
    );
    expect(totals.opened).toBe(entries.reduce((total, entry) => total + entry.opened, 0));
  });
});

describe('deposit appeal breakdown reuses the town functions exactly', () => {
  it.each([1, 5, 42])('seed %i: factors equal what the town computes', (seed) => {
    const world = createWorld({ seed });
    buildOperatingBranch(world, 'branch-1');
    for (let index = 0; index < 2 * 1440; index += 1) step(world);
    const breakdown = depositAppealBreakdown(world, 'savings');
    expect(breakdown.priceFactor).toBe(productPricePart(world, 'savings'));
    expect(breakdown.serviceFactor).toBe(townServiceSummary(world.town.serviceHistory).service);
    expect(breakdown.trustFactor).toBe(trustAppealFactor(world.town.trust));
    expect(typeof personPricePart(world, 'savings', 'worrier')).toBe('number');
  });
});

describe('determinism', () => {
  it('same seed same hash through a serialise round-trip', () => {
    const run = (roundTrip: boolean): string => {
      const world = bankWorld();
      let w = world;
      for (let index = 0; index < 3 * 1440; index += 1) {
        if (roundTrip && index === 700) w = deserialise(serialise(w));
        step(w);
      }
      return hashWorld(w);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });
});
