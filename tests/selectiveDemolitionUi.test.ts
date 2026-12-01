import { describe, expect, it } from 'vitest';

import { createWorld, quoteCommand, applyCommand } from '@reserve/sim';

import { TOOL_GROUPS } from '../packages/game/src/toolGroups';
import {
  commandForCommit,
  commandForDrag,
  isMovedSellDrag,
  MOVED_SELL_DRAG_TEXT,
  positionsForCommand,
} from '../packages/game/src/buildCommands';
import { formatQuotePreviewText } from '../packages/game/src/quotePreviewText';

describe('remove toolbar group', () => {
  it('contains Bulldoze, Demolish and Sell in order', () => {
    const remove = TOOL_GROUPS.find((group) => group.label === 'Remove');
    expect(remove).toBeDefined();
    expect(remove?.tools.map((tool) => tool.label)).toEqual(['Bulldoze', 'Demolish', 'Sell']);
  });

  it('moves Demolish out of Build and drops the items-group Remove tool', () => {
    const build = TOOL_GROUPS.find((group) => group.label === 'Build');
    expect(build?.tools.map((tool) => tool.id)).not.toContain('demolish');
    const items = TOOL_GROUPS.find((group) => group.label === 'Items');
    expect(items?.tools.map((tool) => tool.id)).not.toContain('item-remove');
    expect(items?.tools.map((tool) => tool.label)).not.toContain('Remove');
  });

  it('keeps construction tools in Build and objects in Items', () => {
    const build = TOOL_GROUPS.find((group) => group.label === 'Build');
    expect(build?.tools.map((tool) => tool.id)).toEqual([
      'foundation',
      'floor',
      'wall',
      'door',
      'vault-door',
    ]);
    const items = TOOL_GROUPS.find((group) => group.label === 'Items');
    expect(items?.tools.map((tool) => tool.id)).toEqual([
      'item-teller-counter',
      'item-chair',
      'item-desk',
      'item-filing-cabinet',
      'item-safe',
    ]);
  });
});

describe('removal command mapping', () => {
  it('maps bulldoze drags to normalised build.bulldoze rectangles', () => {
    expect(commandForDrag('bulldoze', { x: 5, y: 6 }, { x: 2, y: 3 })).toEqual({
      type: 'build.bulldoze',
      x: 2,
      y: 3,
      width: 4,
      height: 4,
    });
  });

  it('maps demolish drags to normalised build.demolish rectangles', () => {
    expect(commandForDrag('demolish', { x: 5, y: 6 }, { x: 2, y: 3 })).toEqual({
      type: 'build.demolish',
      x: 2,
      y: 3,
      width: 4,
      height: 4,
    });
  });

  it('maps sell clicks to single-tile asset.sell commands', () => {
    expect(commandForDrag('sell', { x: 4, y: 4 }, { x: 4, y: 4 })).toEqual({
      type: 'asset.sell',
      x: 4,
      y: 4,
    });
  });

  it('sell never becomes a rectangle command', () => {
    const command = commandForDrag('sell', { x: 4, y: 4 }, { x: 7, y: 9 });
    expect(command.type).toBe('asset.sell');
    expect(command).not.toHaveProperty('width');
    expect(command).not.toHaveProperty('height');
  });

  it('a moved sell drag commits no sale', () => {
    expect(commandForCommit('sell', { x: 4, y: 4 }, { x: 5, y: 4 })).toBeNull();
    expect(commandForCommit('sell', { x: 4, y: 4 }, { x: 4, y: 5 })).toBeNull();
  });

  it('a same-tile sell press and release commits the sale', () => {
    expect(commandForCommit('sell', { x: 4, y: 4 }, { x: 4, y: 4 })).toEqual({
      type: 'asset.sell',
      x: 4,
      y: 4,
    });
  });

  it('non-sell tools still commit drags normally', () => {
    expect(commandForCommit('bulldoze', { x: 4, y: 4 }, { x: 6, y: 6 })).toEqual({
      type: 'build.bulldoze',
      x: 4,
      y: 4,
      width: 3,
      height: 3,
    });
  });
});

