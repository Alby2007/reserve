import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';

import {
  applyCommand,
  createPrngState,
  createWorld,
  deserialise,
  getUsableLoanDesks,
  hashWorld,
  nextPrng,
  serialise,
  step,
  type Command,
  type World,
} from '@reserve/sim';
import { formatStaffStatus } from '../packages/game/src/staffText';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

/**
 * Hall, vault and a large office with two north-facing desks. Each desk has a
 * front (officer) chair and a rear (applicant) chair, plus one free floor tile
 * beyond the rear chair, so each line has two waiting places.
 */
function createTwoDeskWorld(startingCash = 30_000_000): World {
  const world = createWorld({ seed: 7, startingCash });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 7, height: 6 });
  send(world, { type: 'build.door', x: 3, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 3 });
  send(world, { type: 'build.door', x: 12, y: 6 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'south' });
  send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'south' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'south' });
  send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'south' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 14, y: 3, roomType: 'office' });
  return world;
}

function makeLoanCustomer(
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
    patienceRemainingTicks: 600,
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    joinerLossCounted: false,
    visitType: 'loan',
    product: null,
    accountId: null,
    borrowerId: null,
    residentId: null,
    person: testPerson(),
    transactionType: 'none',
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

function staffBothDesks(world: World): void {
  send(world, { type: 'staff.hire', role: 'loan-officer' });
  send(world, { type: 'staff.hire', role: 'loan-officer' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  send(world, { type: 'savings.set-account-limit', limit: 0 });
  world.tick = 30;
  const desks = getUsableLoanDesks(world.branches[0]);
  world.branches[0].staff.forEach((staff, index) => {
    const desk = desks[index];
    if (desk === undefined) return;
    Object.assign(staff, {
      x: desk.chair.x,
      y: desk.chair.y,
      status: 'at-counter',
      counterId: desk.desk.id,
      paidDay: 1,
    });
  });
}

function deskIds(world: World): string[] {
  return getUsableLoanDesks(world.branches[0]).map(({ desk }) => desk.id);
}

describe('M4b fix: waiting places', () => {
  it('computes the line as rear chair then free floor tiles beyond', () => {
    const world = createTwoDeskWorld();
    const desks = getUsableLoanDesks(world.branches[0]);
    expect(desks).toHaveLength(2);
    const first = desks.find(({ desk }) => desk.x === 13);
    expect(first?.places).toEqual([
      { x: 13, y: 4 },
      { x: 13, y: 5 },
    ]);
  });

  it('stops the line at any item, including another chair', () => {
    const world = createTwoDeskWorld();
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 5, facing: 'south' });
    const first = getUsableLoanDesks(world.branches[0]).find(({ desk }) => desk.x === 13);
    expect(first?.places).toEqual([{ x: 13, y: 4 }]);
  });

  it('reassigns overflow applicants to a free place at another staffed desk', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    const [deskA, deskB] = deskIds(world);
    // Three applicants at a two-place desk: the last must move to the other desk.
    world.branches[0].customers.push(
      makeLoanCustomer('customer-91', 13, 4, deskA ?? null, { queueOrdinal: 1 }),
      makeLoanCustomer('customer-92', 13, 5, deskA ?? null, { queueOrdinal: 2 }),
      makeLoanCustomer('customer-93', 12, 5, deskA ?? null, { queueOrdinal: 3 }),
    );
    world.nextCustomerNumber = 94;
    world.nextCustomerQueueNumber = 4;
    step(world);
    const overflow = world.branches[0].customers.find((customer) => customer.id === 'customer-93');
    expect(overflow?.counterId).toBe(deskB);
  });

  it('counts overflow applicants as gave up when every staffed desk is full', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    // Remove the second desk entirely so only one staffed desk remains.
    send(world, { type: 'asset.sell', x: 15, y: 3 });
    const deskA = deskIds(world)[0];
    const gaveUpBefore = world.loanFiguresToday.gaveUp;
    world.branches[0].customers.push(
      makeLoanCustomer('customer-91', 13, 4, deskA ?? null, { queueOrdinal: 1 }),
      makeLoanCustomer('customer-92', 13, 5, deskA ?? null, { queueOrdinal: 2 }),
      makeLoanCustomer('customer-93', 12, 5, deskA ?? null, { queueOrdinal: 3 }),
    );
    world.nextCustomerNumber = 94;
    world.nextCustomerQueueNumber = 4;
    step(world);
    const overflow = world.branches[0].customers.find((customer) => customer.id === 'customer-93');
    expect(overflow?.status).toBe('leaving');
    expect(world.loanFiguresToday.gaveUp).toBe(gaveUpBefore + 1);
  });

  it('keeps applicants waiting in line without sharing tiles when no desk is staffed', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    const [deskA] = deskIds(world);
    world.branches[0].customers.push(
      makeLoanCustomer('customer-91', 13, 4, deskA ?? null, { queueOrdinal: 1 }),
      makeLoanCustomer('customer-92', 13, 5, deskA ?? null, { queueOrdinal: 2 }),
    );
    world.nextCustomerNumber = 93;
    world.nextCustomerQueueNumber = 3;
    for (const staff of world.branches[0].staff)
      send(world, { type: 'staff.fire', staffId: staff.id });
    for (let tick = 0; tick < 30; tick += 1) {
      step(world);
      const waitingNow = world.branches[0].customers.filter(
        (customer) => customer.visitType === 'loan' && customer.status !== 'leaving',
      );
      const tiles = waitingNow.map((customer) => `${customer.x},${customer.y}`);
      expect(new Set(tiles).size).toBe(tiles.length);
      // They wait in line for the unstaffed timeout before giving up.
      if (tick === 5) expect(waitingNow.length).toBe(2);
    }
    const waiting = world.branches[0].customers.filter(
      (customer) => customer.visitType === 'loan' && customer.status !== 'leaving',
    );
    expect(waiting).toHaveLength(0);
    expect(world.loanFiguresToday.gaveUp).toBeGreaterThan(0);
  });
});

