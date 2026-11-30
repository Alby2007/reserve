import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  createWorld,
  findPath,
  getRooms,
  getUsableCounters,
  serialise,
  step,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}
function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'staff.hire', role: 'teller' });
  return world;
}
function ticks(world: World, count: number) {
  for (let index = 0; index < count; index += 1) step(world);
}
function busyWorld(): World {
  const world = bankWorld();
  ticks(world, 180);
  expect(world.customers.length).toBeGreaterThan(0);
  return world;
}

describe('M3b changes while people are on site', () => {
  it('serialises immediately after removing a counter used by customers', () => {
    const world = busyWorld();
    send(world, { type: 'item.remove', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(world.customers.every((customer) => customer.counterId !== 'item-1')).toBe(true);
  });

  it('serialises after clearing a hall and makes unserved customers inside leave', () => {
    const world = busyWorld();
    const beforeGaveUp = world.customerFiguresToday.gaveUp;
    const inside = world.customers.filter((customer) => customer.x < 8 && customer.y < 8).length;
    expect(inside).toBeGreaterThan(0);
    send(world, { type: 'room.clear', x: 4, y: 4 });
    expect(() => serialise(world)).not.toThrow();
    expect(
      world.customers.some(
        (customer) => customer.x < 8 && customer.y < 8 && customer.status === 'leaving',
      ),
    ).toBe(true);
    expect(world.customerFiguresToday.gaveUp).toBeGreaterThan(beforeGaveUp);
  });

  it('leaving customers can cross former hall and staff-side restrictions to get out', () => {
    const world = busyWorld();
    send(world, { type: 'room.clear', x: 4, y: 4 });
    const leaving = world.customers.filter((customer) => customer.status === 'leaving').length;
    expect(leaving).toBeGreaterThan(0);
    ticks(world, 80);
    expect(world.customers.filter((customer) => customer.status === 'leaving')).toHaveLength(0);
  });
});

function twoCounterWorld(seed = 9): World {
  const world = bankWorld(seed);
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 2, facing: 'east' });
  send(world, { type: 'staff.hire', role: 'teller' });
  world.tick = 30;
  const first = world.staff[0];
  const second = world.staff[1];
  if (first !== undefined) {
    Object.assign(first, {
      x: 3,
      y: 4,
      status: 'at-counter',
      counterId: 'item-1',
      paidDay: 1,
    });
  }
  if (second !== undefined) {
    Object.assign(second, {
      x: 3,
      y: 2,
      status: 'at-counter',
      counterId: 'item-3',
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
  overrides: Partial<World['customers'][number]> = {},
): World['customers'][number] {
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
    ...overrides,
  };
}

describe('M3b queue behaviour', () => {
  it('stops the queue line before an unwalkable counter staff side', () => {
    const world = bankWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 6, y: 3, facing: 'north' });
    world.tick = 30;
    const teller = world.staff[0];
    if (teller !== undefined) {
      Object.assign(teller, { x: 3, y: 4, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    world.customers.push(
      makeCustomer('customer-1', 5, 4, 'item-1', { queueOrdinal: 1 }),
      makeCustomer('customer-2', 4, 29, 'item-1', { status: 'walking-in' }),
    );
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 2;
    ticks(world, 27);
    const second = world.customers.find((customer) => customer.id === 'customer-2');
    expect(second?.x).toBe(5);
    expect(second?.y).toBe(4);
    expect(second?.status).not.toBe('walking-in');
  });

  it('moves a customer with no route to their queue place after ten minutes', () => {
    const world = twoCounterWorld();
    world.customers.push(makeCustomer('customer-1', 4, 29, 'item-1', { status: 'walking-in' }));
    world.nextCustomerNumber = 2;
    const door = world.grid.tiles[7 * world.grid.width + 4];
    if (door !== undefined) door.structure = 'wall';
    world.layoutRevision += 1;
    ticks(world, 12);
    expect(world.customers.some((candidate) => candidate.id === 'customer-1')).toBe(false);
    expect(world.customerFiguresToday.gaveUp).toBe(1);
  });

  it('removes a leaving customer with no route out after thirty minutes', () => {
    const world = twoCounterWorld();
    world.customers.push(
      makeCustomer('customer-1', 5, 4, null, { status: 'leaving', counterId: null }),
    );
    world.nextCustomerNumber = 2;
    const door = world.grid.tiles[7 * world.grid.width + 4];
    if (door !== undefined) door.structure = 'wall';
    world.layoutRevision += 1;
    ticks(world, 35);
    expect(world.customers.some((customer) => customer.id === 'customer-1')).toBe(false);
  });

  it('moves customers to the back of a new queue and serves only the first person', () => {
    const world = twoCounterWorld();
    const moved = makeCustomer('customer-1', 5, 2, 'item-1', { queueOrdinal: 1 });
    const alreadyQueued = makeCustomer('customer-2', 5, 2, 'item-3', { queueOrdinal: 2 });
    world.customers.push(moved, alreadyQueued);
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 3;
    send(world, { type: 'item.remove', x: 4, y: 4 });
    expect(moved.counterId).toBe('item-3');
    expect(moved.queueOrdinal).toBeGreaterThan(alreadyQueued.queueOrdinal ?? 0);
    step(world);
    expect(alreadyQueued.status).toBe('being-served');
    expect(moved.status).not.toBe('being-served');
    expect(
      world.customers.filter(
        (customer) => customer.counterId === 'item-3' && customer.status === 'being-served',
      ),
    ).toHaveLength(1);
  });

  it('does not count service time as patience or waiting and uses accumulated waiting', () => {
    const world = twoCounterWorld();
    const customer = makeCustomer('customer-1', 5, 4, 'item-1', {
      queueOrdinal: 1,
      patienceRemainingTicks: 10,
    });
    world.customers.push(customer);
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
    const tile = world.grid.tiles[3 * 5 + 2];
    if (tile !== undefined) tile.floor = 'indoor';
    const path = findPath(world, { x: 2, y: 4 }, { x: 2, y: 0 }, 'customer');
    expect(path).not.toBeNull();
    expect(path?.some((position) => position.x === 2 && position.y === 3)).toBe(true);
  });

  it('blocks indoor floor inside an enclosed area that is not a banking hall', () => {
    const world = createWorld({ seed: 4 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.door', x: 4, y: 7 });
    expect(findPath(world, { x: 4, y: 29 }, { x: 4, y: 4 }, 'staff')).not.toBeNull();
    expect(findPath(world, { x: 4, y: 29 }, { x: 4, y: 4 }, 'customer')).toBeNull();
  });

  it('fails counter reachability when customers can only arrive through a vault door', () => {
    const world = bankWorld();
    const door = world.grid.tiles[7 * world.grid.width + 4];
    if (door !== undefined) door.structure = 'vault-door';
    world.layoutRevision += 1;
    const hall = getRooms(world).find((room) => room.roomType === 'banking-hall');
    expect(hall).toBeDefined();
    expect(hall?.valid).toBe(false);
    expect(
      hall?.requirements.find((requirement) => requirement.code === 'counter-sides-inside')?.met,
    ).toBe(false);
    expect(getUsableCounters(world)).toHaveLength(0);
  });
});
