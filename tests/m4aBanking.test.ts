import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getAccountCapacity,
  getSavingsAccountMaximum,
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
