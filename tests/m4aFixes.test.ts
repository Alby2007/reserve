import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';

import {
  applyCommand,
  createWorld,
  findPath,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';

import { measuredPanelTop } from '../packages/game/src/panelLayout';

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
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'staff.hire', role: 'teller' });
  return world;
}

function twoCounterWorld(): World {
  const world = bankWorld();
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

describe('M4a carry-over fixes', () => {
  it('does not reserve a queue ordinal while a reassigned customer is still walking', () => {
    const world = twoCounterWorld();
    const moved = makeCustomer('customer-1', 3, 4, 'item-1', 1);
    const alreadyQueued = makeCustomer('customer-2', 3, 2, 'item-3', 2);
    world.branches[0].customers.push(moved, alreadyQueued);
    world.nextCustomerNumber = 3;
    world.nextCustomerQueueNumber = 3;

    send(world, { type: 'asset.sell', x: 4, y: 4 });
    expect(moved.counterId).toBe('item-3');
    expect(moved.queueOrdinal).toBeNull();

    for (let index = 0; index < 7 && moved.queueOrdinal === null; index += 1) {
      step(world);
      if (moved.queueOrdinal === null) expect(moved.status).toBe('walking-in');
    }

    expect(moved.queueOrdinal).not.toBeNull();
    expect(moved.status).toBe('queuing');
    expect(moved.queueOrdinal).toBeGreaterThan(alreadyQueued.queueOrdinal ?? 0);
  });

  it('keeps enclosed walking areas independent between worlds at the same layout revision', () => {
    const enclosed = createWorld({ seed: 21, width: 6, height: 6 });
    send(enclosed, { type: 'build.foundation', x: 1, y: 1, width: 3, height: 3 });
    send(enclosed, { type: 'build.door', x: 2, y: 3 });

    const open = createWorld({ seed: 21, width: 6, height: 6 });
    send(open, { type: 'build.floor', x: 2, y: 2, width: 1, height: 1 });
    send(open, { type: 'build.floor', x: 4, y: 4, width: 1, height: 1 });
    expect(enclosed.branches[0].layoutRevision).toBe(open.branches[0].layoutRevision);

    expect(findPath(enclosed.branches[0], { x: 2, y: 5 }, { x: 2, y: 2 }, 'customer')).toBeNull();
    expect(findPath(open.branches[0], { x: 2, y: 5 }, { x: 2, y: 2 }, 'customer')).not.toBeNull();
  });

  it('places panel tops eight pixels below the measured header bottom', () => {
    expect(measuredPanelTop(42)).toBe('50px');
    expect(measuredPanelTop(0)).toBe('8px');
  });
});
