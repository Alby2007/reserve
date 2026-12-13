import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  breakageNoun,
  brokenWorkstations,
  createWorld,
  getUsableCounters,
  getUsableLoanDesks,
  hashWorld,
  workstationBreakageAfter,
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

/**
 * One working counter in a valid banking hall: the counter faces east, its
 * staffing chair sits one tile east of the footprint, and customers are served
 * from the west — the customer tile is (3,4).
 */
function hallWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 8 });
  send(world, { type: 'build.door', x: 5, y: 8 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  return world;
}

/**
 * The same hall, but with filing cabinets north and south of the customer
 * tile: the west tile (2,4) is the only approach left, so one more item — or
 * a wall — on it cuts the only route to the counter without covering the
 * customer tile itself.
 */
function neckWorld(): World {
  const world = hallWorld();
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 3, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 3, y: 5, facing: 'north' });
  return world;
}

/**
 * A working loan office whose applicant chair has exactly one approach: the
 * cabinets east and west of the rear chair leave (14,5) as the only way in.
 */
function officeWorld(): World {
  const world = createWorld({ seed: 5, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 11, y: 1, width: 7, height: 6 });
  send(world, { type: 'build.door', x: 12, y: 6 });
  send(world, { type: 'item.place', itemType: 'desk', x: 14, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 14, y: 4, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 13, y: 4, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 4, facing: 'north' });
  send(world, { type: 'room.assign', x: 14, y: 3, roomType: 'office' });
  return world;
}

function firstCounter(world: World) {
  const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
  if (counter === undefined) throw new Error('fixture has no counter');
  return counter;
}