describe('M4b fix: chairs, offices and figures', () => {
  it('rejects a desk whose only customer path crosses another chair', () => {
    // Inverted-geometry construction: the applicant chair at 13,4 is hemmed in
    // by filing cabinets at 12,4 and 14,4 and the desk itself at 13,3, so the
    // only approach is from 13,5 to the south. A stray chair occupying 13,5
    // blocks applicants under the chair rules — the desk is not usable. With
    // 13,5 free the same desk is usable.
    const buildOffice = (withBlockingChair: boolean): World => {
      const world = createWorld({ seed: 7, startingCash: 30_000_000 });
      send(world, { type: 'build.foundation', x: 11, y: 1, width: 8, height: 6 });
      send(world, { type: 'build.door', x: 16, y: 6 });
      send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 12, y: 4, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 14, y: 4, facing: 'north' });
      if (withBlockingChair) {
        send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 5, facing: 'north' });
      }
      send(world, { type: 'room.assign', x: 13, y: 3, roomType: 'office' });
      return world;
    };
    expect(getUsableLoanDesks(buildOffice(true).branches[0])).toHaveLength(0);
    expect(getUsableLoanDesks(buildOffice(false).branches[0])).toHaveLength(1);
  });

  it('never routes applicants through or onto chairs of other desks', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    const forbiddenChairTiles = new Set(['13,2', '15,2', '15,4']);
    // 15,4 is the applicant chair of desk B: forbidden for desk A applicants.
    // 13,2 and 15,2 are the officer chairs: forbidden for everyone.
    const violations: string[] = [];
    for (let tick = 0; tick < 1440 * 2; tick += 1) {
      step(world);
      for (const customer of world.branches[0].customers) {
        if (customer.visitType !== 'loan' || customer.x < 0) continue;
        const tileKey = `${customer.x},${customer.y}`;
        if (!forbiddenChairTiles.has(tileKey)) continue;
        const ownPlace =
          customer.counterId !== null && tileKey === ownApplicantChair(world, customer.counterId);
        if (!ownPlace) violations.push(`${customer.id} on ${tileKey} at tick ${world.tick}`);
      }
    }
    expect(violations).toEqual([]);
    expect(world.loanFiguresToday.arrived + world.loanFiguresYesterday.arrived).toBeGreaterThan(0);
  });

  it('counts applicants as turned away when there is no usable loan desk', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    // Remove every applicant chair: no usable loan desk remains.
    send(world, { type: 'asset.sell', x: 13, y: 4 });
    send(world, { type: 'asset.sell', x: 15, y: 4 });
    expect(getUsableLoanDesks(world.branches[0])).toHaveLength(0);
    let turnedAway = 0;
    for (let tick = 0; tick < 1440 * 3 && turnedAway === 0; tick += 1) {
      step(world);
      turnedAway = world.loanFiguresToday.turnedAway + world.loanFiguresYesterday.turnedAway;
    }
    expect(turnedAway).toBeGreaterThan(0);
  });

  it('counts loan applicants unserved at closing and balances the daily figures', () => {
    const world = createTwoDeskWorld();
    staffBothDesks(world);
    // Run one full day and then some.
    for (let tick = 0; tick < 1440 + 30; tick += 1) step(world);
    const yesterday = world.loanFiguresYesterday;
    expect(yesterday.arrived).toBeGreaterThan(0);
    expect(yesterday.arrived).toBe(
      yesterday.interviewed + yesterday.gaveUp + yesterday.unservedAtClosing,
    );
  });

  it('reads loan officer status as at desk or no desk', () => {
    expect(formatStaffStatus('at-counter', 'loan-officer')).toBe('At desk');
    expect(formatStaffStatus('no-counter', 'loan-officer')).toBe('No desk');
    expect(formatStaffStatus('at-counter', 'teller')).toBe('At counter');
    expect(formatStaffStatus('at-counter')).toBe('At counter');
  });
});