describe('quote write-off preview text', () => {
  function worldWithWall() {
    const world = createWorld({ seed: 5, startingCash: 30_000_000 });
    applyCommand(world, { type: 'build.foundation', x: 2, y: 2, width: 5, height: 5 });
    return world;
  }

  it('shows no-refund write-off text for demolish and bulldoze', () => {
    const world = worldWithWall();
    const demolish = { type: 'build.demolish', x: 2, y: 3, width: 1, height: 1 } as const;
    const demolishQuote = quoteCommand(world, demolish);
    if (!demolishQuote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(demolish, demolishQuote)).toBe('No refund, write-off £500.00');
    const bulldoze = { type: 'build.bulldoze', x: 2, y: 3, width: 1, height: 1 } as const;
    const bulldozeQuote = quoteCommand(world, bulldoze);
    if (!bulldozeQuote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(bulldoze, bulldozeQuote)).toBe('No refund, write-off £700.00');
  });

  it('shows refund and write-off text for sales', () => {
    const world = worldWithWall();
    const command = { type: 'asset.sell', x: 2, y: 3 } as const;
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(command, quote)).toBe('Refund £250.00, write-off £250.00');
  });

  it('appends honest item destruction counts for bulldoze only', () => {
    const world = worldWithWall();
    applyCommand(world, { type: 'item.place', itemType: 'desk', x: 3, y: 3, facing: 'north' });
    applyCommand(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'north' });
    const command = { type: 'build.bulldoze', x: 3, y: 3, width: 2, height: 2 } as const;
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(command, quote)).toContain(', destroys 2 items');

    const single = { type: 'build.bulldoze', x: 3, y: 4, width: 1, height: 1 } as const;
    const singleQuote = quoteCommand(world, single);
    if (!singleQuote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(single, singleQuote)).toContain(', destroys 1 item');
    expect(formatQuotePreviewText(single, singleQuote)).not.toContain('items');

    const demolish = { type: 'build.demolish', x: 2, y: 3, width: 1, height: 1 } as const;
    const demolishQuote = quoteCommand(world, demolish);
    if (!demolishQuote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(demolish, demolishQuote)).not.toContain('destroys');
  });

  it('keeps cost text for construction commands', () => {
    const command = { type: 'build.floor', x: 8, y: 8, width: 2, height: 2 } as const;
    const world = createWorld({ seed: 5 });
    const quote = quoteCommand(world, command);
    if (!quote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(command, quote)).toBe('Cost £400.00');
  });

  it('keeps assign and clear labels for room commands', () => {
    const world = createWorld({ seed: 5, startingCash: 30_000_000 });
    applyCommand(world, { type: 'build.foundation', x: 2, y: 2, width: 5, height: 5 });
    const assign = { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' } as const;
    const quote = quoteCommand(world, assign);
    if (!quote.ok) throw new Error('expected quote');
    expect(formatQuotePreviewText(assign, quote)).toBe('Assign');
  });
});

