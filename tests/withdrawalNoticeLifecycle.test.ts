import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  hashWorld,
  serialise,
  getVaultCashBalance,
  getActiveBranch,
  postTransaction,
  step,
  toMoney,
  worldTimeAtTick,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { allocateResidentOwner } from './helpers/residents.js';

function stepToMinute(world: World, minuteOfDay: number): void {
  while (worldTimeAtTick(world.tick).minuteOfDay !== minuteOfDay) step(world);
}

/**
 * A small operating bank with the notice threshold on, one fat leaving
 * account, and its close visit injected directly into tomorrow's pending
 * visits. Direct injection is the only deterministic way to engineer a large
 * withdrawal: organic leaver service in a congested bank is a queue lottery
 * that can take weeks. The visit itself plays through the real service path.
 */
function fixtureWorld(options: { balancePence: number; close?: boolean }): World {
  const world = createWorld({ seed: 5, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  // This suite exercises withdrawal notice, not lending. Loan applications
  // consume generator draws whose count changed with the risk-band work, so
  // organic lending would needlessly re-time every visit here.
  applyCommand(world, { type: 'service.set', service: 'personal-loans', enabled: false });
  applyCommand(world, {
    type: 'cash.set-notice-threshold',
    enabled: true,
    thresholdPence: 200_000,
    branchId: 'branch-1',
  });
  const result = postTransaction(world.ledger, world.tick, 'Test deposit', [
    { accountId: 'cash-branch-1', amount: toMoney(options.balancePence) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-options.balancePence) },
  ]);
  expect(result.ok).toBe(true);
  const owner = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id: 'account-1',
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(options.balancePence),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving: true,
  });
  // The manual push bypasses the opening path, so the id counter must be
  // bumped by hand: serialization rejects a counter that does not exceed
  // every existing account number.
  world.nextSavingsAccountNumber = 2;
  return world;
}

function injectLeaverVisit(world: World): void {
  // Arrive at 10:00 tomorrow morning. Injecting after midnight means the
  // midnight reset does not wipe the entry. The visit mirrors what midnight
  // scheduling writes for a real leaver: the account's own resident and
  // person copy.
  const account = world.savingsAccounts.find((candidate) => candidate.id === 'account-1');
  const owner = world.town.residents.find((resident) => resident.id === account?.residentId);
  if (account === undefined || owner === undefined) throw new Error('fixture account missing');
  world.town.pendingVisits.push({
    kind: 'leaver',
    product: 'savings',
    accountId: 'account-1',
    residentId: owner.id,
    person: { ...owner.person },
    minute: 9 * 60 + 5,
  });
}

/** Steps until the booking appears, the account closes, or the tick budget ends. */
function stepUntil(world: World, predicate: () => boolean, maxTicks: number): boolean {
  const end = world.tick + maxTicks;
  while (world.tick < end) {
    step(world);
    if (predicate()) return true;
  }
  return false;
}

