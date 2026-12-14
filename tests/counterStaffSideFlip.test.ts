import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  findPath,
  getUsableCounters,
  step,
  tellerCounterStatus,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';
import { testPerson } from './helpers/people.js';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function hallWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 8 });
  send(world, { type: 'build.door', x: 5, y: 8 });
  return world;
}

function counterStatus(world: World): { usable: boolean; reasons: string[] } {
  const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
  if (counter === undefined) throw new Error('missing counter');
  return tellerCounterStatus(world.branches[0], counter);
}

function makeCustomer(
  id: string,
  x: number,
  y: number,
  counterId: string,
  queueOrdinal: number,
): World['branches'][number]['customers'][number] {
  return {
    id,
    x,
    y,
    status: 'queuing',
    counterId,
    arrivedTick: 30,
    queueOrdinal,
    waitedTicks: 0,
    patienceRemainingTicks: 200,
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
    transactionAmount: toMoney(10_000),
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

describe('counter staff-side flip', () => {
  it('staffs a south-facing counter from a chair south of either footprint half', () => {
    for (const chairX of [4, 5]) {
      const world = hallWorld();
      send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'south' });
      send(world, { type: 'item.place', itemType: 'chair', x: chairX, y: 5, facing: 'south' });
      send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
      expect(counterStatus(world).usable).toBe(true);
      expect(getUsableCounters(world.branches[0])).toHaveLength(1);
    }
  });

  it('rejects a chair on the old staff side, now the customer side', () => {
    // South-facing counter: north was the staff side before the flip.
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'south' });
    send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
    const status = counterStatus(world);
    expect(status.usable).toBe(false);
    expect(status.reasons).toContain('no chair behind the counter');
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
  });

  it('rejects an east-facing chair on the old west staff side', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
    expect(counterStatus(world).usable).toBe(false);
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
  });

  it('serves customers at the north interaction tile of a south-facing counter, queue extending north', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 5, facing: 'south' });
    send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
    send(world, { type: 'staff.hire', role: 'teller' });
    world.tick = 30;
    const teller = world.branches[0].staff[0];
    if (teller !== undefined) {
      Object.assign(teller, { x: 4, y: 5, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    world.branches[0].customers.push(
      makeCustomer('customer-1', 4, 3, 'item-1', 1),
      makeCustomer('customer-2', 5, 6, 'item-1', 0),
    );
    world.branches[0].customers[1]!.status = 'walking-in';
    world.branches[0].customers[1]!.queueOrdinal = null;
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 2;
    step(world);
    const first = world.branches[0].customers.find((customer) => customer.id === 'customer-1');
    if (first !== undefined) {
      first.serviceStartedTick = world.tick;
      first.serviceDurationTicks = 100;
    }
    for (let index = 0; index < 10; index += 1) step(world);
    const second = world.branches[0].customers.find((customer) => customer.id === 'customer-2');
    // The interaction tile one tile north of the anchor is occupied by the
    // first customer; the queue extends further north, so the walking customer
    // bunches at the end of the line.
    expect(second?.status).not.toBe('walking-in');
    expect({ x: second?.x, y: second?.y }).toEqual({ x: 4, y: 2 });
  });

  it('serves customers at the west interaction tile of an east-facing counter, queue extending west', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
    send(world, { type: 'staff.hire', role: 'teller' });
    world.tick = 30;
    const teller = world.branches[0].staff[0];
    if (teller !== undefined) {
      Object.assign(teller, { x: 5, y: 4, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    }
    world.branches[0].customers.push(
      makeCustomer('customer-1', 3, 4, 'item-1', 1),
      makeCustomer('customer-2', 5, 6, 'item-1', 0),
    );
    world.branches[0].customers[1]!.status = 'walking-in';
    world.branches[0].customers[1]!.queueOrdinal = null;
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 2;
    step(world);
    const first = world.branches[0].customers.find((customer) => customer.id === 'customer-1');
    if (first !== undefined) {
      first.serviceStartedTick = world.tick;
      first.serviceDurationTicks = 100;
    }
    for (let index = 0; index < 10; index += 1) step(world);
    const second = world.branches[0].customers.find((customer) => customer.id === 'customer-2');
    expect(second?.status).not.toBe('walking-in');
    expect({ x: second?.x, y: second?.y }).toEqual({ x: 2, y: 4 });
  });

  it('blocks customers from crossing the faced staff side but not the customer side', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'south' });
    send(world, { type: 'room.assign', x: 6, y: 6, roomType: 'banking-hall' });
    // The tile south of the anchor is the staff side: customers cannot path
    // onto it, while the customer-side tile north of the anchor stays open.
    expect(findPath(world.branches[0], { x: 4, y: 7 }, { x: 4, y: 5 }, 'customer')).toBeNull();
    expect(findPath(world.branches[0], { x: 4, y: 7 }, { x: 4, y: 3 }, 'customer')).not.toBeNull();
  });
});
