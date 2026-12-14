/**
 * Customer freeze during cash trips — regression tests for the live defect
 * where every customer froze in place the moment the teller left for the
 * vault. A teller absence must never freeze anyone: walkers keep walking to
 * their queue place, the queue waits with its ordinary patience, and
 * mid-service customers pause and resume when the teller returns — the same
 * interruption machinery that shift-end already used.
 */
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deskCashAccountId,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  DESK_CASH_CAPACITY_PENCE,
  type Customer,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';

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

function injectVaultCash(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test vault injection', [
    { accountId: vaultCashAccountId(world.branches[0]), amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function seatTeller(world: World): void {
  // Trips only run in shift: tick 0 is 08:00, so tick 120 is 10:00 mid-shift.
  if (world.tick < 120) world.tick = 120;
  const branch = world.branches[0];
  const staff = branch.staff[0];
  const chair = branch.items.find((item) => item.type === 'chair' && item.x === 5 && item.y === 4);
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

function walkingCustomer(id: string, x: number, y: number, counter: string): Customer {
  return {
    id,
    residentId: null,
    person: testPerson(),
    x,
    y,
    status: 'walking-in',
    counterId: counter,
    accountId: null,
    transactionType: 'open',
    transactionAmount: toMoney(0),
    product: 'savings',
    served: false,
    arrivedTick: 120,
    queueOrdinal: null,
    waitedTicks: 0,
    patienceRemainingTicks: 400,
    joinerLossCounted: false,
    visitType: 'joiner',
    borrowerId: null,
    serviceStartedTick: null,
    serviceDurationTicks: null,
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

/** Steps until the teller's cash trip starts; returns false if none does. */
function stepUntilTripStarts(world: World, budget: number): boolean {
  const staff = world.branches[0].staff[0];
  for (let index = 0; index < budget; index += 1) {
    step(world);
    if (staff?.cashTrip !== undefined) return true;
  }
  return false;
}

describe('customer behaviour during cash trips', () => {
  it('walking-in customers keep walking to the queue while the teller is away', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectVaultCash(world, 200_000);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    // A walker mid-plot, well short of the queue tiles.
    world.branches[0].customers.push(walkingCustomer('customer-1', 4, 20, counter));
    world.nextCustomerNumber = 2;

    expect(stepUntilTripStarts(world, 10)).toBe(true);
    const staff = world.branches[0].staff[0];
    expect(staff?.cashTrip?.kind).toBe('overflow');

    // Nobody may freeze: the walker's position must keep changing (or reach
    // the queue) across the trip, never constant for five straight ticks
    // while still walking in.
    const customer = world.branches[0].customers.find((c) => c.id === 'customer-1');
    expect(customer).toBeDefined();
    let stationaryTicks = 0;
    let worstRun = 0;
    let lastX = customer?.x ?? -1;
    let lastY = customer?.y ?? -1;
    for (let index = 0; index < 15; index += 1) {
      step(world);
      if (customer === undefined) break;
      if (customer.status === 'walking-in' && customer.x === lastX && customer.y === lastY) {
        stationaryTicks += 1;
        worstRun = Math.max(worstRun, stationaryTicks);
      } else {
        stationaryTicks = 0;
      }
      lastX = customer.x;
      lastY = customer.y;
    }
    expect(worstRun).toBeLessThan(5);

    // And the walker makes real progress toward the queue rather than
    // standing at the plot edge: fifteen ticks is enough to cross the hall.
    expect(customer?.y ?? 99).toBeLessThan(20);
  });

  it('the walker reaches the queue during the trip and is served after return', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectVaultCash(world, 200_000);
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    world.branches[0].customers.push(walkingCustomer('customer-1', 4, 20, counter));
    world.nextCustomerNumber = 2;

    expect(stepUntilTripStarts(world, 10)).toBe(true);

    // Within the length of a return trip the walker reaches the queue.
    let queued = false;
    for (let index = 0; index < 30 && !queued; index += 1) {
      step(world);
      const customer = world.branches[0].customers.find((c) => c.id === 'customer-1');
      queued = customer?.status === 'queuing' || customer?.status === 'being-served';
    }
    expect(queued).toBe(true);

    // Once the teller is back the customer is eventually served and leaves.
    let served = false;
    for (let index = 0; index < 200 && !served; index += 1) {
      step(world);
      const customer = world.branches[0].customers.find((c) => c.id === 'customer-1');
      served = customer === undefined || customer.served;
    }
    expect(served).toBe(true);
  });

  it('a mid-service customer pauses during the trip and completes after return', () => {
    const world = bankWorld();
    seatTeller(world);
    const counter = counterId(world);
    injectVaultCash(world, 200_000);
    // Desk cash below capacity: no trip yet, so service can begin.
    injectDeskCash(world, 5_000);
    // A customer already at the first queue tile when the day begins.
    const customer = walkingCustomer('customer-1', 3, 4, counter);
    Object.assign(customer, { status: 'queuing', queueOrdinal: 1, arrivedTick: 118 });
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber = 2;
    world.nextCustomerQueueNumber = 2;

    // Service begins while the teller is seated.
    let serviceStarted = false;
    for (let index = 0; index < 10 && !serviceStarted; index += 1) {
      step(world);
      serviceStarted = customer.status === 'being-served';
    }
    expect(serviceStarted).toBe(true);

    // A large deposit mid-service pushes the desk to capacity: the teller
    // steps away for the overflow trip with the customer still at the counter.
    injectDeskCash(world, DESK_CASH_CAPACITY_PENCE);
    expect(stepUntilTripStarts(world, 10)).toBe(true);
    const staff = world.branches[0].staff[0];
    expect(staff?.cashTrip?.kind).toBe('overflow');

    // Service must not complete while the counter is physically empty.
    let completedWhileAway = false;
    for (let index = 0; index < 60; index += 1) {
      step(world);
      if (staff?.cashTrip !== undefined && customer.served) completedWhileAway = true;
      if (customer.served) break;
    }
    expect(completedWhileAway).toBe(false);
    // The customer is eventually served once the teller returns.
    expect(customer.served).toBe(true);
  });
});
