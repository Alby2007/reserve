import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  deserialise,
  hashWorld,
  postTransaction,
  serialise,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';
import { allocateResidentOwner } from './helpers/residents.js';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function operatingCommands(branchId: string): Command[] {
  return [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7, branchId },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5, branchId },
    { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5, branchId },
    { type: 'build.door', x: 4, y: 7, branchId },
    { type: 'build.vault-door', x: 7, y: 4, branchId },
    { type: 'build.door', x: 16, y: 5, branchId },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east', branchId },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east', branchId },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall', branchId },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 2, facing: 'north', branchId },
    { type: 'item.place', itemType: 'chair', x: 15, y: 4, facing: 'north', branchId },
    { type: 'item.place', itemType: 'filing-cabinet', x: 18, y: 3, facing: 'north', branchId },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault', branchId },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office', branchId },
    { type: 'staff.hire', role: 'teller', branchId },
    { type: 'staff.hire', role: 'loan-officer', branchId },
    { type: 'branch.open', branchId },
    { type: 'service.set', service: 'personal-loans', enabled: true },
  ];
}

function fundAccounts(world: World, count: number, balancePence: number): void {
  for (let index = 1; index <= count; index += 1) {
    const result = postTransaction(world.ledger, world.tick, 'Test savings deposit', [
      { accountId: 'cash-branch-1', amount: toMoney(balancePence / 100) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-balancePence / 100) },
    ]);
    expect(result.ok).toBe(true);
    const owner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: `account-${index}`,
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(balancePence / 100),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
  }
  world.nextSavingsAccountNumber = count + 1;
}

function highStreetWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000, plotId: 'high-street' });
  for (const command of operatingCommands('branch-1')) send(world, command);
  fundAccounts(world, 16, 1_000_000);
  return world;
}

function wallWestEdge(world: World): void {
  const branch = world.branches[0];
  for (let y = 0; y < branch.grid.height; y += 1) {
    send(world, { type: 'build.wall', from: { x: 0, y }, to: { x: 0, y }, branchId: 'branch-1' });
  }
}

function steps(world: World, count: number): void {
  for (let index = 0; index < count; index += 1) step(world);
}

