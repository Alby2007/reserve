import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  createPrngState,
  findPath,
  getRooms,
  getUsableCounters,
  getVaultCashCapacity,
  deserialise,
  hashWorld,
  serialise,
  nextPrng,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';
import { castlegateResidents, joinerVisitFor } from './helpers/residents.js';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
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
function wideHallBankWorld(seed = 9): World {
  // Hall one tile wider than bankWorld's so a second counter's two-tile
  // footprint fits clear of the vault wall; positions in x2-6 are unchanged.
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 8, height: 7 });
  send(world, { type: 'build.foundation', x: 8, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 8, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 10, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 10, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  return world;
}
function ticks(world: World, count: number) {
  for (let index = 0; index < count; index += 1) step(world);
}
function deepInsideHall(world: World): boolean {
  // Tiles strictly within the hall interior (beyond the door row), where
  // clearing the room must strand customers.
  return world.branches[0].customers.some(
    (customer) => customer.x >= 2 && customer.x <= 6 && customer.y >= 2 && customer.y <= 6,
  );
}

function busyWorld(): World {
  const world = bankWorld();
  // Step until customers are inside the hall interior. Arrival timing varies
  // with the visit mix, so a fixed tick count is brittle.
  for (let index = 0; index < 2000 && !deepInsideHall(world); index += 1) {
    step(world);
  }
  expect(deepInsideHall(world)).toBe(true);
  return world;
}

describe('M3b changes while people are on site', () => {
  it('serialises immediately after removing a counter used by customers', () => {
    const world = busyWorld();
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(world.branches[0].customers.every((customer) => customer.counterId !== 'item-1')).toBe(
      true,
    );
  });

  it('serialises after clearing a hall and makes unserved customers inside leave', () => {
    const world = busyWorld();
    const beforeGaveUp = world.customerFiguresToday.gaveUp;
    const inside = world.branches[0].customers.filter(
      (customer) => customer.x < 8 && customer.y < 8,
    ).length;
    expect(inside).toBeGreaterThan(0);
    send(world, { type: 'room.clear', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(
      world.branches[0].customers.some(
        (customer) => customer.x < 8 && customer.y < 8 && customer.status === 'leaving',
      ),
    ).toBe(true);
    ticks(world, 12);
    expect(world.customerFiguresToday.gaveUp).toBeGreaterThan(beforeGaveUp);
  });

  it('leaving customers can cross former hall and staff-side restrictions to get out', () => {
    const world = busyWorld();
    send(world, { type: 'room.clear', x: 4, y: 4 });
    const leaving = world.branches[0].customers.filter(
      (customer) => customer.status === 'leaving',
    ).length;
    expect(leaving).toBeGreaterThan(0);
    ticks(world, 80);
    expect(
      world.branches[0].customers.filter((customer) => customer.status === 'leaving'),
    ).toHaveLength(0);
  });
  it('makes customers leave when the hall is reassigned to another room type', () => {
    const world = busyWorld();
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'office' });
    expect(
      world.branches[0].customers.some(
        (customer) => customer.x < 8 && customer.y < 8 && customer.status === 'leaving',
      ),
    ).toBe(true);
    expect(() => serialise(world)).not.toThrow();
  });

  it('lets leaving customers cross a staff-side tile that normal customers cannot use', () => {
    const world = createWorld({ seed: 35, width: 5, height: 5 });
    for (let x = 0; x < 5; x += 1) {
      if (x === 2) continue;
      const tile = world.branches[0].grid.tiles[2 * 5 + x];
      if (tile !== undefined) tile.structure = 'wall';
    }
    world.branches[0].items.push({
      id: 'item-1',
      type: 'teller-counter',
      x: 1,
      y: 2,
      facing: 'east',
      bookValue: 0 as World['branches'][number]['items'][number]['bookValue'],
    });
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer')).toBeNull();
    expect(
      findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer-exit'),
    ).not.toBeNull();
  });
});

function twoCounterWorld(seed = 9): World {
  const world = bankWorld(seed);
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' });
  send(world, { type: 'staff.hire', role: 'teller' });
  world.tick = 30;
  const first = world.branches[0].staff[0];
  const second = world.branches[0].staff[1];
  if (first !== undefined) {
    Object.assign(first, {
      x: 5,
      y: 4,
      status: 'at-counter',
      counterId: 'item-1',
      paidDay: 1,
    });
  }
  if (second !== undefined) {
    Object.assign(second, {
      x: 5,
      y: 2,
      status: 'at-counter',
      counterId: 'item-7',
      paidDay: 1,
    });
  }
  return world;
}

function makeCustomer(
  id: string,
  x: number,
  y: number,
  counterId: string | null,
  overrides: Partial<World['branches'][number]['customers'][number]> = {},
): World['branches'][number]['customers'][number] {
  return {
    id,
    x,
    y,
    status: 'queuing',
    counterId,
    arrivedTick: 30,
    queueOrdinal: null,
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
    residentId: null,
    person: testPerson(),
    transactionType: 'open',
    transactionAmount: 0 as World['branches'][number]['customers'][number]['transactionAmount'],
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
    ...overrides,
  };
}

describe('M3b queue behaviour', () => {
  it('stops the queue line before an unwalkable counter staff side', () => {
    const world = wideHallBankWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 2, y: 3, facing: 'south' });
    world.tick = 30;
    const teller = world.branches[0].staff[0];
    if (teller !== undefined) {
      Object.assign(teller, { x: 5, y: 4, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    world.branches[0].customers.push(
      makeCustomer('customer-1', 3, 4, 'item-1', { queueOrdinal: 1 }),
      makeCustomer('customer-2', 4, 29, 'item-1', { status: 'walking-in' }),
    );
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 2;
    ticks(world, 27);
    const second = world.branches[0].customers.find((customer) => customer.id === 'customer-2');
    expect(second?.x).toBe(3);
    expect(second?.y).toBe(4);
    expect(second?.status).not.toBe('walking-in');
  });

  it('moves a customer with no route to their queue place after ten minutes', () => {
    const world = twoCounterWorld();
    world.branches[0].customers.push(
      makeCustomer('customer-1', 4, 29, 'item-1', { status: 'walking-in' }),
    );
    world.nextCustomerNumber = 2;
    const door = world.branches[0].grid.tiles[7 * world.branches[0].grid.width + 4];
    if (door !== undefined) {
      door.structure = 'wall';
      door.bookValue = toMoney(door.bookValue - 150_000);
      world.ledger.balances['premises'] = toMoney(
        (world.ledger.balances['premises'] ?? 0) - 150_000,
      );
      world.ledger.balances['write-offs'] = toMoney(
        (world.ledger.balances['write-offs'] ?? 0) + 150_000,
      );
    }
    world.branches[0].layoutRevision += 1;
    ticks(world, 12);
    expect(world.branches[0].customers.some((candidate) => candidate.id === 'customer-1')).toBe(
      false,
    );
    expect(world.customerFiguresToday.gaveUp).toBe(1);
  });

  it('removes a leaving customer with no route out after thirty minutes', () => {
    const world = twoCounterWorld();
    world.branches[0].customers.push(
      makeCustomer('customer-1', 3, 4, null, { status: 'leaving', counterId: null }),
    );
    world.nextCustomerNumber = 2;
    const door = world.branches[0].grid.tiles[7 * world.branches[0].grid.width + 4];
    if (door !== undefined) {
      door.structure = 'wall';
      door.bookValue = toMoney(door.bookValue - 150_000);
      world.ledger.balances['premises'] = toMoney(
        (world.ledger.balances['premises'] ?? 0) - 150_000,
      );
      world.ledger.balances['write-offs'] = toMoney(
        (world.ledger.balances['write-offs'] ?? 0) + 150_000,
      );
    }
    world.branches[0].layoutRevision += 1;
    ticks(world, 35);
    expect(world.branches[0].customers.some((customer) => customer.id === 'customer-1')).toBe(
      false,
    );
  });

  it('moves customers to the back of a new queue and serves only the first person', () => {
    const world = twoCounterWorld();
    const moved = makeCustomer('customer-1', 3, 2, 'item-1', { queueOrdinal: 1 });
    const alreadyQueued = makeCustomer('customer-2', 3, 2, 'item-7', { queueOrdinal: 2 });
    world.branches[0].customers.push(moved, alreadyQueued);
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 3;
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(moved.counterId).toBe('item-7');
    expect(moved.queueOrdinal).toBeNull();
    step(world);
    expect(alreadyQueued.status).toBe('being-served');
    expect(moved.status).not.toBe('being-served');
    expect(
      world.branches[0].customers.filter(
        (customer) => customer.counterId === 'item-7' && customer.status === 'being-served',
      ),
    ).toHaveLength(1);
  });

  it('does not count service time as patience or waiting and uses accumulated waiting', () => {
    const world = twoCounterWorld();
    const customer = makeCustomer('customer-1', 3, 4, 'item-1', {
      queueOrdinal: 1,
      patienceRemainingTicks: 10,
    });
    world.branches[0].customers.push(customer);
    world.nextCustomerNumber = 2;
    world.nextCustomerQueueNumber = 2;
    step(world);
    expect(customer.status).toBe('being-served');
    expect(customer.waitedTicks).toBe(1);
    expect(customer.patienceRemainingTicks).toBe(9);
    ticks(world, 2);
    expect(customer.waitedTicks).toBe(1);
    expect(customer.patienceRemainingTicks).toBe(9);
    customer.serviceStartedTick = world.tick;
    customer.serviceDurationTicks = 1;
    step(world);
    expect(world.customerFiguresToday.totalWaitMinutes).toBe(1);
  });
});

describe('M3b customer walkable space', () => {
  it('lets customers cross indoor floor laid outdoors', () => {
    const world = createWorld({ seed: 4, width: 5, height: 5 });
    const tile = world.branches[0].grid.tiles[3 * 5 + 2];
    if (tile !== undefined) tile.floor = 'indoor';
    const path = findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer');
    expect(path).not.toBeNull();
    expect(path?.some((position) => position.x === 2 && position.y === 3)).toBe(true);
  });

  it('blocks indoor floor inside an enclosed area that is not a banking hall', () => {
    const world = createWorld({ seed: 4 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 4, y: 7 });
    expect(findPath(world.branches[0], { x: 4, y: 29 }, { x: 4, y: 4 }, 'staff')).not.toBeNull();
    expect(findPath(world.branches[0], { x: 4, y: 29 }, { x: 4, y: 4 }, 'customer')).toBeNull();
  });

  it('fails counter reachability when customers can only arrive through a vault door', () => {
    const world = bankWorld();
    const door = world.branches[0].grid.tiles[7 * world.branches[0].grid.width + 4];
    if (door !== undefined) {
      door.structure = 'vault-door';
      door.bookValue = toMoney(door.bookValue + 850_000);
      world.ledger.balances['premises'] = toMoney(
        (world.ledger.balances['premises'] ?? 0) + 850_000,
      );
      world.ledger.balances['share-capital'] = toMoney(
        (world.ledger.balances['share-capital'] ?? 0) - 850_000,
      );
    }
    world.branches[0].layoutRevision += 1;
    const hall = getRooms(world.branches[0]).find((room) => room.roomType === 'banking-hall');
    expect(hall).toBeDefined();
    expect(hall?.valid).toBe(false);
    expect(
      hall?.requirements.find((requirement) => requirement.code === 'counter-sides-inside')?.met,
    ).toBe(false);
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
  });
});

function controlledCustomerWorld(): World {
  const world = twoCounterWorld();
  world.branches[0].customers.push(
    makeCustomer('customer-1', 3, 4, 'item-1', { queueOrdinal: 1 }),
    makeCustomer('customer-2', 3, 4, 'item-1', { queueOrdinal: 2 }),
  );
  world.nextCustomerNumber = 3;
  world.nextCustomerQueueNumber = 3;
  return world;
}

describe('M3b service, patience and closing regressions', () => {
  it('interrupts service immediately when the serving teller is fired', () => {
    const world = controlledCustomerWorld();
    const customer = world.branches[0].customers[0];
    if (customer === undefined) throw new Error('missing customer');
    customer.status = 'being-served';
    customer.serviceStartedTick = world.tick;
    customer.serviceDurationTicks = 8;
    send(world, { type: 'staff.fire', staffId: 'staff-1' });
    expect(customer.serviceStartedTick).toBeNull();
    expect(customer.status).not.toBe('being-served');
  });

  it('restarts interrupted service after a counter is lost mid-service', () => {
    const world = controlledCustomerWorld();
    const customer = world.branches[0].customers[0];
    if (customer === undefined) throw new Error('missing customer');
    customer.status = 'being-served';
    customer.serviceStartedTick = world.tick;
    customer.serviceDurationTicks = 8;
    customer.patienceRemainingTicks = 17;
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(customer.counterId).toBe('item-7');
    expect(customer.serviceStartedTick).toBeNull();
    expect(customer.serviceDurationTicks).toBeNull();
    expect(customer.patienceRemainingTicks).toBe(17);
    ticks(world, 3);
    expect(customer.status).toBe('being-served');
    expect(customer.serviceStartedTick).not.toBeNull();
    // The restart re-draws a fresh duration. It may coincidentally equal the
    // interrupted one (8) — that is legitimate behaviour, so the redraw is
    // pinned by the cleared-then-non-null sequence above rather than by
    // inequality against the old value. (The inequality form broke when the
    // credit-memory PRNG stream shift made the fresh draw land on 8.)
    expect(customer.serviceDurationTicks).not.toBeNull();
  });

  it('keeps queue order when a counter is lost mid-queue', () => {
    const world = controlledCustomerWorld();
    const moved = world.branches[0].customers[0];
    const existing = makeCustomer('customer-3', 3, 2, 'item-7', { queueOrdinal: 3 });
    world.branches[0].customers.push(existing);
    world.nextCustomerNumber = 4;
    world.nextCustomerQueueNumber = 4;
    if (moved !== undefined) moved.patienceRemainingTicks = 13;
    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(moved?.counterId).toBe('item-7');
    expect(moved?.queueOrdinal).toBeNull();
    expect(moved?.patienceRemainingTicks).toBe(13);
  });

  it('does not complete shortest or longest service before its exact duration', () => {
    for (const duration of [4, 10]) {
      const world = controlledCustomerWorld();
      const customer = world.branches[0].customers[0];
      if (customer === undefined) throw new Error('missing customer');
      customer.status = 'being-served';
      customer.serviceStartedTick = world.tick;
      customer.serviceDurationTicks = duration;
      ticks(world, duration - 1);
      expect(customer.status).toBe('being-served');
      step(world);
      expect(customer.status).toBe('leaving');
      expect(customer.served).toBe(true);
    }
  });

  it('uses remaining patience exactly and does not restart it after interruption', () => {
    const world = controlledCustomerWorld();
    const first = world.branches[0].customers[0];
    const second = world.branches[0].customers[1];
    if (first === undefined || second === undefined) throw new Error('missing customers');
    first.status = 'being-served';
    first.serviceStartedTick = world.tick;
    first.serviceDurationTicks = 10;
    second.patienceRemainingTicks = 2;
    ticks(world, 2);
    expect(second.status).toBe('leaving');
    expect(world.customerFiguresToday.gaveUp).toBe(1);
  });

  it('makes unserved customers leave at closing and clears the plot soon after', () => {
    const world = controlledCustomerWorld();
    world.tick = 539;
    step(world);
    expect(world.customerFiguresToday.unservedAtClosing).toBe(2);
    expect(world.branches[0].customers.every((customer) => customer.status === 'leaving')).toBe(
      true,
    );
    ticks(world, 61);
    expect(world.branches[0].customers).toHaveLength(0);
  });
});

function verifySaveReloadScenario(createScenario: () => World, ticksToSave: number): void {
  for (let saveTick = 0; saveTick <= ticksToSave; saveTick += 1) {
    const original = createScenario();
    ticks(original, saveTick);
    const restored = deserialise(serialise(original));
    expect(hashWorld(restored)).toBe(hashWorld(original));
    for (let index = 0; index < 15; index += 1) {
      step(original);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(original));
  }
}

describe('M3b persistence and random invariants', () => {
  it('saves and reloads at every tick of a busy customer scenario', () => {
    verifySaveReloadScenario(() => {
      const world = bankWorld(19);
      castlegateResidents(world, 6).forEach((resident, index) => {
        world.town.pendingVisits.push(joinerVisitFor(resident, 9 * 60 + index * 20));
      });
      ticks(world, 150);
      expect(world.branches[0].customers.length).toBeGreaterThan(0);
      return world;
    }, 20);
  }, 30000);

  it('saves and reloads at every tick of a blocked customer scenario', () => {
    verifySaveReloadScenario(() => {
      const world = twoCounterWorld(20);
      world.branches[0].customers.push(
        makeCustomer('customer-1', 3, 4, 'item-1', { status: 'walking-in' }),
      );
      world.nextCustomerNumber = 2;
      const door = world.branches[0].grid.tiles[7 * world.branches[0].grid.width + 4];
      if (door !== undefined) {
        door.structure = 'wall';
        door.bookValue = toMoney(door.bookValue - 150_000);
        world.ledger.balances['premises'] = toMoney(
          (world.ledger.balances['premises'] ?? 0) - 150_000,
        );
        world.ledger.balances['write-offs'] = toMoney(
          (world.ledger.balances['write-offs'] ?? 0) + 150_000,
        );
      }
      world.branches[0].layoutRevision += 1;
      return world;
    }, 20);
  }, 30000);

  it('maintains customer invariants across deterministic random building, hiring, firing and ticks', () => {
    const world = twoCounterWorld(24);
    let randomState = 123456789;
    const random = (): number => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 0x100000000;
    };
    const commands = [
      { type: 'build.wall', from: { x: 8, y: 2 }, to: { x: 8, y: 6 } },
      { type: 'build.demolish', x: 8, y: 2, width: 1, height: 5 },
      { type: 'build.floor', x: 2, y: 2, width: 2, height: 2 },
      { type: 'item.place', itemType: 'desk', x: 2, y: 2, facing: 'north' },
      { type: 'asset.sell', x: 2, y: 2 },
      { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' },
      { type: 'room.clear', x: 4, y: 4 },
      { type: 'staff.hire', role: 'teller' },
      { type: 'staff.fire', staffId: 'staff-1' },
      { type: 'cash.order', amount: 10_000 },
      { type: 'savings.set-rate', rateBps: 500 },
      { type: 'savings.set-account-limit', limit: 100 },
      { type: 'asset.sell', x: 4, y: 4 },
    ] as Command[];

    for (let index = 0; index < 100; index += 1) {
      const command = commands[Math.floor(random() * commands.length)];
      if (command !== undefined) applyCommand(world, command);
      step(world);
      expect(() => serialise(world)).not.toThrow();
      const balanceSum = Object.values(world.ledger.balances).reduce(
        (total, balance) => total + BigInt(balance),
        0n,
      );
      expect(balanceSum).toBe(0n);
      const deposits = world.savingsAccounts.reduce((total, account) => total + account.balance, 0);
      expect((world.ledger.balances[ACCOUNT_IDS.deposits] ?? 0) + deposits).toBe(0);
      expect(world.ledger.balances['cash-branch-1']).toBeLessThanOrEqual(
        getVaultCashCapacity(world),
      );
      expect(world.savingsAccounts.every((account) => account.balance >= 0)).toBe(true);
      const activeCustomers = world.branches[0].customers.filter(
        (customer) => customer.status !== 'leaving',
      );
      const figures = world.customerFiguresToday;
      expect(figures.arrived).toBe(
        figures.served + figures.gaveUp + figures.unservedAtClosing + activeCustomers.length,
      );
      const servedByCounter = new Map<string, number>();
      for (const customer of world.branches[0].customers) {
        if (customer.x < 0 || customer.y < 0) continue;
        const tile =
          world.branches[0].grid.tiles[customer.y * world.branches[0].grid.width + customer.x];
        expect(tile?.structure === 'wall' || tile?.structure === 'vault-door').toBe(false);
        expect(
          world.branches[0].items.some((item) => item.x === customer.x && item.y === customer.y),
        ).toBe(false);
        if (customer.status === 'being-served' && customer.counterId !== null) {
          servedByCounter.set(
            customer.counterId,
            (servedByCounter.get(customer.counterId) ?? 0) + 1,
          );
        }
      }
      expect(Math.max(0, ...servedByCounter.values())).toBeLessThanOrEqual(1);
    }

    ticks(world, 500);
    for (const customer of world.branches[0].customers) {
      expect(customer.x).toBe(-1);
      expect(customer.y).toBe(-1);
    }
    expect(world.branches[0].customers).toHaveLength(0);
  });
});

describe('M3b invalid-tile and boundary regressions', () => {
  it('makes a customer leave when indoor floor becomes newly enclosed non-hall floor', () => {
    const world = createWorld({ seed: 31 });
    const tile = world.branches[0].grid.tiles[4 * world.branches[0].grid.width + 4];
    if (tile !== undefined) {
      tile.floor = 'indoor';
      tile.bookValue = toMoney(10_000);
      world.ledger.balances['premises'] = toMoney(
        (world.ledger.balances['premises'] ?? 0) + 10_000,
      );
      world.ledger.balances['share-capital'] = toMoney(
        (world.ledger.balances['share-capital'] ?? 0) - 10_000,
      );
    }
    world.branches[0].customers.push(
      makeCustomer('customer-1', 4, 4, null, { status: 'walking-in' }),
    );
    world.nextCustomerNumber = 2;
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    const customer = world.branches[0].customers.find((candidate) => candidate.id === 'customer-1');
    expect(customer?.status).toBe('leaving');
    expect(world.customerFiguresToday.gaveUp).toBe(1);
    expect(() => serialise(world)).not.toThrow();
  });

  it('makes a customer leave when their tile becomes a counter staff side', () => {
    const world = wideHallBankWorld(32);
    world.branches[0].customers.push(makeCustomer('customer-1', 6, 4, 'item-1'));
    world.nextCustomerNumber = 2;
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 6, y: 3, facing: 'south' });
    const customer = world.branches[0].customers.find((candidate) => candidate.id === 'customer-1');
    expect(customer?.status).toBe('leaving');
    expect(world.customerFiguresToday.gaveUp).toBe(1);
  });

  it('keeps vault doors closed to leaving customers', () => {
    const world = createWorld({ seed: 33, width: 5, height: 5 });
    for (let x = 0; x < 5; x += 1) {
      const tile = world.branches[0].grid.tiles[2 * 5 + x];
      if (tile !== undefined) tile.structure = x === 2 ? 'vault-door' : 'wall';
    }
    expect(findPath(world.branches[0], { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer-exit')).toBeNull();
  });

  it('generates shortest and longest patience values from the world PRNG', () => {
    function stateForPatience(longest: boolean): number {
      const probe = createPrngState(1);
      for (let state = 1; state < 200000; state += 1) {
        probe.state = state;
        const arrival = nextPrng(probe);
        nextPrng(probe);
        nextPrng(probe);
        const patience = nextPrng(probe);
        if (arrival < 15 / 570 && (longest ? patience >= 15 / 16 : patience < 1 / 16)) {
          return state;
        }
      }
      throw new Error('no deterministic PRNG state found');
    }

    for (const [longest, expected] of [
      [false, 15],
      [true, 30],
    ] as const) {
      const world = twoCounterWorld(34);
      world.tick = 59;
      world.prng.state = stateForPatience(longest);
      // The probe pins the unscaled patience extremes, so the visitor must be
      // a real resident whose personality does not scale patience — anyone
      // but an impatient one.
      const joiner = world.town.residents.find(
        (resident) => resident.bank === 'castlegate' && resident.person.personality !== 'impatient',
      );
      if (joiner === undefined) {
        throw new Error('register has no non-impatient Castlegate resident');
      }
      world.town.pendingVisits.push(joinerVisitFor(joiner, 9 * 60));
      step(world);
      const spawned = world.branches[0].customers.at(-1);
      expect(spawned?.patienceRemainingTicks).toBe(expected);
    }
  });

  it('generates shortest and longest service durations from the world PRNG', () => {
    function stateForService(longest: boolean): number {
      const probe = createPrngState(1);
      for (let state = 1; state < 100000; state += 1) {
        probe.state = state;
        const service = nextPrng(probe);
        if (longest ? service >= 6 / 7 : service < 1 / 7) return state;
      }
      throw new Error('no deterministic PRNG state found');
    }

    for (const [longest, expected] of [
      [false, 4],
      [true, 10],
    ] as const) {
      const world = controlledCustomerWorld();
      world.prng.state = stateForService(longest);
      step(world);
      expect(world.branches[0].customers[0]?.serviceDurationTicks).toBe(expected);
    }
  });
});

describe('M3b closing boundary', () => {
  it('does not complete service exactly at 17:00', () => {
    const world = controlledCustomerWorld();
    const customer = world.branches[0].customers[0];
    if (customer === undefined) throw new Error('missing customer');
    world.tick = 538;
    customer.status = 'being-served';
    customer.serviceStartedTick = 538;
    customer.serviceDurationTicks = 2;
    step(world);
    expect(world.tick).toBe(539);
    step(world);
    expect(world.tick).toBe(540);
    expect(customer.served).toBe(false);
    expect(customer.status).toBe('leaving');
    expect(world.customerFiguresToday.unservedAtClosing).toBeGreaterThan(0);
  });
});
