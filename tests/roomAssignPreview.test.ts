import { describe, expect, it } from 'vitest';

import { applyCommand, createWorld, quoteCommand, type Command, type World } from '@reserve/sim';
import { ghostPositionsForPreview, positionsForCommand } from '../packages/game/src/buildCommands';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
}

/** 7x7 foundation with a door: interior 5x5 = 25 enclosed tiles. */
function enclosureWorld(): World {
  const world = createWorld({ seed: 3, startingCash: 30_000_000 });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  return world;
}

describe('room assign/clear ghost preview positions', () => {
  it('ok room.assign quote ghosts the whole enclosure, not the single target', () => {
    const world = enclosureWorld();
    const command: Command = { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' };
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected ok quote');
    expect(quote.affectedTiles.length).toBeGreaterThan(1);
    const ghost = ghostPositionsForPreview(command, quote);
    expect(ghost).toHaveLength(quote.affectedTiles.length);
    expect(ghost).not.toEqual([{ x: 4, y: 4 }]);
    expect(positionsForCommand(command)).toEqual([{ x: 4, y: 4 }]);
  });

  it('ok room.clear quote ghosts the connected zoned group', () => {
    const world = enclosureWorld();
    send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
    const command: Command = { type: 'room.clear', x: 3, y: 3 };
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected ok quote');
    expect(quote.affectedTiles.length).toBeGreaterThan(1);
    expect(ghostPositionsForPreview(command, quote)).toHaveLength(quote.affectedTiles.length);
  });

  it('rejected room.assign quote ghosts the single target tile', () => {
    const world = createWorld({ seed: 3, startingCash: 30_000_000 });
    const command: Command = { type: 'room.assign', x: 4, y: 4, roomType: 'office' };
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(false);
    expect(ghostPositionsForPreview(command, quote)).toEqual([{ x: 4, y: 4 }]);
  });

  it('rejected room.clear quote ghosts the single target tile', () => {
    const world = enclosureWorld();
    const command: Command = { type: 'room.clear', x: 4, y: 4 };
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(false);
    expect(ghostPositionsForPreview(command, quote)).toEqual([{ x: 4, y: 4 }]);
  });

  it('construction commands still use geometric positions even with ok quotes', () => {
    const world = createWorld({ seed: 3, startingCash: 30_000_000 });
    const command: Command = { type: 'build.floor', x: 2, y: 2, width: 3, height: 2 };
    const quote = quoteCommand(world, command);
    const ghost = ghostPositionsForPreview(command, quote);
    expect(ghost).toHaveLength(6);
    expect(ghost).toEqual(positionsForCommand(command));
  });

  it('removal commands are unaffected: ok quote uses affected tiles', () => {
    const world = enclosureWorld();
    const command: Command = { type: 'build.demolish', x: 2, y: 1, width: 4, height: 1 };
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected ok quote');
    expect(quote.affectedTiles.length).toBeGreaterThan(0);
    expect(ghostPositionsForPreview(command, quote)).toHaveLength(quote.affectedTiles.length);
    // geometric fallback covers the whole rectangle instead
    expect(positionsForCommand(command)).toHaveLength(4);
  });

  it('rejected removal commands fall back to geometric positions', () => {
    const world = createWorld({ seed: 3, startingCash: 30_000_000 });
    const command: Command = { type: 'asset.sell', x: 5, y: 5 };
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(false);
    expect(ghostPositionsForPreview(command, quote)).toEqual([{ x: 5, y: 5 }]);
  });
});
