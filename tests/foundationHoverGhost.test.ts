import { describe, expect, it } from 'vitest';

import { createWorld, quoteCommand, type Command } from '@reserve/sim';
import {
  commandForHover,
  ghostPositionsForHover,
  ghostPositionsForPreview,
} from '../packages/game/src/buildCommands';

describe('foundation hover ghost', () => {
  it('ghosts exactly the hovered anchor tile while the quote stays the 3x3 one', () => {
    const world = createWorld({ seed: 4, startingCash: 30_000_000 });
    const command = commandForHover('foundation', { x: 5, y: 5 }, 'north');
    expect(command).toMatchObject({ type: 'build.foundation', x: 5, y: 5 });
    if (command === null || command.type !== 'build.foundation') {
      throw new Error('expected foundation command');
    }
    // the synthetic command is the minimum 3x3 so the quote is meaningful
    expect(command.width).toBe(3);
    expect(command.height).toBe(3);
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(true);
    const ghost = ghostPositionsForHover('foundation', command, quote);
    expect(ghost).toEqual([{ x: 5, y: 5 }]);
    // the shared drag logic would still return all nine tiles for the same command
    expect(ghostPositionsForPreview(command, quote)).toHaveLength(9);
  });

  it('non-foundation hovers delegate to the shared positions logic', () => {
    const world = createWorld({ seed: 4, startingCash: 30_000_000 });
    const command: Command = { type: 'build.wall', from: { x: 2, y: 2 }, to: { x: 5, y: 2 } };
    const quote = quoteCommand(world, command);
    expect(ghostPositionsForHover('wall', command, quote)).toEqual(
      ghostPositionsForPreview(command, quote),
    );
  });

  it('a dragged 3x3 foundation command ghosts all nine tiles through the drag path', () => {
    const world = createWorld({ seed: 4, startingCash: 30_000_000 });
    const command: Command = { type: 'build.foundation', x: 5, y: 5, width: 3, height: 3 };
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(true);
    // the drag path never uses ghostPositionsForHover
    expect(ghostPositionsForPreview(command, quote)).toHaveLength(9);
  });

  it('rejected hover quotes still ghost the single anchor tile', () => {
    const world = createWorld({ seed: 4, startingCash: 30_000_000 });
    // hovering the plot corner pushes the synthetic 3x3 out of bounds
    const edge = { x: world.branches[0].grid.width - 1, y: world.branches[0].grid.height - 1 };
    const command = commandForHover('foundation', edge, 'north');
    if (command === null) throw new Error('expected command');
    const quote = quoteCommand(world, command);
    expect(quote.ok).toBe(false);
    expect(ghostPositionsForHover('foundation', command, quote)).toEqual([edge]);
  });
});
