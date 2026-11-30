import {
  getEnclosedAreas,
  isInBounds,
  tileIndex,
  type ReadableGridState,
  type TilePosition,
} from './grid.js';
import type { Branch, Item } from './world.js';

const DIRECTIONS: readonly TilePosition[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export type MovementAccess =
  'staff' | 'customer' | 'customer-exit' | 'loan-applicant' | 'loan-applicant-exit';
export type MovementWorld = {
  grid: ReadableGridState;
  items: readonly Readonly<Item>[];
  layoutRevision?: number;
};

type MovementInput = MovementWorld | { branches: [Branch, ...Branch[]] };

function movementBranch(input: MovementInput): MovementWorld {
  return 'branches' in input ? input.branches[0] : input;
}

export interface MovementOptions {
  /** Tile keys passable despite item blocking (never overrides walls or vault doors). */
  extraPassable?: ReadonlySet<string>;
  /**
   * Tile keys belonging to offices a loan applicant may enter. When omitted for
   * loan access, every zoned office is enterable. Only meaningful for loan access.
   */
  enterableOfficeKeys?: ReadonlySet<string>;
}

type EnclosedAreas = ReturnType<typeof getEnclosedAreas>;
const enclosedAreaCache = new WeakMap<object, { revision: number; areas: EnclosedAreas }>();

function enclosedAreas(world: MovementWorld): EnclosedAreas {
  if (typeof world.layoutRevision !== 'number') return getEnclosedAreas(world);
  const cached = enclosedAreaCache.get(world);
  if (cached?.revision === world.layoutRevision) return cached.areas;
  const areas = getEnclosedAreas(world);
  enclosedAreaCache.set(world, { revision: world.layoutRevision, areas });
  return areas;
}

function key(x: number, y: number): string {
  return `${x},${y}`;
}

function counterStaffSides(world: MovementWorld): Set<string> {
  const sides = new Set<string>();
  for (const item of world.items) {
    if (item.type !== 'teller-counter') continue;
    const dx = item.facing === 'east' ? -1 : item.facing === 'west' ? 1 : 0;
    const dy = item.facing === 'south' ? -1 : item.facing === 'north' ? 1 : 0;
    sides.add(key(item.x + dx, item.y + dy));
  }
  return sides;
}

function blockingItems(
  world: MovementWorld,
  access: MovementAccess,
  options?: MovementOptions,
): Set<string> {
  const customerLike = access !== 'staff';
  const blocked = new Set(
    world.items
      .filter((item) => customerLike || item.type !== 'chair')
      .map((item: Item) => key(item.x, item.y)),
  );
  if (access === 'customer' || access === 'loan-applicant') {
    for (const side of counterStaffSides(world)) blocked.add(side);
    // Indoor floor enclosed in an area with no public zoning is not public
    // circulation space. Banking halls are public for everyone. Loan applicants
    // may enter offices only when those offices are enterable for them: when
    // enterableOfficeKeys is supplied the office must contain one of those tiles
    // (callers pass the tiles of offices holding a usable loan desk). Indoor
    // floor outdoors remains walkable.
    const loanAccess = access === 'loan-applicant';
    for (const area of enclosedAreas(world)) {
      const isPublicArea = area.tiles.some((position) => {
        const zone = world.grid.tiles[tileIndex(world.grid, position.x, position.y)]?.zone ?? '';
        if (zone === 'banking-hall') return true;
        if (!loanAccess) return false;
        if (options?.enterableOfficeKeys !== undefined) {
          return options.enterableOfficeKeys.has(key(position.x, position.y));
        }
        return zone === 'office';
      });
      if (isPublicArea) continue;
      for (const position of area.tiles) {
        const tile = world.grid.tiles[tileIndex(world.grid, position.x, position.y)];
        if (tile?.floor === 'indoor' && tile.structure === 'none')
          blocked.add(key(position.x, position.y));
      }
    }
  }
  if (options?.extraPassable !== undefined) {
    for (const tileKey of options.extraPassable) blocked.delete(tileKey);
  }
  return blocked;
}

export function movementPassable(
  input: MovementInput,
  x: number,
  y: number,
  blocked: Set<string>,
  access: MovementAccess = 'staff',
  _options?: MovementOptions,
): boolean {
  const world = movementBranch(input);
  if (!isInBounds(world.grid, x, y)) return false;
  const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
  if (tile?.structure === 'wall') return false;
  if (access !== 'staff') {
    if (tile?.structure === 'vault-door') return false;
  }
  return !blocked.has(key(x, y));
}

/** Deterministically finds a shortest 4-connected path, excluding the start tile. */
export function findPath(
  input: MovementInput,
  start: TilePosition,
  goal: TilePosition,
  access: MovementAccess = 'staff',
  options?: MovementOptions,
): TilePosition[] | null {
  return findPathToPositions(input, start, [goal], access, options);
}

/** Deterministically finds a shortest path to any goal, excluding the start tile. */
export function findPathToPositions(
  input: MovementInput,
  start: TilePosition,
  goals: readonly TilePosition[],
  access: MovementAccess = 'staff',
  options?: MovementOptions,
): TilePosition[] | null {
  const world = movementBranch(input);
  const blocked = blockingItems(world, access, options);
  if (goals.some((goal) => goal.x === start.x && goal.y === start.y)) return [];
  if (!movementPassable(world, start.x, start.y, blocked, access)) return null;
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
      if (parent.has(nextKey) || !movementPassable(world, next.x, next.y, blocked, access)) {
        continue;
      }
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

/** Passable tiles reachable from the bottom-edge street, using the requested movement rules. */
export function reachableMovementTiles(
  input: MovementInput,
  access: MovementAccess = 'staff',
  options?: MovementOptions,
): Set<string> {
  const world = movementBranch(input);
  const blocked = blockingItems(world, access, options);
  const visited = new Set<string>();
  const queue: TilePosition[] = [];
  for (let x = 0; x < world.grid.width; x += 1) {
    const y = world.grid.height - 1;
    if (movementPassable(world, x, y, blocked, access)) {
      visited.add(key(x, y));
      queue.push({ x, y });
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) break;
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = key(next.x, next.y);
      if (!visited.has(nextKey) && movementPassable(world, next.x, next.y, blocked, access)) {
        visited.add(nextKey);
        queue.push(next);
      }
    }
  }
  return visited;
}

/** Returns shortest movement distances from multiple source tiles in one deterministic flood fill. */
export function distancesFromPositions(
  input: MovementInput,
  starts: readonly TilePosition[],
  access: MovementAccess = 'staff',
  options?: MovementOptions,
): Map<string, number> {
  const world = movementBranch(input);
  const blocked = blockingItems(world, access, options);
  const distances = new Map<string, number>();
  const queue: TilePosition[] = [];
  for (const start of starts) {
    const startKey = key(start.x, start.y);
    if (!distances.has(startKey) && movementPassable(world, start.x, start.y, blocked, access)) {
      distances.set(startKey, 0);
      queue.push({ ...start });
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) break;
    const currentDistance = distances.get(key(current.x, current.y)) ?? 0;
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = key(next.x, next.y);
      if (distances.has(nextKey) || !movementPassable(world, next.x, next.y, blocked, access)) {
        continue;
      }
      distances.set(nextKey, currentDistance + 1);
      queue.push(next);
    }
  }
  return distances;
}

/** Returns whether a customer may currently occupy a tile under normal or leaving rules. */
export function customerTileWalkable(
  input: MovementInput,
  x: number,
  y: number,
  leaving = false,
  loanApplicant = false,
  options?: MovementOptions,
): boolean {
  const world = movementBranch(input);
  const access: MovementAccess = loanApplicant
    ? leaving
      ? 'loan-applicant-exit'
      : 'loan-applicant'
    : leaving
      ? 'customer-exit'
      : 'customer';
  return movementPassable(world, x, y, blockingItems(world, access, options), access);
}