describe('workstation breakage query', () => {
  it('reports the playtest case: a chair placed on a working counter’s customer side', () => {
    const world = hallWorld();
    expect(getUsableCounters(world.branches[0])).toHaveLength(1);
    const breakages = workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 3,
      y: 4,
      facing: 'north',
    });
    expect(breakages).toHaveLength(1);
    expect(breakages[0]?.kind).toBe('counter');
    expect(breakages[0]?.item.id).toBe(firstCounter(world).id);
    expect(breakages[0]?.reasons.length).toBeGreaterThan(0);
  });

  it('reports the first counter when a second counter blocks its customer side', () => {
    const world = hallWorld();
    const breakages = workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'teller-counter',
      x: 3,
      y: 4,
      facing: 'east',
    });
    // The footprint of an east-facing counter at (3,4) is the vertical pair
    // (3,4)+(3,5): it covers the customer tile without overlapping the first
    // counter's own tiles, so the existing counter breaks. The new counter
    // itself is not a report: it never worked.
    const ids = breakages.map((breakage) => breakage.item.id);
    expect(ids).toContain(firstCounter(world).id);
    expect(breakages.every((breakage) => breakage.item.id === firstCounter(world).id)).toBe(true);
  });

  it('reports nothing for a harmless placement', () => {
    const world = hallWorld();
    expect(
      workstationBreakageAfter(world, {
        type: 'item.place',
        itemType: 'chair',
        x: 7,
        y: 6,
        facing: 'north',
      }),
    ).toHaveLength(0);
  });

  it('reports nothing when placing a new counter that is not finished yet', () => {
    const world = hallWorld();
    expect(
      workstationBreakageAfter(world, {
        type: 'item.place',
        itemType: 'teller-counter',
        x: 7,
        y: 2,
        facing: 'east',
      }),
    ).toHaveLength(0);
  });

  it('reports the counter when selling its chair, but not when selling the counter itself', () => {
    const world = hallWorld();
    const chair = world.branches[0].items.find((item) => item.type === 'chair');
    if (chair === undefined) throw new Error('fixture has no chair');
    const sellChair = workstationBreakageAfter(world, {
      type: 'asset.sell',
      x: chair.x,
      y: chair.y,
    });
    expect(sellChair.map((breakage) => breakage.item.id)).toContain(firstCounter(world).id);

    const counter = firstCounter(world);
    expect(
      workstationBreakageAfter(world, { type: 'asset.sell', x: counter.x, y: counter.y }),
    ).toHaveLength(0);
  });

  it('leaves the world untouched and answers the same before and after', () => {
    const world = hallWorld();
    const beforeHash = hashWorld(world);
    const beforeCounters = getUsableCounters(world.branches[0]).length;
    const beforeDesks = getUsableLoanDesks(world.branches[0]).length;
    workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 3,
      y: 4,
      facing: 'north',
    });
    workstationBreakageAfter(world, { type: 'asset.sell', x: 5, y: 4 });
    expect(hashWorld(world)).toBe(beforeHash);
    expect(getUsableCounters(world.branches[0])).toHaveLength(beforeCounters);
    expect(getUsableLoanDesks(world.branches[0])).toHaveLength(beforeDesks);
  });

  it('lets a breaking command go through — the warning never blocks', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'north' });
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
    expect(brokenWorkstations(world.branches[0]).counters).toHaveLength(1);
  });

  it('reports a counter broken by a zoning change', () => {
    const world = hallWorld();
    const breakages = workstationBreakageAfter(world, { type: 'room.clear', x: 4, y: 4 });
    expect(breakages.map((breakage) => breakage.item.id)).toContain(firstCounter(world).id);
  });

  it('reports a counter when an item cuts the only route to it', () => {
    const world = neckWorld();
    expect(getUsableCounters(world.branches[0])).toHaveLength(1);
    const breakages = workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'filing-cabinet',
      x: 2,
      y: 4,
      facing: 'north',
    });
    expect(breakages.map((breakage) => breakage.item.id)).toContain(firstCounter(world).id);
    expect(
      breakages.some((breakage) =>
        breakage.reasons.some((reason) => reason.includes('not reachable')),
      ),
    ).toBe(true);
  });

  it('reports a loan desk when an item cuts the only route to it', () => {
    const world = officeWorld();
    expect(getUsableLoanDesks(world.branches[0])).toHaveLength(1);
    const breakages = workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'filing-cabinet',
      x: 14,
      y: 5,
      facing: 'north',
    });
    expect(breakages).toHaveLength(1);
    expect(breakages[0]?.kind).toBe('desk');
    expect(breakages[0]?.reasons.length).toBeGreaterThan(0);
  });

  it('reports a counter when a wall cuts the only route to it', () => {
    const world = neckWorld();
    const breakages = workstationBreakageAfter(world, {
      type: 'build.wall',
      from: { x: 2, y: 4 },
      to: { x: 2, y: 4 },
    });
    expect(breakages.map((breakage) => breakage.item.id)).toContain(firstCounter(world).id);
  });

  it('answers nothing for a refused command', () => {
    const world = hallWorld();
    // The tile already holds the staffing chair, so the placement is refused —
    // there is nothing to warn about beyond the red refusal.
    expect(
      workstationBreakageAfter(world, {
        type: 'item.place',
        itemType: 'chair',
        x: 5,
        y: 4,
        facing: 'north',
      }),
    ).toHaveLength(0);
  });

  it('answers nothing for non-layout commands', () => {
    const world = hallWorld();
    expect(
      workstationBreakageAfter(world, { type: 'savings.set-rate', rateBps: 300 }),
    ).toHaveLength(0);
  });

  it('counts every breakage and picks the noun', () => {
    const world = neckWorld();
    const breakages = workstationBreakageAfter(world, {
      type: 'item.place',
      itemType: 'filing-cabinet',
      x: 2,
      y: 4,
      facing: 'north',
    });
    expect(breakages).toHaveLength(1);
    expect(breakageNoun(breakages)).toBe('counter');
    // Plurals and the mixed-kind generic noun, fabricated directly.
    const counter = firstCounter(world);
    const asCounter = { kind: 'counter' as const, item: counter, reasons: ['x'] };
    const asDesk = { kind: 'desk' as const, item: counter, reasons: ['x'] };
    expect(breakageNoun([asCounter, asCounter])).toBe('counters');
    expect(breakageNoun([asDesk])).toBe('loan desk');
    expect(breakageNoun([asCounter, asDesk])).toBe('workstations');
  });
});
