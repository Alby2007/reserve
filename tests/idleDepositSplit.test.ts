import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  DAYS_PER_YEAR,
  RESERVE_ANNUAL_RATE_BPS,
  applyCommand,
  createWorld,
  dailyCarryPence,
  getReservesBalance,
  postTransaction,
  toMoney,
  unlentDepositsPence,
  type World,
} from '@reserve/sim';
import { splitIdleCarryPence } from '../scripts/idleSplit.ts';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { allocateResidentOwner } from './helpers/residents.js';

/** A world with a controllable deposit mix: both products, direct ledger
 *  deposits, and a reserves pile so the unlent money sits where it earns.
 *  No loans, so the whole deposit pile is unlent. */
function fixtureWorld(options: {
  savingsPence: number;
  currentPence: number;
  reservesPence: number;
  savingsRateBps?: number;
}): World {
  const world = createWorld({ seed: 5, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  applyCommand(world, {
    type: 'savings.set-rate',
    rateBps: options.savingsRateBps ?? 200,
  });
  let accountNumber = 0;
  for (const [product, amount] of [
    ['savings', options.savingsPence],
    ['current', options.currentPence],
  ] as const) {
    if (amount === 0) continue;
    accountNumber += 1;
    const ledgerId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
    const deposit = postTransaction(world.ledger, world.tick, `Test ${product} deposit`, [
      { accountId: 'cash-branch-1', amount: toMoney(amount) },
      { accountId: ledgerId, amount: toMoney(-amount) },
    ]);
    expect(deposit.ok).toBe(true);
    const owner = allocateResidentOwner(world, 'ordinary', product);
    world.savingsAccounts.push({
      id: `account-${accountNumber}`,
      product,
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(amount),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
  }
  world.nextSavingsAccountNumber = accountNumber + 1;
  // Storage control: the reserve account starts with the whole £800k
  // starting cash, which would back any realistic test pile and make the
  // storage question untestable. Drain it into equipment first — an asset
  // that is not cash — then place exactly the requested reserve backing.
  const drainAmount = getReservesBalance(world) - 100;
  const drain = postTransaction(world.ledger, world.tick, 'Test equipment purchase', [
    { accountId: ACCOUNT_IDS.equipment, amount: toMoney(drainAmount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-drainAmount) },
  ]);
  expect(drain.ok).toBe(true);
  if (options.reservesPence > 0) {
    const move = postTransaction(world.ledger, world.tick, 'Test reserve placement', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(options.reservesPence) },
      { accountId: 'cash-branch-1', amount: toMoney(-options.reservesPence) },
    ]);
    expect(move.ok).toBe(true);
  }
  return world;
}

/** The principled reconciliation bound. The panel figure truncates the
 *  balance-weighted average rate to integer basis points before applying
 *  it, which loses at most one basis point of rate on the whole unlent
 *  pile; each truncated pence division in the two computations loses at
 *  most one further penny, and there are three independent truncations on
 *  the split's side against two on the panel's. */
function reconciliationBoundPence(world: World): number {
  return Math.ceil(unlentDepositsPence(world) / 10_000 / DAYS_PER_YEAR) + 4;
}

describe('idle-deposit split reconciliation', () => {
  it('the product parts add up to the panel carry within the principled rounding bound', () => {
    // A spread of mixes, so the allocation proportions really decide the
    // result: savings-heavy, current-heavy and even. A wrong allocation —
    // the whole pile charged to one product, or the earnings flipped —
    // breaks the bound on at least one of these worlds.
    for (const [savingsPence, currentPence] of [
      [9_000_000, 1_000_000],
      [1_000_000, 9_000_000],
      [5_000_000, 5_000_000],
    ] as const) {
      const world = fixtureWorld({ savingsPence, currentPence, reservesPence: 8_000_000 });
      const split = splitIdleCarryPence(world);
      expect(split.panelCarryPence).toBe(dailyCarryPence(world));
      expect(split.splitCarrySumPence).toBe(split.savingsCarryPence + split.currentCarryPence);
      expect(Math.abs(split.reconciliationPence)).toBeLessThanOrEqual(
        reconciliationBoundPence(world),
      );
      // The mix really is mixed: the test cannot pass vacuously on a
      // one-product world where any allocation trivially reconciles.
      expect(split.savingsUnlentPence).toBeGreaterThan(0);
      expect(split.currentUnlentPence).toBeGreaterThan(0);
    }
  });

  it('current-account money earns at the reserve rate and pays nothing', () => {
    // Pure current-account deposits, fully reserve-backed: nothing is
    // lent, so the whole pile is unlent, the cost is zero and the carry is
    // negative — earnings — at the reserve rate on the pile.
    const world = fixtureWorld({
      savingsPence: 0,
      currentPence: 4_000_000,
      reservesPence: 4_000_000,
    });
    const split = splitIdleCarryPence(world);
    expect(split.savingsUnlentPence).toBe(0);
    expect(split.savingsCarryPence).toBe(0);
    expect(split.currentCostPence).toBe(0);
    // £40,000 at 2% over a 28-day year.
    const expectedEarnings = Math.trunc(
      (4_000_000 * RESERVE_ANNUAL_RATE_BPS) / 10_000 / DAYS_PER_YEAR,
    );
    expect(split.currentEarningsPence).toBe(expectedEarnings);
    expect(split.currentCarryPence).toBe(-expectedEarnings);
    expect(split.currentCarryPence).toBeLessThan(0);
  });

  it('savings money parked at the reserve rate against the same savings rate earns nothing', () => {
    // The design point from the brief: savings at 2% against a 2% reserve
    // rate is a wash — the cost and the earnings are the same figure.
    const world = fixtureWorld({
      savingsPence: 4_000_000,
      currentPence: 0,
      reservesPence: 4_000_000,
    });
    const split = splitIdleCarryPence(world);
    expect(split.currentUnlentPence).toBe(0);
    expect(split.savingsCostPence).toBe(split.savingsEarningsPence);
    expect(split.savingsCarryPence).toBe(0);
    // And it really is the cost that balances it, not both sides empty:
    // at 2% the daily figure on £40,000 is non-zero.
    expect(split.savingsCostPence).toBeGreaterThan(0);
  });

  it('savings money earns at the reserve rate when the savings rate is below it', () => {
    // The gap the brief hunts: savings at 1% against the 2% reserve rate
    // means the earnings half the cost — the carry goes negative.
    const world = fixtureWorld({
      savingsPence: 4_000_000,
      currentPence: 0,
      reservesPence: 4_000_000,
      savingsRateBps: 100,
    });
    const split = splitIdleCarryPence(world);
    expect(split.savingsCostPence).toBe(Math.trunc(split.savingsEarningsPence / 2));
    expect(split.savingsCarryPence).toBeLessThan(0);
  });

  it('money outside the reserve account earns nothing, however it is allocated', () => {
    // The same mixed world with the pile in the vault rather than the
    // reserve account: the storage split leaves nothing earning, so both
    // products carry only their cost — current money included, which now
    // costs nothing and earns nothing.
    const world = fixtureWorld({
      savingsPence: 5_000_000,
      currentPence: 5_000_000,
      reservesPence: 0,
    });
    const split = splitIdleCarryPence(world);
    expect(split.savingsEarningsPence).toBe(0);
    expect(split.currentEarningsPence).toBe(0);
    expect(split.currentCarryPence).toBe(0);
    expect(split.savingsCarryPence).toBeGreaterThan(0);
  });
});
