/**
 * Teller cash logistics regression tests: physical desk cash, the four trip
 * types, the functional vault door, safe timings, and ledger honesty through
 * serialization round-trips mid-trip. Pins the user-signed arithmetic: the
 * float is never ferried, fetch is difference-plus-refill, deadlocks emerge
 * raw without softening.
 */
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  completeCustomerTransaction,
  createWorld,
  deserialise,
  deskCashAccountId,
  getDeskCashBalance,
  getVaultCashBalance,
  hashWorld,
  postTransaction,
  applyCommand,
  serialise,
  step,
  toMoney,
  vaultCashAccountId,
  SAFE_OPEN_TICKS,
  VAULT_DOOR_OPEN_TICKS,
  DESK_CASH_CAPACITY_PENCE,
  DESK_CASH_FLOAT_PENCE,
  type Customer,
  type Resident,
  type World,
} from '@reserve/sim';
import { allocateResidentOwner, castlegateResidents } from './helpers/residents.js';

/** Restoration target under mid-band semantics: fetch, overflow and morning
 * refill all settle the desk here rather than at either bound. */
const MID_BAND_PENCE = Math.floor((DESK_CASH_FLOAT_PENCE + DESK_CASH_CAPACITY_PENCE) / 2);

function send(world: World, command: Parameters<typeof applyCommand>[1]): void {
  applyCommand(world, command);
}

function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  return world;
}

function counterId(world: World): string {
  const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
  expect(counter).toBeDefined();
  return counter?.id ?? '';
}

