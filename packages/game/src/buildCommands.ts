import type { Command, TilePosition } from '@reserve/sim';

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

export function commandForDrag(tool: BuildTool, start: TilePosition, end: TilePosition): Command {
  if (tool === 'foundation') {
    return { type: 'build.foundation', ...normaliseRectangle(start, end) };
  }

  if (tool === 'floor' || tool === 'demolish') {
    return {
      type: tool === 'floor' ? 'build.floor' : 'build.demolish',
      ...normaliseRectangle(start, end),
    };
  }

  if (tool === 'door') {
    return { type: 'build.door', x: end.x, y: end.y };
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
export function commandForHover(tool: BuildTool, tile: TilePosition): Command {
  if (tool === 'foundation') {
    return { type: 'build.foundation', x: tile.x, y: tile.y, width: 3, height: 3 };
  }

  return commandForDrag(tool, tile, tile);
}

export function positionsForCommand(command: Command): TilePosition[] {
  if (command.type === 'build.door') {
    return [{ x: command.x, y: command.y }];
  }

  if (
    command.type === 'build.foundation' ||
    command.type === 'build.floor' ||
    command.type === 'build.demolish'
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
