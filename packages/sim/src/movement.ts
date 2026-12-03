import {
  getEnclosedAreas,
  isInBounds,
  tileIndex,
  type ReadableGridState,
  type TilePosition,
} from './grid.js';
import { itemTiles, type Item } from './world.js';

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
  plotId?: string;
};

type MovementInput = MovementWorld;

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
    // The counter faces its staff side: customers may not walk on the tile in
    // the faced direction where the teller stands.
    const dx = item.facing === 'east' ? 1 : item.facing === 'west' ? -1 : 0;
    const dy = item.facing === 'south' ? 1 : item.facing === 'north' ? -1 : 0;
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
      .flatMap((item: Item) => itemTiles(item).map((tile) => key(tile.x, tile.y))),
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
  vaultDoorsPassable = false,
): boolean {
  const world = input;
  if (!isInBounds(world.grid, x, y)) return false;
  const tile = world.grid.tiles[tileIndex(world.grid, x, y)];
  if (tile?.structure === 'wall') return false;
  // The vault door is the first functional door: it blocks everyone unless
  // fully open. Ordinary doors stay cosmetic and never gate movement.
  // Analysis floods opt out: the door is openable on demand, so reachability
  // measures potential rather than instantaneous access — the same philosophy
  // as the High Street west-edge rule.
  if (tile?.structure === 'vault-door' && !vaultDoorsPassable) {
    // Non-staff never pass a vault door, open or not — it is a security
    // barrier, not a corridor. Staff pass only once it is fully open.
    if (access !== 'staff') return false;
    if (tile.vaultDoor?.phase !== 'open') return false;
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
  const world = input;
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

/**
 * Passable tiles reachable from the street edge, using the requested movement
 * rules. High Street plots are entered through the west edge via the pavement;
 * every other plot keeps the bottom-edge abstraction.
 */
export function reachableMovementTiles(
  input: MovementInput,
  access: MovementAccess = 'staff',
  options?: MovementOptions,
): Set<string> {
  const world = input;
  const blocked = blockingItems(world, access, options);
  const visited = new Set<string>();
  const queue: TilePosition[] = [];
  const highStreet = world.plotId === 'high-street';
  const seeds: TilePosition[] = highStreet
    ? Array.from({ length: world.grid.height }, (_, y) => ({ x: 0, y }))
    : Array.from({ length: world.grid.width }, (_, x) => ({ x, y: world.grid.height - 1 }));
  for (const seed of seeds) {
    // High Street seeds ignore west-edge wall state: reachability measures
    // whether a tile is reachable assuming the plot boundary is open, because
    // people outside cannot tell it is not — the physical entry constraint is
    // enforced by the pavement crossing logic instead. Interior walls still
    // constrain the flood honestly.
    const seeded = highStreet
      ? seed.x === 0 && isInBounds(world.grid, seed.x, seed.y)
      : movementPassable(world, seed.x, seed.y, blocked, access, undefined, access === 'staff');
    if (seeded) {
      visited.add(key(seed.x, seed.y));
      queue.push(seed);
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) break;
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y };
      const nextKey = key(next.x, next.y);
      if (
        !visited.has(nextKey) &&
        movementPassable(world, next.x, next.y, blocked, access, undefined, access === 'staff')
      ) {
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
  const world = input;
  const blocked = blockingItems(world, access, options);
  const distances = new Map<string, number>();
  const queue: TilePosition[] = [];
  for (const start of starts) {
    const startKey = key(start.x, start.y);
    if (
      !distances.has(startKey) &&
      movementPassable(world, start.x, start.y, blocked, access, undefined, access === 'staff')
    ) {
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
      if (
        distances.has(nextKey) ||
        !movementPassable(world, next.x, next.y, blocked, access, undefined, access === 'staff')
      ) {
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
  const world = input;
  const access: MovementAccess = loanApplicant
    ? leaving
      ? 'loan-applicant-exit'
      : 'loan-applicant'
    : leaving
      ? 'customer-exit'
      : 'customer';
  return movementPassable(world, x, y, blockingItems(world, access, options), access);
}