function injectVaultCash(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test vault injection', [
    { accountId: vaultCashAccountId(world.branches[0]), amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function injectDeskCash(world: World, amount: number): void {
  const account = deskCashAccountId(counterId(world));
  if (world.ledger.accounts[account] === undefined) {
    world.ledger.accounts[account] = { type: 'asset' };
    world.ledger.balances[account] = toMoney(0);
  }
  const result = postTransaction(world.ledger, world.tick, 'Test desk injection', [
    { accountId: deskCashAccountId(counterId(world)), amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function seatTeller(world: World): void {
  // Trips only run in shift: tick 0 is 08:00, so tick 120 is 10:00 mid-shift.
  if (world.tick < 120) world.tick = 120;
  const branch = world.branches[0];
  const staff = branch.staff[0];
  const chair = branch.items.find((item) => item.type === 'chair');
  expect(staff).toBeDefined();
  expect(chair).toBeDefined();
  if (staff === undefined || chair === undefined) return;
  staff.x = chair.x;
  staff.y = chair.y;
  staff.status = 'at-counter';
  staff.counterId = counterId(world);
  staff.paidDay = 1;
  staff.path = [];
}

function counterCustomer(amount: number, counter: string, resident: Resident): Customer {
  return {
    id: 'customer-1',
    residentId: resident.id,
    person: { ...resident.person },
    x: 4,
    y: 3,
    status: 'being-served',
    counterId: counter,
    accountId: null,
    transactionType: 'withdraw',
    transactionAmount: toMoney(amount),
    product: 'savings',
    served: false,
    arrivedTick: 30,
    queueOrdinal: null,
    waitedTicks: 0,
    patienceRemainingTicks: 20,
    joinerLossCounted: false,
    visitType: 'cash-draw',
    borrowerId: null,
    serviceStartedTick: 0,
    serviceDurationTicks: 5,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    arrivalEnd: 'south',
    departureEnd: null,
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
  };
}

function addSavingsAccount(world: World, id: string, balance: number): Resident {
  const result = postTransaction(world.ledger, world.tick, 'Test account funding', [
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(balance) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-balance) },
  ]);
  expect(result.ok).toBe(true);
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
    leaving: false,
  });
  const idNumber = Number(id.replace('account-', ''));
  if (Number.isSafeInteger(idNumber)) {
    world.nextSavingsAccountNumber = Math.max(world.nextSavingsAccountNumber, idNumber + 1);
  }
  return owner;
}

function ticks(world: World, count: number): void {
  for (let index = 0; index < count; index += 1) step(world);
}

describe('teller cash logistics', () => {
  it('settles deposits into the desk account, not the vault', () => {
    const world = bankWorld();
    seatTeller(world);
    const branch = world.branches[0];
    const counter = counterId(world);
    const joiner = castlegateResidents(world, 1)[0];
    if (joiner === undefined) throw new Error('register has no joiner for the fixture');
    const customer = counterCustomer(30_000, counter, joiner);
    customer.transactionType = 'open';
    customer.accountId = null;
    customer.visitType = 'joiner';
    completeCustomerTransaction(world, branch, customer);
    expect(getDeskCashBalance(world, counter)).toBe(30_000);
    expect(getVaultCashBalance(world, branch)).toBe(0);
  });

  it('pays withdrawals out of the desk when it covers the amount', () => {
    const world = bankWorld();
    seatTeller(world);
    const branch = world.branches[0];
    const counter = counterId(world);
    injectDeskCash(world, 100_000);
    const owner = addSavingsAccount(world, 'account-1', 200_000);
    const customer = counterCustomer(40_000, counter, owner);
    customer.accountId = 'account-1';
    completeCustomerTransaction(world, branch, customer);
    expect(getDeskCashBalance(world, counter)).toBe(60_000);
    expect(world.savingsAccounts[0]?.balance).toBe(160_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(0);
  });

  it('counterless direct settlement falls back to the vault', () => {
    const world = bankWorld();
    const branch = world.branches[0];
    injectVaultCash(world, 100_000);
    const owner = addSavingsAccount(world, 'account-1', 200_000);
    const customer = counterCustomer(40_000, '', owner);
    customer.counterId = null;
    customer.accountId = 'account-1';
    completeCustomerTransaction(world, branch, customer);
    expect(getVaultCashBalance(world, branch)).toBe(60_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(0);
  });

  it('overflow ferries everything above mid-band, leaving the desk at mid-band', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const staff = world.branches[0].staff[0];
    let started = false;
    for (let index = 0; index < 10 && !started; index += 1) {
      step(world);
      started = staff?.cashTrip !== undefined;
    }
    expect(started).toBe(true);
    expect(staff?.cashTrip?.kind).toBe('overflow');
    expect(staff?.cashTrip?.amountPence).toBe(DESK_CASH_CAPACITY_PENCE - MID_BAND_PENCE);
    expect(getDeskCashBalance(world, counter)).toBe(MID_BAND_PENCE);
  });

  it('vault door opens slowly for a waiting teller', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const doorTile = branch.grid.tiles[4 * branch.grid.width + 7];
    expect(doorTile?.structure).toBe('vault-door');
    let openingSeen = false;
    for (let index = 0; index < 60 && !openingSeen; index += 1) {
      step(world);
      openingSeen = doorTile?.vaultDoor?.phase === 'opening';
    }
    expect(openingSeen).toBe(true);
    ticks(world, VAULT_DOOR_OPEN_TICKS - 2);
    expect(doorTile?.vaultDoor?.phase).not.toBe('open');
    let openSeen = false;
    for (let index = 0; index < 5 && !openSeen; index += 1) {
      step(world);
      openSeen = doorTile?.vaultDoor?.phase === 'open';
    }
    expect(openSeen).toBe(true);
  });

  it('safe opens with its own slow timing while the teller waits', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const safe = branch.items.find((item) => item.type === 'safe');
    expect(safe).toBeDefined();
    let openingSeen = false;
    for (let index = 0; index < 150 && !openingSeen; index += 1) {
      step(world);
      openingSeen = safe?.safe?.phase === 'opening';
    }
    expect(openingSeen).toBe(true);
    let openSeen = false;
    for (let index = 0; index < SAFE_OPEN_TICKS + 4 && !openSeen; index += 1) {
      step(world);
      openSeen = safe?.safe?.phase === 'open';
    }
    expect(openSeen).toBe(true);
  });

  it('completes a full overflow trip: cash lands in the vault, desk settles at mid-band', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const staff = branch.staff[0];
    for (let index = 0; index < 20 && staff?.cashTrip === undefined; index += 1) step(world);
    expect(staff?.cashTrip).toBeDefined();
    for (let index = 0; index < 300 && staff?.cashTrip !== undefined; index += 1) {
      step(world);
    }
    expect(staff?.cashTrip).toBeUndefined();
    expect(getVaultCashBalance(world, branch)).toBe(DESK_CASH_CAPACITY_PENCE - MID_BAND_PENCE);
    expect(getDeskCashBalance(world, counter)).toBe(MID_BAND_PENCE);
  });

  it('holds the vault door open while the vault is occupied', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const doorTile = branch.grid.tiles[4 * branch.grid.width + 7];
    const staff = branch.staff[0];
    let insideWithDoorOpen = false;
    let violation = false;
    for (let index = 0; index < 200; index += 1) {
      step(world);
      const inVault =
        staff !== undefined && staff.x >= 8 && staff.x <= 10 && staff.y >= 2 && staff.y <= 4;
      if (inVault && doorTile?.vaultDoor?.phase === 'open') insideWithDoorOpen = true;
      if (
        inVault &&
        (doorTile?.vaultDoor?.phase === 'closed' || doorTile?.vaultDoor?.phase === 'closing')
      ) {
        violation = true;
      }
    }
    expect(insideWithDoorOpen).toBe(true);
    expect(violation).toBe(false);
  });

  it('round-trips mid-trip state with matching hashes', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const staff = world.branches[0].staff[0];
    for (let index = 0; index < 80 && staff?.cashTrip === undefined; index += 1) step(world);
    expect(staff?.cashTrip).toBeDefined();
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 120; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('round-trips a half-open vault door with matching hashes', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const doorTile = branch.grid.tiles[4 * branch.grid.width + 7];
    for (let index = 0; index < 120 && doorTile?.vaultDoor?.phase !== 'opening'; index += 1) {
      step(world);
    }
    expect(doorTile?.vaultDoor?.phase).toBe('opening');
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 30; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('missing vault deadlocks raw: no cash moves anywhere', () => {
    const world = createWorld({ seed: 11 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 4, y: 7 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'branch.open' });
    seatTeller(world);
    const counter = counterId(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const vaultBefore = getVaultCashBalance(world, world.branches[0]);
    ticks(world, 100);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(vaultBefore);
    const staff = world.branches[0].staff[0];
    const carriedAmount =
      staff?.cashTrip !== undefined ? DESK_CASH_CAPACITY_PENCE - MID_BAND_PENCE : 0;
    expect(getDeskCashBalance(world, counter) + carriedAmount).toBe(DESK_CASH_CAPACITY_PENCE);
  });

  it('counter removal sweeps desk cash into the vault', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectDeskCash(world, 80_000);
    const counterItem = world.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counterItem).toBeDefined();
    send(world, { type: 'asset.sell', x: counterItem?.x ?? 0, y: counterItem?.y ?? 0 });
    expect(world.branches[0].items.some((item) => item.id === counter)).toBe(false);
    expect(getDeskCashBalance(world, counter)).toBe(0);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(80_000);
  });

  it('firing mid-trip returns carried cash to source', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const branch = world.branches[0];
    const staff = branch.staff[0];
    for (let index = 0; index < 10 && staff?.cashTrip === undefined; index += 1) step(world);
    expect(staff?.cashTrip).toBeDefined();
    if (staff !== undefined) staff.fired = true;
    ticks(world, 5);
    expect(getDeskCashBalance(world, counter) + getVaultCashBalance(world, branch)).toBe(
      DESK_CASH_CAPACITY_PENCE,
    );
  });

  it('ledger stays balanced in total throughout a trip', () => {
    const world = bankWorld();
    seatTeller(world);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    const totalBefore = Object.values(world.ledger.balances).reduce((sum, v) => sum + v, 0);
    for (let index = 0; index < 150; index += 1) {
      step(world);
      const total = Object.values(world.ledger.balances).reduce((sum, v) => sum + v, 0);
      expect(total).toBe(totalBefore);
    }
  });
});