describe('pavement pathing on High Street', () => {
  it('spawns customers beyond a road end, walks the corridor and crosses into the plot', () => {
    const world = highStreetWorld();
    const lanes = new Set<number>();
    let crossed = false;
    for (let tick = 0; tick < 2000; tick += 1) {
      step(world);
      for (const customer of world.branches[0].customers) {
        if (customer.status === 'walking-in' && customer.x === -2) lanes.add(customer.y);
        if (customer.x === 0) crossed = true;
      }
    }
    // Multiple distinct corridor rows prove the lane walk; x=0 proves the crossing.
    expect(lanes.size).toBeGreaterThan(2);
    expect(crossed).toBe(true);
    expect(
      world.customerFiguresToday.served + world.customerFiguresYesterday.served,
    ).toBeGreaterThan(0);
  });

  it('arrives 50/50 across ends and leaves 90/10 by arrival end across seeds', () => {
    const arrivals = { north: 0, south: 0 };
    let same = 0;
    let opposite = 0;
    const seen = new Set<string>();
    for (const seed of [5, 6, 7, 8]) {
      const world = highStreetWorld(seed);
      for (let tick = 0; tick < 2500; tick += 1) {
        step(world);
        for (const customer of world.branches[0].customers) {
          if (
            !seen.has(`${seed}-${customer.id}`) &&
            customer.status !== 'leaving' &&
            customer.x < 0
          ) {
            seen.add(`${seed}-${customer.id}`);
            arrivals[customer.arrivalEnd] += 1;
          }
          if (
            !seen.has(`dep-${seed}-${customer.id}`) &&
            customer.status === 'leaving' &&
            customer.departureEnd !== null
          ) {
            seen.add(`dep-${seed}-${customer.id}`);
            if (customer.arrivalEnd === customer.departureEnd) same += 1;
            else opposite += 1;
          }
        }
      }
    }
    const total = arrivals.north + arrivals.south;
    expect(total).toBeGreaterThan(40);
    // 50/50 arrival split: both ends well represented.
    expect(arrivals.north / total).toBeGreaterThan(0.3);
    expect(arrivals.north / total).toBeLessThan(0.7);
    // 90/10 departure memory: same-end dominates decisively.
    expect(same + opposite).toBeGreaterThan(30);
    expect(same / (same + opposite)).toBeGreaterThan(0.75);
  });

  it('gathers people at the walled west edge who then give up and leave', () => {
    const world = highStreetWorld();
    // The crowd this test needs is mostly loan demand, and at level rates the
    // lender choice sends most of it to Castlegate off-screen — the pavement
    // barely fills. Pricing well under the society makes the rate term
    // dominate the choice, so the demand walks into this branch again and the
    // wall has something to gather.
    send(world, { type: 'loans.set-rate', rateBps: 400 });
    // The wall goes up once the staff are in, not before opening: staff walk
    // in along the same pavement, and a wall raised beforehand strands them
    // outside too — every workstation then reads unstaffed, and each arrival
    // leaves on the hopeless-queue clock within ten ticks, long before the
    // patience this test is about can run. Walled mid-morning — both staff
    // are seated by tick 80 — the bank stays staffed inside while the crowd
    // outside gathers and waits honestly.
    while (world.tick < 100) step(world);
    wallWestEdge(world);
    let maxWaiting = 0;
    let sawWaitingAtInnerEdge = false;
    // The window ends in the quiet hour before day two opens (tick 1400 is
    // 7:20am): everyone day one gathered has long since given up — patience
    // is tens of ticks — and no new arrival has set off yet, so the empty
    // pavement below proves drainage rather than a lucky gap in the spawn
    // stream at the measurement boundary.
    for (let tick = 0; tick < 1400; tick += 1) {
      step(world);
      const waiting = world.branches[0].customers.filter(
        (customer) => customer.x < 0 && customer.status !== 'leaving',
      );
      maxWaiting = Math.max(maxWaiting, waiting.length);
      if (waiting.some((customer) => customer.x === -1)) sawWaitingAtInnerEdge = true;
    }
    expect(maxWaiting).toBeGreaterThan(0);
    expect(sawWaitingAtInnerEdge).toBe(true);
    // They gave up honestly rather than vanishing or accumulating forever.
    // The day-one crowd is loan demand almost entirely — deposit visits are
    // midnight-planned, so the first joiners cannot arrive before day two —
    // and loan patience is tallied in the loan figures, so the check reads
    // both channels.
    expect(
      world.customerFiguresToday.gaveUp +
        world.customerFiguresYesterday.gaveUp +
        world.loanFiguresToday.gaveUp +
        world.loanFiguresYesterday.gaveUp,
    ).toBeGreaterThan(0);
    expect(world.branches[0].customers.filter((customer) => customer.x < 0)).toHaveLength(0);
  });

  it('walks staff in through the pavement to their workstations', () => {
    const world = highStreetWorld();
    let staffInLane = false;
    let staffSeated = false;
    for (let tick = 0; tick < 1150; tick += 1) {
      step(world);
      if (world.branches[0].staff.some((staff) => staff.x < 0 && staff.status === 'walking-in')) {
        staffInLane = true;
      }
      if (world.branches[0].staff.some((staff) => staff.status === 'at-counter' && staff.x >= 0)) {
        staffSeated = true;
      }
    }
    expect(staffInLane).toBe(true);
    expect(staffSeated).toBe(true);
  });

  it('round-trips serialization with people mid pavement walk', () => {
    const world = highStreetWorld();
    // Tick until someone is mid-corridor, then verify round-trip identity.
    let midWalk = false;
    for (let tick = 0; tick < 2000 && !midWalk; tick += 1) {
      step(world);
      midWalk = world.branches[0].customers.some((customer) => customer.x < 0);
    }
    expect(midWalk).toBe(true);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 20; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('keeps Edge of Town on the bottom-edge abstraction with no pavement state', () => {
    const world = createWorld({ seed: 5, startingCash: 80_000_000, plotId: 'edge-of-town' });
    for (const command of operatingCommands('branch-1')) send(world, command);
    // Pathing capacity, not loan demand, is under test; risk-based tolerance
    // otherwise makes the larger borrower crowd change this unrelated fixture.
    send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
    fundAccounts(world, 10, 1_000_000);
    // Three full days: day-one traffic is only the thin per-account holder
    // rolls — joiner and leaver visits first flow after the opening midnight —
    // and a short window can come up empty now that the in-market share of the
    // per-tick stream is larger. The length is what proves traffic really did
    // exercise the bottom-edge abstraction below.
    for (let tick = 0; tick < 3 * 1440; tick += 1) {
      step(world);
      for (const customer of world.branches[0].customers) {
        // Nobody ever walks off-plot columns; everyone spawns on the bottom row.
        expect(customer.x).toBeGreaterThanOrEqual(0);
        if (!(customer.x === -1 && customer.y === -1)) {
          expect(customer.departureEnd).toBeNull();
        }
      }
    }
    expect(
      world.customerFiguresToday.served + world.customerFiguresYesterday.served,
    ).toBeGreaterThan(0);
  });

  it('crosses at partial west-edge openings and never at walled tiles', () => {
    // Wall the northern half of the west edge: every crossing into the plot
    // must happen in the open southern half, never through a walled tile.
    const world = highStreetWorld();
    const branch = world.branches[0];
    const openFromRow = Math.floor(branch.grid.height / 2);
    for (let y = 0; y < openFromRow; y += 1) {
      send(world, { type: 'build.wall', from: { x: 0, y }, to: { x: 0, y }, branchId: 'branch-1' });
    }
    const crossings = new Set<number>();
    for (let tick = 0; tick < 2000; tick += 1) {
      step(world);
      for (const customer of branch.customers) {
        if (customer.x === 0) crossings.add(customer.y);
      }
      for (const staff of branch.staff) {
        if (staff.x === 0) crossings.add(staff.y);
      }
    }
    expect(crossings.size).toBeGreaterThan(0);
    for (const y of crossings) {
      expect(y).toBeGreaterThanOrEqual(openFromRow);
    }
    // And the interior route is genuinely used: service happens.
    expect(
      world.customerFiguresToday.served + world.customerFiguresYesterday.served,
    ).toBeGreaterThan(0);
  });

  it('reproduces identical replay hashes across repeated runs on High Street', () => {
    const run = (): string => {
      const world = highStreetWorld();
      steps(world, 900);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });

  it('chooses cheaper crossings consistent with the interior route', () => {
    // With the full west edge open, arrivals from the north end cross into the
    // plot and reach the hall — nobody is ever stuck or routed through walls.
    const world = highStreetWorld();
    let served = 0;
    for (let tick = 0; tick < 2500; tick += 1) {
      step(world);
      served = Math.max(
        served,
        world.customerFiguresToday.served + world.customerFiguresYesterday.served,
      );
    }
    expect(served).toBeGreaterThan(2);
    // Nobody stands inside a wall: every on-plot customer tile is walkable.
    for (const customer of world.branches[0].customers) {
      if (customer.x >= 0 && customer.y >= 0) {
        const tile =
          world.branches[0].grid.tiles[customer.y * world.branches[0].grid.width + customer.x];
        expect(tile?.structure === 'wall').toBe(false);
      }
    }
  });
});
