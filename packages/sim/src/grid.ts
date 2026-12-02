import type { Tile } from './world.js';

export type ReadableGridState = {
  readonly width: number;
  readonly height: number;
  readonly tiles: readonly Readonly<Tile>[];
};

export interface TilePosition {
  x: number;
  y: number;
}

export interface EnclosedArea {
  tiles: TilePosition[];
  allFloored: boolean;
  adjoiningDoors: TilePosition[];
}

export function tileIndex(grid: ReadableGridState, x: number, y: number): number {
  return y * grid.width + x;
}

export function isInBounds(grid: ReadableGridState, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function compareTilePositions(first: TilePosition, second: TilePosition): number {
  return first.y - second.y || first.x - second.x;
}

function positionKey(position: TilePosition): string {
  return `${position.x},${position.y}`;
}

function neighbours(grid: ReadableGridState, position: TilePosition): TilePosition[] {
  return [
    { x: position.x, y: position.y - 1 },
    { x: position.x - 1, y: position.y },
    { x: position.x + 1, y: position.y },
    { x: position.x, y: position.y + 1 },
  ].filter((candidate) => isInBounds(grid, candidate.x, candidate.y));
}

/**
 * Which wall line a door tile reads as sitting in, derived from its neighbours:
 * east/west wall-like neighbours mean a horizontal wall line, else vertical.
 * Purely presentational — the player's explicit orientation, when persisted on
 * the tile, always wins over this derivation.
 */
export function deriveDoorOrientation(
  grid: ReadableGridState,
  x: number,
  y: number,
): 'horizontal' | 'vertical' {
  const connects = (nx: number, ny: number): boolean => {
    if (!isInBounds(grid, nx, ny)) return false;
    const structure = grid.tiles[tileIndex(grid, nx, ny)]?.structure;
    return structure === 'wall' || structure === 'door' || structure === 'vault-door';
  };
  return connects(x - 1, y) || connects(x + 1, y) ? 'horizontal' : 'vertical';
}

function isOpen(tile: Tile | undefined): boolean {
  return tile?.structure === 'none';
}

/** Returns derived enclosed areas in deterministic row-major order. */
export function getEnclosedAreas(world: { grid: ReadableGridState }): EnclosedArea[] {
  const grid = world.grid;
  const outside = new Array<boolean>(grid.tiles.length).fill(false);
  const queue: TilePosition[] = [];

  for (let x = 0; x < grid.width; x += 1) {
    queue.push({ x, y: 0 }, { x, y: grid.height - 1 });
  }
  for (let y = 0; y < grid.height; y += 1) {
    queue.push({ x: 0, y }, { x: grid.width - 1, y });
  }

  for (const position of queue) {
    const index = tileIndex(grid, position.x, position.y);
    if (isOpen(grid.tiles[index]) && !outside[index]) {
      outside[index] = true;
    }
  }

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const position = queue[cursor];
    if (position === undefined || !outside[tileIndex(grid, position.x, position.y)]) {
      continue;
    }

    for (const neighbour of neighbours(grid, position)) {
      const index = tileIndex(grid, neighbour.x, neighbour.y);
      if (isOpen(grid.tiles[index]) && !outside[index]) {
        outside[index] = true;
        queue.push(neighbour);
      }
    }
  }

  const visited = new Array<boolean>(grid.tiles.length).fill(false);
  const areas: EnclosedArea[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const startIndex = tileIndex(grid, x, y);
      if (!isOpen(grid.tiles[startIndex]) || outside[startIndex] || visited[startIndex]) {
        continue;
      }

      const areaTiles: TilePosition[] = [];
      const adjoiningDoorKeys = new Set<string>();
      const areaQueue = [{ x, y }];
      visited[startIndex] = true;

      for (let cursor = 0; cursor < areaQueue.length; cursor += 1) {
        const position = areaQueue[cursor];
        if (position === undefined) {
          continue;
        }

        areaTiles.push(position);
        for (const neighbour of neighbours(grid, position)) {
          const neighbourIndex = tileIndex(grid, neighbour.x, neighbour.y);
          const tile = grid.tiles[neighbourIndex];
          if (tile?.structure === 'door' || tile?.structure === 'vault-door') {
            adjoiningDoorKeys.add(positionKey(neighbour));
          }
          if (isOpen(tile) && !visited[neighbourIndex]) {
            visited[neighbourIndex] = true;
            areaQueue.push(neighbour);
          }
        }
      }

      areaTiles.sort(compareTilePositions);
      const adjoiningDoors = [...adjoiningDoorKeys]
        .map((key) => {
          const [doorX, doorY] = key.split(',').map(Number);
          return { x: doorX ?? 0, y: doorY ?? 0 };
        })
        .sort(compareTilePositions);

      areas.push({
        tiles: areaTiles,
        allFloored: areaTiles.every(
          (position) => grid.tiles[tileIndex(grid, position.x, position.y)]?.floor === 'indoor',
        ),
        adjoiningDoors,
      });
    }
  }

  return areas;
}
