import { isInBounds, tileIndex, type TilePosition } from './grid.js';
import type { Item, World } from './world.js';

const DIRECTIONS: readonly TilePosition[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function key(x: number, y: number): string {
  return `${x},${y}`;
}

function blockingItems(world: World): Set<string> {
  return new Set(
    world.items.filter((item) => item.type !== 'chair').map((item: Item) => key(item.x, item.y)),
  );
}

export function movementPassable(
  world: World,
  x: number,
  y: number,
  blocked: Set<string>,
): boolean {
  if (!isInBounds(world.grid, x, y)) return false;
  if (world.grid.tiles[tileIndex(world.grid, x, y)]?.structure === 'wall') return false;
  return !blocked.has(key(x, y));
}

/** Deterministically finds a shortest 4-connected path, excluding the start tile. */
export function findPath(
  world: World,
  start: TilePosition,
  goal: TilePosition,
): TilePosition[] | null {
  return findPathToPositions(world, start, [goal]);
}

/** Deterministically finds a shortest path to any goal, excluding the start tile. */
export function findPathToPositions(
  world: World,
  start: TilePosition,
  goals: readonly TilePosition[],
): TilePosition[] | null {
  const blocked = blockingItems(world);
  if (goals.some((goal) => goal.x === start.x && goal.y === start.y)) return [];
  if (!movementPassable(world, start.x, start.y, blocked)) return null;
  const goalKeys = new Set(goals.map((goal) => key(goal.x, goal.y)));
  const queue: TilePosition[] = [{ ...start }];
  const parent = new Map<string, string | null>([[key(start.x, start.y), null]]);
  const positions = new Map<string, TilePosition>([[key(start.x, start.y), { ...start }]]);

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) break;
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = key(next.x, next.y);
      if (parent.has(nextKey) || !movementPassable(world, next.x, next.y, blocked)) continue;
      parent.set(nextKey, key(current.x, current.y));
      positions.set(nextKey, next);
      if (goalKeys.has(nextKey)) {
        const path: TilePosition[] = [];
        let walkKey: string | null = nextKey;
        while (walkKey !== null && walkKey !== key(start.x, start.y)) {
          const position = positions.get(walkKey);
          if (position !== undefined) path.unshift(position);
          walkKey = parent.get(walkKey) ?? null;
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/** Passable tiles reachable from the plot edge, using the same movement rules as people. */
export function reachableMovementTiles(world: World): Set<string> {
  const blocked = blockingItems(world);
  const visited = new Set<string>();
  const queue: TilePosition[] = [];
  for (let x = 0; x < world.grid.width; x += 1) {
    for (const y of [0, world.grid.height - 1]) {
      if (movementPassable(world, x, y, blocked)) {
        visited.add(key(x, y));
        queue.push({ x, y });
      }
    }
  }
  for (let y = 1; y < world.grid.height - 1; y += 1) {
    for (const x of [0, world.grid.width - 1]) {
      if (movementPassable(world, x, y, blocked) && !visited.has(key(x, y))) {
        visited.add(key(x, y));
        queue.push({ x, y });
      }
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) break;
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = key(next.x, next.y);
      if (!visited.has(nextKey) && movementPassable(world, next.x, next.y, blocked)) {
        visited.add(nextKey);
        queue.push(next);
      }
    }
  }
  return visited;
}