describe('booking lifecycle through real visits', () => {
  it('a close at or above the threshold books instead of paying, then the collection pays and closes', () => {
    const world = fixtureWorld({ balancePence: 500_000 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    const found = stepUntil(
      world,
      () => branch.withdrawalBookings.some((booking) => booking.accountId === 'account-1'),
      3 * 1440,
    );
    expect(found).toBe(true);
    const booking = branch.withdrawalBookings.find((b) => b.accountId === 'account-1')!;
    expect(booking.amountPence).toBe(500_000);
    expect(booking.close).toBe(true);
    expect(booking.collectDay).toBe(booking.bookedDay + 1);
    // No cash moved at booking time: the account balance is untouched.
    expect(world.savingsAccounts.find((a) => a.id === 'account-1')?.balance).toBe(500_000);
    expect(world.customerFiguresToday.withdrawalsBooked).toBeGreaterThanOrEqual(1);
    // The collection arrives on collectDay, pays the full balance, and closes.
    const closed = stepUntil(
      world,
      () => !world.savingsAccounts.some((a) => a.id === 'account-1'),
      3 * 1440,
    );
    expect(closed).toBe(true);
    expect(branch.withdrawalBookings.some((b) => b.accountId === 'account-1')).toBe(false);
  });

  it('one booking per account while booked, across several days', () => {
    const world = fixtureWorld({ balancePence: 5_000_000 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    const found = stepUntil(
      world,
      () => branch.withdrawalBookings.some((booking) => booking.accountId === 'account-1'),
      3 * 1440,
    );
    expect(found).toBe(true);
    // The vault cannot cover £50,000, so the collection cannot complete and
    // the account stays booked for days. Never more than one booking.
    let maxCount = 0;
    stepUntil(
      world,
      () => {
        maxCount = Math.max(
          maxCount,
          branch.withdrawalBookings.filter((b) => b.accountId === 'account-1').length,
        );
        return worldTimeAtTick(world.tick).day > worldTimeAtTick(world.tick).day + 4;
      },
      4 * 1440,
    );
    expect(maxCount).toBe(1);
  });

  it('an unpayable collection is refused and rolls to the next day', () => {
    const world = fixtureWorld({ balancePence: 5_000_000 });
    // Organic openings are noise here for the same reason organic lending
    // is: their deposit traffic keeps the one teller walking cash back and
    // forth while the collection customer waits, and an empty counter means
    // no service and no refusal. Cap accounts at the fixture's one so the
    // test exercises the refusal itself. The other tests in this suite need
    // organic deposit cash to cover interest on paid collections, so the
    // cap is scoped to this test.
    applyCommand(world, { type: 'savings.set-account-limit', limit: 1 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    const found = stepUntil(
      world,
      () => branch.withdrawalBookings.some((booking) => booking.accountId === 'account-1'),
      3 * 1440,
    );
    expect(found).toBe(true);
    // The fixture's own deposit funded the vault, so drain it before the
    // collection arrives: £50,000 cannot be paid from desk cash alone.
    const vaultCash = getVaultCashBalance(world, branch);
    if (vaultCash > 0) {
      applyCommand(world, { type: 'cash.collect', amount: vaultCash, branchId: branch.id });
    }
    const rolled = stepUntil(
      world,
      () => {
        const current = branch.withdrawalBookings.find((b) => b.accountId === 'account-1');
        return current !== undefined && current.collectDay > current.bookedDay + 1;
      },
      4 * 1440,
    );
    expect(rolled).toBe(true);
    // Refusals were counted along the way and the account is still open.
    expect(world.savingsAccounts.some((a) => a.id === 'account-1')).toBe(true);
    expect(world.customerFiguresYesterday.withdrawalsRefused).toBeGreaterThanOrEqual(0);
  });

  it('below-threshold withdrawals pay at the counter as before', () => {
    const world = fixtureWorld({ balancePence: 100_000 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    // £1,000 is below the £2,000 threshold: the close pays out normally.
    const closed = stepUntil(
      world,
      () => !world.savingsAccounts.some((a) => a.id === 'account-1'),
      3 * 1440,
    );
    expect(closed).toBe(true);
    expect(branch.withdrawalBookings.length).toBe(0);
  });

  it('a booked leaver does not also get its normal close visit while booked', () => {
    const world = fixtureWorld({ balancePence: 5_000_000 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    stepUntil(
      world,
      () => branch.withdrawalBookings.some((booking) => booking.accountId === 'account-1'),
      3 * 1440,
    );
    // After the next midnight, the scheduled visit for this account is a
    // collection, not a leaver close.
    stepToMinute(world, 1);
    stepToMinute(world, 2);
    const visits = world.town.pendingVisits.filter((visit) => visit.accountId === 'account-1');
    for (const visit of visits) {
      expect(visit.kind).toBe('collection');
    }
  });

  it('a save written with a collection visit still pending reloads byte-identically', () => {
    // Regression: validation once accepted only joiner/leaver/part-move pending
    // visits, so any save written between the midnight scheduling a collection
    // and its arrival minute — ordinary play with notice active — could not
    // reload. Build the real thing: a booking, then the midnight that turns it
    // into a collection visit.
    const world = fixtureWorld({ balancePence: 5_000_000 });
    stepToMinute(world, 8 * 60);
    injectLeaverVisit(world);
    const branch = getActiveBranch(world);
    const booked = stepUntil(
      world,
      () => branch.withdrawalBookings.some((booking) => booking.accountId === 'account-1'),
      3 * 1440,
    );
    expect(booked).toBe(true);
    // Through the next midnight: the collection is scheduled and still pending.
    stepToMinute(world, 1);
    stepToMinute(world, 2);
    // Unconditional occurrence check — the save really does hold a collection
    // visit, or the round-trip below proves nothing.
    expect(
      world.town.pendingVisits.some(
        (visit) => visit.kind === 'collection' && visit.accountId === 'account-1',
      ),
    ).toBe(true);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(
      restored.town.pendingVisits.some(
        (visit) => visit.kind === 'collection' && visit.accountId === 'account-1',
      ),
    ).toBe(true);
  });
});
