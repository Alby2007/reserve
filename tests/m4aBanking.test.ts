import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getAccountCapacity,
  getSavingsAccountMaximum,
  hashWorld,
  postTransaction,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function stepToTick(world: World, tick: number) {
  while (world.tick < tick) step(world);
}

function createValidRoomWorld(startingCash = 30_000_000): World {
  const world = createWorld({ seed: 7, startingCash });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 5 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
  send(world, { type: 'build.door', x: 13, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 2, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 14, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 13, y: 3, roomType: 'office' });
  return world;
}

function moveReservesToVault(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test cash transfer', [
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function vaultCash(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.cash] ?? 0;
}

function reserves(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
}

function forceReserveVaultSplit(world: World, targetReserves: number, targetVault: number): void {
  expect(vaultCash(world)).toBe(0);
  const currentReserves = reserves(world);
  const targetTotal = targetReserves + targetVault;
  const reduction = currentReserves - targetTotal;
  expect(reduction).toBeGreaterThanOrEqual(0);
  const reduce = postTransaction(world.ledger, world.tick, 'Test capital adjustment', [
    { accountId: ACCOUNT_IDS.shareCapital, amount: toMoney(reduction) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-reduction) },
  ]);
  expect(reduce.ok).toBe(true);
  moveReservesToVault(world, targetVault);
  expect(reserves(world)).toBe(targetReserves);
  expect(vaultCash(world)).toBe(targetVault);
}

describe('M4a banking clock and exact interest', () => {
  it('posts exact savings interest at midnight and counts it for the day that ended', () => {
    const world = createWorld({ seed: 11 });
    const openingBalance = 1_000_000;
    const deposit = postTransaction(world.ledger, 0, 'Test savings deposit', [
      { accountId: ACCOUNT_IDS.cash, amount: toMoney(openingBalance) },
      {
        accountId: ACCOUNT_IDS.deposits,
        amount: toMoney(-openingBalance),
      },
    ]);
    expect(deposit.ok).toBe(true);
    world.savingsAccounts.push({
      id: 'account-1',
      balance: toMoney(openingBalance),
      interestRemainder: 0,
    });

    stepToTick(world, 960);
    expect(world.tick).toBe(960);
    expect(world.savingsAccounts[0]?.balance).toBe(openingBalance + 714);
    expect(world.customerFiguresToday.interestPaid).toBe(0);
    expect(world.customerFiguresYesterday.interestPaid).toBe(714);

    const balanceAfterMidnight = world.savingsAccounts[0]?.balance;
    stepToTick(world, 1440);
    expect(world.savingsAccounts[0]?.balance).toBe(balanceAfterMidnight);

    stepToTick(world, 9600);
    let expectedBalance = openingBalance;
    let expectedRemainder = 0;
    for (let day = 0; day < 7; day += 1) {
      const numerator = expectedBalance * 200 + expectedRemainder;
      expectedBalance += Math.floor(numerator / 280_000);
      expectedRemainder = numerator % 280_000;
    }
    expect(world.savingsAccounts[0]?.balance).toBe(expectedBalance);
    expect(world.savingsAccounts[0]?.interestRemainder).toBe(expectedRemainder);
    expect(0 - (world.ledger.balances[ACCOUNT_IDS.deposits] ?? 0)).toBe(
      world.savingsAccounts[0]?.balance,
    );
  });

  it('carries each account remainder separately instead of posting from aggregate deposits', () => {
    const world = createWorld({ seed: 12 });
    const deposit = postTransaction(world.ledger, 0, 'Test savings deposits', [
      { accountId: ACCOUNT_IDS.cash, amount: toMoney(2_000) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-2_000) },
    ]);
    expect(deposit.ok).toBe(true);
    world.savingsAccounts.push(
      { id: 'account-1', balance: toMoney(1_000), interestRemainder: 0 },
      { id: 'account-2', balance: toMoney(1_000), interestRemainder: 0 },
    );

    stepToTick(world, 960);
    expect(world.savingsAccounts.map((account) => account.balance)).toEqual([1_000, 1_000]);
    expect(world.savingsAccounts.map((account) => account.interestRemainder)).toEqual([
      200_000, 200_000,
    ]);
    expect(0 - (world.ledger.balances[ACCOUNT_IDS.deposits] ?? 0)).toBe(2_000);
    expect(world.customerFiguresYesterday.interestPaid).toBe(0);
  });

  it('delivers a cash order at the next 08:00 rather than at 16:00', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'cash.order', amount: 1_000_000 });

    stepToTick(world, 1439);
    expect(vaultCash(world)).toBe(0);
    step(world);
    expect(world.tick).toBe(1440);
    expect(vaultCash(world)).toBe(1_000_000);
    expect(world.pendingCashOrderPence).toBe(0);
  });
});

