import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  deserialise,
  getUsableCounters,
  itemTiles,
  serialise,
  tellerCounterStatus,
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

function rejectionFor(world: World, command: Command): string | undefined {
  return applyCommand(world, command).find((event) => event.type === 'command.rejected')?.reason;
}

function hallWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 9, height: 8 });
  send(world, { type: 'build.door', x: 5, y: 8 });
  return world;
}

describe('wide teller counter footprint', () => {
  it('covers two tiles per facing: +1x north/south, +1y east/west', () => {
    const base = { type: 'teller-counter' as const, x: 4, y: 4 };
    expect(itemTiles({ ...base, facing: 'north' })).toEqual([
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);
    expect(itemTiles({ ...base, facing: 'south' })).toEqual([
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);
    expect(itemTiles({ ...base, facing: 'east' })).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]);
    expect(itemTiles({ ...base, facing: 'west' })).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]);
  });

  it('rejects placement colliding on the extension tile', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'north' });
    // The extension tile (4,3) is occupied: a second counter anchored there is
    // rejected, and so is one whose extension lands on the first anchor.
    expect(
      rejectionFor(world, {
        type: 'item.place',
        itemType: 'chair',
        x: 4,
        y: 3,
        facing: 'north',
      }),
    ).toBeDefined();
    expect(
      rejectionFor(world, {
        type: 'item.place',
        itemType: 'chair',
        x: 3,
        y: 3,
        facing: 'north',
      }),
    ).toBeDefined();
    // A counter directly adjacent in a row fits without overlap.
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 5, y: 3, facing: 'north' });
  });

  it('blocks movement on both footprint tiles', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
    const events = applyCommand(world, {
      type: 'item.place',
      itemType: 'chair',
      x: 4,
      y: 5,
      facing: 'north',
    });
    expect(events.some((event) => event.type === 'command.rejected')).toBe(true);
  });

  it('accepts a chair behind the anchor half', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 5, y: 4, roomType: 'banking-hall' });
    const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) return;
    expect(tellerCounterStatus(world.branches[0], counter).usable).toBe(true);
    expect(
      getUsableCounters(world.branches[0]).some((entry) => entry.counter.id === counter.id),
    ).toBe(true);
  });

  it('accepts a chair behind the extension half', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    // Extension tile is (4,5); behind it is (3,5).
    send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 5, facing: 'east' });
    send(world, { type: 'room.assign', x: 5, y: 4, roomType: 'banking-hall' });
    const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) return;
    expect(tellerCounterStatus(world.branches[0], counter).usable).toBe(true);
    expect(
      getUsableCounters(world.branches[0]).some((entry) => entry.counter.id === counter.id),
    ).toBe(true);
  });

  it('reports no chair behind the counter when neither half has one', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'room.assign', x: 5, y: 4, roomType: 'banking-hall' });
    const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) return;
    const status = tellerCounterStatus(world.branches[0], counter);
    expect(status.usable).toBe(false);
    expect(status.reasons).toContain('no chair behind the counter');
    expect(getUsableCounters(world.branches[0])).toHaveLength(0);
  });

  it('serialises and reloads a rotated counter with the same footprint', () => {
    const world = hallWorld();
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'west' });
    send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 5, facing: 'west' });
    send(world, { type: 'room.assign', x: 3, y: 4, roomType: 'banking-hall' });
    const snapshot = serialise(world);
    const reloaded = deserialise(snapshot);
    const counter = reloaded.branches[0].items.find((item) => item.type === 'teller-counter');
    expect(counter).toMatchObject({ x: 4, y: 4, facing: 'west' });
    if (counter === undefined) return;
    expect(itemTiles(counter)).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]);
    expect(tellerCounterStatus(reloaded.branches[0], counter).usable).toBe(true);
  });

  it('sells the counter whole from either footprint tile', () => {
    for (const sellAt of [
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]) {
      const world = hallWorld();
      send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
      expect(world.branches[0].items.some((item) => item.type === 'teller-counter')).toBe(true);
      send(world, { type: 'asset.sell', x: sellAt.x, y: sellAt.y });
      expect(world.branches[0].items.some((item) => item.type === 'teller-counter')).toBe(false);
      // Both tiles are free again: a new item can go on either one.
      send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 4, facing: 'north' });
      send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 5, facing: 'north' });
    }
  });
});
