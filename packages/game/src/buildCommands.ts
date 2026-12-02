import {
  itemTiles,
  type Command,
  type DoorOrientation,
  type CommandQuote,
  type ItemFacing,
  type TilePosition,
} from '@reserve/sim';

import type { BuildTool } from './gameController';

export function normaliseRectangle(start: TilePosition, end: TilePosition) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    x,
    y,
    width: Math.abs(end.x - start.x) + 1,
    height: Math.abs(end.y - start.y) + 1,
  };
}

export function commandForDrag(
  tool: BuildTool | null,
  start: TilePosition,
  end: TilePosition,
  facing: ItemFacing = 'north',
  doorOrientation: DoorOrientation | null = null,
): Command | null {
  if (tool === null) {
    return null;
  }

  if (tool === 'foundation') {
    return { type: 'build.foundation', ...normaliseRectangle(start, end) };
  }

  if (tool === 'floor' || tool === 'demolish' || tool === 'bulldoze') {
    return {
      type:
        tool === 'floor'
          ? 'build.floor'
          : tool === 'demolish'
            ? 'build.demolish'
            : 'build.bulldoze',
      ...normaliseRectangle(start, end),
    };
  }

  if (tool === 'door') {
    return {
      type: 'build.door',
      x: end.x,
      y: end.y,
      ...(doorOrientation !== null ? { orientation: doorOrientation } : {}),
    };
  }
  if (tool === 'vault-door') {
    return {
      type: 'build.vault-door',
      x: end.x,
      y: end.y,
      ...(doorOrientation !== null ? { orientation: doorOrientation } : {}),
    };
  }
  if (tool === 'room-banking-hall' || tool === 'room-vault' || tool === 'room-office') {
    return {
      type: 'room.assign',
      x: end.x,
      y: end.y,
      roomType: tool.replace('room-', '') as 'banking-hall' | 'vault' | 'office',
    };
  }
  if (tool === 'room-clear') {
    return { type: 'room.clear', x: end.x, y: end.y };
  }
  if (tool === 'sell') {
    return { type: 'asset.sell', x: end.x, y: end.y };
  }
  if (tool.startsWith('item-')) {
    return {
      type: 'item.place',
      itemType: tool.replace('item-', '') as
        'teller-counter' | 'chair' | 'desk' | 'filing-cabinet' | 'safe',
      x: end.x,
      y: end.y,
      facing,
    };
  }

  const deltaX = Math.abs(end.x - start.x);
  const deltaY = Math.abs(end.y - start.y);
  return {
    type: 'build.wall',
    from: start,
    to: deltaX >= deltaY ? { x: end.x, y: start.y } : { x: start.x, y: end.y },
  };
}

/** A one-tile hover command; foundations use their minimum meaningful size. */
export function commandForHover(
  tool: BuildTool | null,
  tile: TilePosition,
  facing: ItemFacing = 'north',
  doorOrientation: DoorOrientation | null = null,
): Command | null {
  if (tool === null) {
    return null;
  }

  if (tool === 'foundation') {
    return { type: 'build.foundation', x: tile.x, y: tile.y, width: 3, height: 3 };
  }

  return commandForDrag(tool, tile, tile, facing, doorOrientation);
}

export function positionsForCommand(command: Command): TilePosition[] {
  if (command.type === 'item.place') {
    return itemTiles({
      type: command.itemType,
      x: command.x,
      y: command.y,
      facing: command.facing,
    });
  }
  if (
    command.type === 'build.door' ||
    command.type === 'build.vault-door' ||
    command.type === 'asset.sell' ||
    command.type === 'room.assign' ||
    command.type === 'room.clear'
  ) {
    return [{ x: command.x, y: command.y }];
  }

  if (
    command.type === 'build.foundation' ||
    command.type === 'build.floor' ||
    command.type === 'build.demolish' ||
    command.type === 'build.bulldoze'
  ) {
    const positions: TilePosition[] = [];
    for (let y = command.y; y < command.y + command.height; y += 1) {
      for (let x = command.x; x < command.x + command.width; x += 1) {
        positions.push({ x, y });
      }
    }
    return positions;
  }

  if (command.type === 'build.wall') {
    const positions: TilePosition[] = [];
    if (command.from.y === command.to.y) {
      const start = Math.min(command.from.x, command.to.x);
      const end = Math.max(command.from.x, command.to.x);
      for (let x = start; x <= end; x += 1) {
        positions.push({ x, y: command.from.y });
      }
    } else if (command.from.x === command.to.x) {
      const start = Math.min(command.from.y, command.to.y);
      const end = Math.max(command.from.y, command.to.y);
      for (let y = start; y <= end; y += 1) {
        positions.push({ x: command.from.x, y });
      }
    }
    return positions;
  }

  return [];
}

/**
 * Tiles the ghost preview highlights for a command: the quote's exact affected
 * tiles for removal and room commands when the quote is ok (bulldoze/demolish/
 * sell coverage, whole-enclosure assign, whole-group clear), otherwise the
 * command's geometric positions — the single target tile for rejected room
 * previews, drag rectangles for construction.
 */
export function ghostPositionsForPreview(
  command: Command,
  quote: CommandQuote,
): readonly TilePosition[] {
  const usesAffectedTiles =
    command.type === 'build.bulldoze' ||
    command.type === 'build.demolish' ||
    command.type === 'asset.sell' ||
    command.type === 'room.assign' ||
    command.type === 'room.clear';
  if (usesAffectedTiles && quote.ok) return quote.affectedTiles;
  return positionsForCommand(command);
}

/**
 * Pre-drag hover ghosts: the foundation tool quotes a synthetic minimum-size
 * 3x3 command so the cost label and validity colouring are meaningful, but the
 * visual is just positional feedback — a single tile at the hovered anchor.
 * Keyed off the hover path rather than the command shape, so a real dragged
 * 3x3 foundation still ghosts all nine tiles. Everything else delegates.
 */
export function ghostPositionsForHover(
  tool: BuildTool | null,
  command: Command,
  quote: CommandQuote,
): readonly TilePosition[] {
  if (tool === 'foundation' && command.type === 'build.foundation') {
    return [{ x: command.x, y: command.y }];
  }
  return ghostPositionsForPreview(command, quote);
}

/** Returns the facing arrow shown for an item placement ghost, if any. */
export function ghostFacingForCommand(command: Command): ItemFacing | null {
  return command.type === 'item.place' ? command.facing : null;
}

/**
 * The command a completed drag commits, or null when the drag must commit nothing.
 * Sell is click-only protection: a drag that moves to another tile sells nothing.
 */
/** Exact preview text shown while a sell drag is moved away from its pressed tile. */
export const MOVED_SELL_DRAG_TEXT = 'No sale: release on the pressed tile';

/**
 * True while a sell drag is moved away from its pressed tile. Shared by the commit
 * path (which then commits nothing) and the preview path (which then shows no sale).
 */
export function isMovedSellDrag(
  tool: BuildTool | null,
  start: TilePosition,
  end: TilePosition,
): boolean {
  return tool === 'sell' && (start.x !== end.x || start.y !== end.y);
}

export function commandForCommit(
  tool: BuildTool | null,
  start: TilePosition,
  end: TilePosition,
  facing: ItemFacing = 'north',
  doorOrientation: DoorOrientation | null = null,
): Command | null {
  if (tool === null) {
    return null;
  }

  if (isMovedSellDrag(tool, start, end)) {
    return null;
  }
  return commandForDrag(tool, start, end, facing, doorOrientation);
}