function ownApplicantChair(world: World, deskId: string): string | null {
  const usable = getUsableLoanDesks(world.branches[0]).find(({ desk }) => desk.id === deskId);
  if (usable === undefined) return null;
  return `${usable.applicantChair.x},${usable.applicantChair.y}`;
}

describe('M4b fix: 28 days of random office layout changes', () => {
  it('keeps loan invariants through random desk, chair, wall and door changes', () => {
    const world = createWorld({ seed: 21, startingCash: 30_000_000 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.door', x: 3, y: 7 });
    send(world, { type: 'build.vault-door', x: 7, y: 3 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
    send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
    send(world, { type: 'build.foundation', x: 11, y: 1, width: 7, height: 6 });
    send(world, { type: 'build.door', x: 12, y: 6 });
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 16, y: 2, facing: 'north' });
    send(world, { type: 'room.assign', x: 14, y: 3, roomType: 'office' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'branch.open' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'savings.set-account-limit', limit: 0 });

    const random = createPrngState(7);
    const interior: Array<[number, number]> = [];
    for (let x = 12; x <= 16; x += 1) for (let y = 2; y <= 5; y += 1) interior.push([x, y]);
    const wallSpots: Array<[number, number]> = [];
    for (let x = 12; x <= 16; x += 1) wallSpots.push([x, 6]);
    for (let y = 2; y <= 5; y += 1) {
      wallSpots.push([11, y]);
      wallSpots.push([17, y]);
    }

    const mutations: Array<() => Command> = [
      () => {
        const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
        return { type: 'item.place', itemType: 'chair', x, y, facing: 'north' };
      },
      () => {
        const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
        return { type: 'item.place', itemType: 'desk', x, y, facing: 'south' };
      },
      () => {
        const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
        return { type: 'asset.sell', x, y };
      },
      () => {
        const [x, y] = wallSpots[Math.floor(nextPrng(random) * wallSpots.length)] ?? [12, 6];
        return { type: 'build.door', x, y };
      },
      () => {
        const [x, y] = wallSpots[Math.floor(nextPrng(random) * wallSpots.length)] ?? [12, 6];
        return { type: 'build.demolish', x, y, width: 1, height: 1 };
      },
      () => {
        const [x, y] = interior[Math.floor(nextPrng(random) * interior.length)] ?? [12, 2];
        return { type: 'build.wall', from: { x, y }, to: { x, y } };
      },
    ];

    const days = 28;
    const totals = { arrived: 0, interviewed: 0, gaveUp: 0, unservedAtClosing: 0 };
    let previousYesterdayArrived = 0;
    for (let tick = 0; tick < 1440 * days; tick += 1) {
      if (nextPrng(random) < 0.004) {
        const mutation = mutations[Math.floor(nextPrng(random) * mutations.length)];
        if (mutation !== undefined) applyCommand(world, mutation());
      }
      step(world);

      // No two waiting or interviewed applicants share a tile.
      const settled = world.branches[0].customers.filter(
        (customer) =>
          customer.visitType === 'loan' &&
          customer.x >= 0 &&
          (customer.status === 'queuing' || customer.status === 'being-served'),
      );
      const tiles = settled.map((customer) => `${customer.x},${customer.y}`);
      expect(new Set(tiles).size).toBe(tiles.length);

      // No applicant waits on a chair other than their own desk's applicant chair.
      for (const customer of settled) {
        const chair = world.branches[0].items.find(
          (item) => item.type === 'chair' && item.x === customer.x && item.y === customer.y,
        );
        if (chair === undefined) continue;
        expect(ownApplicantChair(world, customer.counterId ?? '')).toBe(
          `${customer.x},${customer.y}`,
        );
      }

      // End-of-day figures balance: every arrival resolves to exactly one outcome.
      if (world.tick % 1440 === 0 && world.tick > 0) {
        const yesterday = world.loanFiguresYesterday;
        if (yesterday.arrived !== previousYesterdayArrived) {
          previousYesterdayArrived = yesterday.arrived;
        }
        expect(yesterday.arrived).toBe(
          yesterday.interviewed + yesterday.gaveUp + yesterday.unservedAtClosing,
        );
        totals.arrived += yesterday.arrived;
        totals.interviewed += yesterday.interviewed;
        totals.gaveUp += yesterday.gaveUp;
        totals.unservedAtClosing += yesterday.unservedAtClosing;
      }

      if (world.tick % 720 === 0) {
        const restored = deserialise(serialise(world));
        expect(hashWorld(restored)).toBe(hashWorld(world));
      }
    }
    expect(totals.arrived).toBeGreaterThan(0);
    // Nobody stuck: after the final closing everyone is off the plot.
    for (const customer of world.branches[0].customers) {
      expect(customer.x).toBe(-1);
    }
  }, 30000);
});