describe('M4a cash reserves and orders', () => {
  it('pays wages from reserves first and then vault cash', () => {
    const world = createValidRoomWorld();
    forceReserveVaultSplit(world, 4_000, 6_000);
    send(world, { type: 'staff.hire', role: 'teller' });

    stepToTick(world, 30);
    expect(reserves(world)).toBe(0);
    expect(vaultCash(world)).toBe(2_000);
    expect(world.ledger.balances[ACCOUNT_IDS.wages]).toBe(8_000);
  });

  it('uses reserves and vault cash for building costs and refunds to reserves', () => {
    const world = createValidRoomWorld();
    forceReserveVaultSplit(world, 500_000, 400_000);

    send(world, { type: 'item.place', itemType: 'safe', x: 6, y: 2, facing: 'north' });
    expect(reserves(world)).toBe(0);
    expect(vaultCash(world)).toBe(100_000);

    send(world, { type: 'item.remove', x: 7, y: 3 });
    expect(reserves(world)).toBe(400_000);
    expect(vaultCash(world)).toBe(100_000);
  });

  it('rejects an order for more than reserves without mutation', () => {
    const world = createWorld({ seed: 31, startingCash: 1_000 });
    const before = hashWorld(world);
    const events = applyCommand(world, { type: 'cash.order', amount: 1_001 });

    expect(events[0]?.type).toBe('command.rejected');
    expect(world.pendingCashOrderPence).toBe(0);
    expect(hashWorld(world)).toBe(before);
  });

  it('replaces a pending order and lets zero cancel it', () => {
    const replaced = createValidRoomWorld();
    send(replaced, { type: 'cash.order', amount: 500_000 });
    send(replaced, { type: 'cash.order', amount: 700_000 });
    expect(replaced.pendingCashOrderPence).toBe(700_000);
    stepToTick(replaced, 1440);
    expect(vaultCash(replaced)).toBe(700_000);

    const cancelled = createValidRoomWorld();
    send(cancelled, { type: 'cash.order', amount: 500_000 });
    send(cancelled, { type: 'cash.order', amount: 0 });
    expect(cancelled.pendingCashOrderPence).toBe(0);
    stepToTick(cancelled, 1440);
    expect(vaultCash(cancelled)).toBe(0);
  });

  it('drops whatever free vault space cannot accept', () => {
    const world = createValidRoomWorld();
    moveReservesToVault(world, 9_500_000);
    send(world, { type: 'cash.order', amount: 2_000_000 });

    stepToTick(world, 1439);
    const reservesBefore = reserves(world);
    step(world);
    expect(vaultCash(world)).toBe(10_000_000);
    expect(reserves(world)).toBe(reservesBefore - 500_000);
    expect(world.pendingCashOrderPence).toBe(0);
  });

  it('drops whatever remaining reserves cannot cover', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'cash.order', amount: 2_000_000 });
    send(world, { type: 'debug.spend', amount: reserves(world) - 1_000_000 });

    stepToTick(world, 1439);
    const reservesBefore = reserves(world);
    expect(reservesBefore).toBeLessThan(2_000_000);
    step(world);
    expect(vaultCash(world)).toBe(reservesBefore);
    expect(reserves(world)).toBe(0);
    expect(world.pendingCashOrderPence).toBe(0);
  });
});

describe('M4a vault capacity enforcement and derived capacity', () => {
  it('moves excess cash back to reserves by the end of a step', () => {
    const world = createValidRoomWorld();
    moveReservesToVault(world, 12_000_000);
    expect(vaultCash(world)).toBe(12_000_000);

    step(world);
    expect(vaultCash(world)).toBe(10_000_000);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBeGreaterThan(0);
  });

  it('enforces the smaller capacity immediately when a safe is removed', () => {
    const world = createValidRoomWorld();
    moveReservesToVault(world, 10_000_000);
    send(world, { type: 'item.remove', x: 7, y: 3 });

    expect(vaultCash(world)).toBe(0);
  });

  it('re-derives account capacity when office furniture changes', () => {
    const world = createValidRoomWorld();
    expect(getAccountCapacity(world)).toBe(100);
    expect(getSavingsAccountMaximum(world)).toBe(100);

    send(world, { type: 'item.remove', x: 14, y: 3 });
    expect(getAccountCapacity(world)).toBe(0);
    expect(getSavingsAccountMaximum(world)).toBe(0);
  });

  it('does not share capacity cache entries between worlds at the same layout revision', () => {
    const first = createValidRoomWorld();
    const second = createValidRoomWorld();
    expect(first.layoutRevision).toBe(second.layoutRevision);

    send(first, { type: 'item.place', itemType: 'safe', x: 6, y: 2, facing: 'north' });
    send(second, { type: 'item.place', itemType: 'chair', x: 6, y: 2, facing: 'north' });
    expect(first.layoutRevision).toBe(second.layoutRevision);

    moveReservesToVault(first, 15_000_000);
    moveReservesToVault(second, 15_000_000);
    step(first);
    step(second);

    expect(vaultCash(first)).toBe(15_000_000);
    expect(vaultCash(second)).toBe(10_000_000);
  });
});