describe('affected-tile ghost selection', () => {
  function shellWorld() {
    const world = createWorld({ seed: 5, startingCash: 30_000_000 });
    applyCommand(world, { type: 'build.foundation', x: 2, y: 2, width: 6, height: 6 });
    return world;
  }

  it('demolish quotes expose only actual structure tiles as affected', () => {
    const world = shellWorld();
    const quote = quoteCommand(world, { type: 'build.demolish', x: 2, y: 2, width: 6, height: 6 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.affectedTiles.length).toBeGreaterThan(0);
    expect(
      quote.affectedTiles.every(
        (tile) => tile.x === 2 || tile.x === 7 || tile.y === 2 || tile.y === 7,
      ),
    ).toBe(true);
    expect(quote.affectedTiles).not.toContainEqual({ x: 4, y: 4 });
    expect(
      positionsForCommand({ type: 'build.demolish', x: 2, y: 2, width: 6, height: 6 }),
    ).toHaveLength(36);
  });

  it('sell quotes expose the full footprint of a two-tile desk', () => {
    const world = shellWorld();
    applyCommand(world, { type: 'item.place', itemType: 'desk', x: 3, y: 3, facing: 'north' });
    const quote = quoteCommand(world, { type: 'asset.sell', x: 3, y: 3 });
    if (!quote.ok) throw new Error('expected quote');
    expect(quote.affectedTiles).toContainEqual({ x: 3, y: 3 });
    expect(quote.affectedTiles).toContainEqual({ x: 4, y: 3 });
  });

  it('bulldoze positions cover the normalised rectangle geometrically', () => {
    const positions = positionsForCommand({
      type: 'build.bulldoze',
      x: 2,
      y: 3,
      width: 3,
      height: 2,
    });
    expect(positions).toHaveLength(6);
    expect(positions).toContainEqual({ x: 2, y: 3 });
    expect(positions).toContainEqual({ x: 4, y: 4 });
  });
});

describe('status text', () => {
  it('no longer refers to generic item removal anywhere in toolbar labels', () => {
    const labels = TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => tool.label));
    expect(labels).not.toContain('Remove item');
    expect(labels.filter((label) => label === 'Remove')).toHaveLength(0);
  });
});

describe('moved sell drag preview correction', () => {
  it('classifies a moved sell drag as committing no sale through the shared predicate', () => {
    expect(isMovedSellDrag('sell', { x: 4, y: 4 }, { x: 5, y: 4 })).toBe(true);
    expect(isMovedSellDrag('sell', { x: 4, y: 4 }, { x: 4, y: 5 })).toBe(true);
    expect(commandForCommit('sell', { x: 4, y: 4 }, { x: 5, y: 4 })).toBeNull();
  });

  it('uses exactly the agreed no-sale preview text', () => {
    expect(MOVED_SELL_DRAG_TEXT).toBe('No sale: release on the pressed tile');
  });

  it('returning to the pressed tile produces the normal sell command state', () => {
    expect(isMovedSellDrag('sell', { x: 4, y: 4 }, { x: 4, y: 4 })).toBe(false);
    expect(commandForCommit('sell', { x: 4, y: 4 }, { x: 4, y: 4 })).toEqual({
      type: 'asset.sell',
      x: 4,
      y: 4,
    });
  });

  it('non-sell rectangle tools are never classified as moved sell drags', () => {
    expect(isMovedSellDrag('bulldoze', { x: 4, y: 4 }, { x: 8, y: 8 })).toBe(false);
    expect(isMovedSellDrag('demolish', { x: 4, y: 4 }, { x: 8, y: 8 })).toBe(false);
    expect(isMovedSellDrag('floor', { x: 4, y: 4 }, { x: 8, y: 8 })).toBe(false);
    expect(commandForCommit('bulldoze', { x: 4, y: 4 }, { x: 8, y: 8 })).not.toBeNull();
    expect(commandForCommit('demolish', { x: 4, y: 4 }, { x: 8, y: 8 })).not.toBeNull();
  });

  it('commandForCommit behaviour is unchanged for clicks and non-sell tools', () => {
    expect(commandForCommit('sell', { x: 2, y: 2 }, { x: 2, y: 2 })).toEqual({
      type: 'asset.sell',
      x: 2,
      y: 2,
    });
    expect(commandForCommit('sell', { x: 2, y: 2 }, { x: 2, y: 3 })).toBeNull();
    expect(commandForCommit('floor', { x: 2, y: 2 }, { x: 2, y: 3 })).toEqual({
      type: 'build.floor',
      x: 2,
      y: 2,
      width: 1,
      height: 2,
    });
  });
});
