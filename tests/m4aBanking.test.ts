import { describe, expect, it } from 'vitest';
import { minimumAreaBankWorld } from './helpers/minimumAreaBanks.js';
import { allocateResidentOwner, castlegateResidents } from './helpers/residents.js';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getAccountCapacity,
  getRooms,
  getSavingsAccountMaximum,
  getVaultCapacity,
  hashWorld,
  postTransaction,
  step,
  toMoney,
  type Command,
  type World,
  TRANSIT_FEE_PENCE,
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
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 3, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 3 });
  send(world, { type: 'build.door', x: 13, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 12, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 13, y: 3, roomType: 'office' });
  return world;
}

function moveReservesToVault(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test cash transfer', [
    { accountId: 'cash-branch-1', amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function vaultCash(world: World): number {
  return world.ledger.balances['cash-branch-1'] ?? 0;
}

// Every account belongs to a real register resident who banks with you, so a
// fixture account allocates its owner from the register rather than inventing
// a person; validation compares the account's person copy with the resident's
// own exactly.
function pushFixtureAccount(world: World, id: string, balance: number, leaving = false): void {
  const owner = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id,
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(balance),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    // Exact-arithmetic fixtures pass leaving: the midnight money system
    // (standing orders, big withdrawals) skips leaving accounts entirely,
    // while savings interest accrues exactly the same, so the recurrence the
    // test pins is not perturbed by the owner's payday. Nothing can close the
    // account here because these fixture worlds have no opened branch.
    leaving,
  });
  // The manual push bypasses the opening path, so the id counter must be
  // bumped by hand: serialization rejects a counter that does not exceed
  // every existing account number.
  const accountNumber = Number(id.replace('account-', ''));
  world.nextSavingsAccountNumber = Math.max(world.nextSavingsAccountNumber, accountNumber + 1);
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

function createOpenBankWorld(): World {
  const world = createValidRoomWorld();
  send(world, { type: 'staff.hire', role: 'teller' });
  world.tick = 30;
  const teller = world.branches[0].staff[0];
  if (teller !== undefined) {
    Object.assign(teller, {
      x: 4,
      y: 3,
      status: 'at-counter',
      counterId: 'item-1',
      paidDay: 1,
    });
  }
  return world;
}

function makeApplicant(
  world: World,
  amount: number,
): World['branches'][number]['customers'][number] {
  // The applicant is a real Castlegate resident walking in to switch: opening
  // resolves the register entry, so an invented person would end as a broken
  // visit rather than an account.
  const resident = castlegateResidents(world, 1)[0];
  if (resident === undefined) throw new Error('no eligible Castlegate resident');
  return {
    id: 'customer-1',
    x: 2,
    y: 3,
    status: 'queuing',
    counterId: 'item-1',
    arrivedTick: 30,
    queueOrdinal: 1,
    waitedTicks: 0,
    patienceRemainingTicks: 20,
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    joinerLossCounted: false,
    visitType: 'joiner',
    product: 'savings',
    accountId: null,
    borrowerId: null,
    residentId: resident.id,
    person: { ...resident.person },
    transactionType: 'open',
    transactionAmount: toMoney(amount),
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
    arrivalEnd: 'south',
    departureEnd: null,
  };
}

function serveApplicant(
  world: World,
  amount = 10_000,
): World['branches'][number]['customers'][number] {
  const customer = makeApplicant(world, amount);
  world.branches[0].customers.push(customer);
  world.nextCustomerNumber = 2;
  world.nextCustomerQueueNumber = 2;
  for (let index = 0; index < 12 && !customer.served; index += 1) step(world);
  expect(customer.served).toBe(true);
  return customer;
}

describe('M4a banking clock and exact interest', () => {
  it('posts exact reserve interest at 2% annually at midnight', () => {
    const world = createWorld({ seed: 10 });
    const openingReserves = reserves(world);

    stepToTick(world, 960);

    const expectedInterest = Math.floor((openingReserves * 200) / 280_000);
    expect(reserves(world)).toBe(openingReserves + expectedInterest);
    expect(world.reserveInterestRemainder).toBe((openingReserves * 200) % 280_000);
    expect(world.customerFiguresYesterday.interestEarned).toBe(expectedInterest);
    expect(world.ledger.balances[ACCOUNT_IDS.interestIncome]).toBe(0 - expectedInterest);
  });

  it('posts exact savings interest at midnight and counts it for the day that ended', () => {
    const world = createWorld({ seed: 11 });
    const openingBalance = 1_000_000;
    const deposit = postTransaction(world.ledger, 0, 'Test savings deposit', [
      { accountId: 'cash-branch-1', amount: toMoney(openingBalance) },
      {
        accountId: ACCOUNT_IDS.deposits,
        amount: toMoney(-openingBalance),
      },
    ]);
    expect(deposit.ok).toBe(true);
    pushFixtureAccount(world, 'account-1', openingBalance, true);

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
      { accountId: 'cash-branch-1', amount: toMoney(2_000) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-2_000) },
    ]);
    expect(deposit.ok).toBe(true);
    pushFixtureAccount(world, 'account-1', 1_000, true);
    pushFixtureAccount(world, 'account-2', 1_000, true);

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
    expect(world.branches[0].pendingCashOrderPence).toBe(0);
  });
});

