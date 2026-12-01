import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  deserialise,
  hashWorld,
  itemTiles,
  serialise,
  type Command,
  type World,
} from '@reserve/sim';

function reasonFor(world: World, command: Command): string | null {
  const rejection = applyCommand(world, command).find((event) => event.type === 'command.rejected');
  return rejection?.type === 'command.rejected' ? rejection.reason : null;
}

function send(world: World, command: Command): void {
  const reason = reasonFor(world, command);
  if (reason !== null) throw new Error(`unexpected rejection: ${reason}`);
}

function room(): World {
  const world = createWorld({ seed: 3, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 2, y: 2, width: 8, height: 8 });
  return world;
}

describe('two-tile desks', () => {
  it('spans two tiles across its facing', () => {
    expect(itemTiles({ type: 'desk', x: 4, y: 4, facing: 'north' })).toEqual([
      { x: 4, y: 4 },
      { x: 5, y: 4 },
    ]);
    expect(itemTiles({ type: 'desk', x: 4, y: 4, facing: 'south' })).toHaveLength(2);
    expect(itemTiles({ type: 'desk', x: 4, y: 4, facing: 'east' })).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]);
    expect(itemTiles({ type: 'chair', x: 4, y: 4, facing: 'east' })).toEqual([{ x: 4, y: 4 }]);
  });

  it('blocks both tiles and rejects overlaps and a second tile off the floor', () => {
    const world = room();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'north' });
    expect(
      reasonFor(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'north' }),
    ).toBe('tile already holds an item');
    expect(
      reasonFor(world, { type: 'item.place', itemType: 'desk', x: 3, y: 4, facing: 'north' }),
    ).toBe('tile already holds an item');
    expect(
      reasonFor(world, { type: 'item.place', itemType: 'desk', x: 9, y: 6, facing: 'north' }),
    ).not.toBeNull();
    expect(
      reasonFor(world, { type: 'item.place', itemType: 'desk', x: 4, y: 9, facing: 'east' }),
    ).not.toBeNull();
  });

  it('removes from either tile and with a demolish touching only the second tile', () => {
    const world = room();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'east' });
    send(world, { type: 'item.remove', x: 4, y: 5 });
    expect(world.branches[0].items).toHaveLength(0);
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'east' });
    expect(
      reasonFor(world, { type: 'build.foundation', x: 4, y: 5, width: 3, height: 3 }),
    ).not.toBeNull();
    send(world, { type: 'build.demolish', x: 4, y: 5, width: 1, height: 1 });
    expect(world.branches[0].items).toHaveLength(0);
  });

  it('round-trips through a save and rejects overlapping desks in a save', () => {
    const world = room();
    send(world, { type: 'item.place', itemType: 'desk', x: 4, y: 4, facing: 'south' });
    send(world, { type: 'item.place', itemType: 'desk', x: 6, y: 4, facing: 'south' });
    expect(hashWorld(deserialise(serialise(world)))).toBe(hashWorld(world));

    const save = JSON.parse(serialise(world)) as {
      world: { branches: [{ items: Array<{ x: number }> }] };
    };
    save.world.branches[0].items[1]!.x = 5;
    expect(() => deserialise(JSON.stringify(save))).toThrow(/multiple items occupy/);
  });
});