describe('M4a savings rate and account limits', () => {
  it('starts at 2% and accepts only quarter-point rates from 0% to 10%', () => {
    const world = createWorld({ seed: 41 });
    expect(world.savingsRateBps).toBe(200);

    for (const rateBps of [0, 225, 1_000]) {
      send(world, { type: 'savings.set-rate', rateBps });
      expect(world.savingsRateBps).toBe(rateBps);
    }

    for (const rateBps of [-25, 210, 1_025, 1.5]) {
      const before = hashWorld(world);
      const events = applyCommand(world, { type: 'savings.set-rate', rateBps });
      expect(events[0]?.type).toBe('command.rejected');
      expect(hashWorld(world)).toBe(before);
    }
  });

  it('uses 100 accounts per filing cabinet and applies the player limit without closing accounts', () => {
    const world = createValidRoomWorld();
    expect(world.savingsAccountLimit).toBeNull();
    expect(getSavingsAccountMaximum(world)).toBe(100);

    send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 14, y: 2, facing: 'north' });
    expect(getAccountCapacity(world)).toBe(200);
    expect(getSavingsAccountMaximum(world)).toBe(200);

    const deposit = postTransaction(world.ledger, world.tick, 'Test savings deposits', [
      { accountId: 'cash-branch-1', amount: toMoney(20_000) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-20_000) },
    ]);
    expect(deposit.ok).toBe(true);
    pushFixtureAccount(world, 'account-1', 10_000);
    pushFixtureAccount(world, 'account-2', 10_000);

    send(world, { type: 'savings.set-account-limit', limit: 1 });
    expect(getSavingsAccountMaximum(world)).toBe(1);
    expect(world.savingsAccounts).toHaveLength(2);

    send(world, { type: 'savings.set-account-limit', limit: null });
    expect(getSavingsAccountMaximum(world)).toBe(200);

    const before = hashWorld(world);
    const events = applyCommand(world, { type: 'savings.set-account-limit', limit: -1 });
    expect(events[0]?.type).toBe('command.rejected');
    expect(hashWorld(world)).toBe(before);
  });

  it('opens an account through service when room and vault capacity exist', () => {
    const world = createOpenBankWorld();
    serveApplicant(world, 10_000);

    expect(world.savingsAccounts).toHaveLength(1);
    expect(world.savingsAccounts[0]?.balance).toBe(10_000);
    expect(world.savingsAccounts[0]?.interestRemainder).toBe(0);
    // Opening money lands in the serving desk's drawer, not the vault.
    expect(vaultCash(world)).toBe(0);
    expect(world.ledger.balances['cash-desk-item-1']).toBe(10_000);
    expect(world.ledger.balances[ACCOUNT_IDS.deposits]).toBe(-10_000);
    expect(world.customerFiguresToday.accountsOpened).toBe(1);
    expect(world.customerFiguresToday.paidIn).toBe(10_000);
  });

  it('re-checks vault capacity when service completes and counts a failed opening as lost', () => {
    const world = createOpenBankWorld();
    const customer = makeApplicant(world, 10_000);
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber = 2;
    world.nextCustomerQueueNumber = 2;
    step(world);
    expect(customer.status).toBe('being-served');

    send(world, { type: 'asset.sell', x: 9, y: 3 });
    for (let index = 0; index < 12 && !customer.served; index += 1) step(world);

    expect(customer.served).toBe(true);
    expect(world.savingsAccounts).toHaveLength(0);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
    expect(world.customerFiguresToday.accountsOpened).toBe(0);
    expect(vaultCash(world)).toBe(0);
    expect(world.ledger.balances[ACCOUNT_IDS.deposits]).toBe(0);
  });

  it('re-checks account room when service completes', () => {
    const world = createOpenBankWorld();
    send(world, { type: 'savings.set-account-limit', limit: 0 });
    serveApplicant(world, 10_000);

    expect(world.savingsAccounts).toHaveLength(0);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
    expect(world.customerFiguresToday.accountsOpened).toBe(0);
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

    send(world, { type: 'item.place', itemType: 'safe', x: 8, y: 2, facing: 'north' });
    expect(reserves(world)).toBe(0);
    expect(vaultCash(world)).toBe(100_000);

    send(world, { type: 'asset.sell', x: 9, y: 3 });
    expect(reserves(world)).toBe(400_000);
    expect(vaultCash(world)).toBe(100_000);
  });

  it('rejects an order for more than reserves without mutation', () => {
    const world = createWorld({ seed: 31, startingCash: 1_000 });
    const before = hashWorld(world);
    const events = applyCommand(world, { type: 'cash.order', amount: 1_001 });

    expect(events[0]?.type).toBe('command.rejected');
    expect(world.branches[0].pendingCashOrderPence).toBe(0);
    expect(hashWorld(world)).toBe(before);
  });

  it('replaces a pending order and lets zero cancel it', () => {
    const replaced = createValidRoomWorld();
    send(replaced, { type: 'cash.order', amount: 500_000 });
    send(replaced, { type: 'cash.order', amount: 700_000 });
    expect(replaced.branches[0].pendingCashOrderPence).toBe(700_000);
    stepToTick(replaced, 1440);
    expect(vaultCash(replaced)).toBe(700_000);

    const cancelled = createValidRoomWorld();
    send(cancelled, { type: 'cash.order', amount: 500_000 });
    send(cancelled, { type: 'cash.order', amount: 0 });
    expect(cancelled.branches[0].pendingCashOrderPence).toBe(0);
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
    // The delivery costs the shipped principal plus the transit fee, charged
    // at execution like any shipment.
    expect(reserves(world)).toBe(reservesBefore - 500_000 - TRANSIT_FEE_PENCE);
    expect(world.branches[0].pendingCashOrderPence).toBe(0);
  });

  it('drops whatever remaining reserves cannot cover', () => {
    const world = createValidRoomWorld();
    send(world, { type: 'cash.order', amount: 2_000_000 });
    send(world, { type: 'debug.spend', amount: reserves(world) - 1_000_000 });

    stepToTick(world, 1439);
    const reservesBefore = reserves(world);
    expect(reservesBefore).toBeLessThan(2_000_000);
    step(world);
    // Reserves empty out as principal; the fee then falls to vault cash on the
    // wages rail — the trucker is paid out of the cash just delivered.
    expect(vaultCash(world)).toBe(reservesBefore - TRANSIT_FEE_PENCE);
    expect(reserves(world)).toBe(0);
    expect(world.branches[0].pendingCashOrderPence).toBe(0);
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
    send(world, { type: 'asset.sell', x: 9, y: 3 });

    expect(vaultCash(world)).toBe(0);
  });

  it('re-derives account capacity when office furniture changes', () => {
    const world = createValidRoomWorld();
    expect(getAccountCapacity(world)).toBe(100);
    expect(getSavingsAccountMaximum(world)).toBe(100);

    send(world, { type: 'asset.sell', x: 15, y: 3 });
    expect(getAccountCapacity(world)).toBe(0);
    expect(getSavingsAccountMaximum(world)).toBe(0);
  });

  it.each([
    ['vault', 'vault-minimum-area'],
    ['office', 'office-minimum-area'],
  ] as const)('an undersized %s contributes no equipment capacity', (roomType, requirementCode) => {
    const world = minimumAreaBankWorld(roomType);
    const room = getRooms(world.branches[0]).find((candidate) => candidate.roomType === roomType);
    expect(room?.valid).toBe(false);
    expect(room?.unmetRequirements.map((requirement) => requirement.code)).toEqual([
      requirementCode,
    ]);
    expect(getVaultCapacity(world.branches[0])).toBe(roomType === 'vault' ? 0 : 10_000_000);
    expect(getAccountCapacity(world)).toBe(roomType === 'office' ? 0 : 100);

    const enlarged = minimumAreaBankWorld();
    expect(getVaultCapacity(enlarged.branches[0])).toBe(10_000_000);
    expect(getAccountCapacity(enlarged)).toBe(100);
  });

  it('does not share capacity cache entries between worlds at the same layout revision', () => {
    const first = createValidRoomWorld();
    const second = createValidRoomWorld();
    expect(first.branches[0].layoutRevision).toBe(second.branches[0].layoutRevision);

    send(first, { type: 'item.place', itemType: 'safe', x: 8, y: 2, facing: 'north' });
    send(second, { type: 'item.place', itemType: 'chair', x: 8, y: 2, facing: 'north' });
    expect(first.branches[0].layoutRevision).toBe(second.branches[0].layoutRevision);

    moveReservesToVault(first, 15_000_000);
    moveReservesToVault(second, 15_000_000);
    step(first);
    step(second);

    expect(vaultCash(first)).toBe(15_000_000);
    expect(vaultCash(second)).toBe(10_000_000);
  });
  it('leaves at least £30,000 after a one-counter hall, vault and office', () => {
    const world = createValidRoomWorld();
    expect(reserves(world) + vaultCash(world)).toBeGreaterThanOrEqual(3_000_000);
  });
});
