/**
 * High Street pavement movement: people spawn beyond the road ends, walk the
 * pavement corridor off-plot, cross into the plot through open west-edge
 * tiles, and leave the same way. Off-plot walking is a scripted straight-line
 * lane walk outside the grid-pathing system — the grid itself is unchanged.
 * Edge of Town keeps the bottom-edge abstraction and never enters this module.
 */
import type { TilePosition } from './grid.js';
import {
  distancesFromPositions,
  findPath,
  findPathToPositions,
  type MovementAccess,
  type MovementOptions,
} from './movement.js';
import { nextPrng } from './prng.js';
import { itemTiles, type Branch, type World } from './world.js';

/** Walking lane: the outer pavement column, one tile west of the plot edge. */
export const PAVEMENT_LANE_X = -2;
/** Pavement column adjacent to the plot edge, stepped through when crossing. */
export const PAVEMENT_INNER_X = -1;

export type PavementEnd = 'north' | 'south';

export function usesPavement(branch: { plotId?: string }): boolean {
  return branch.plotId === 'high-street';
}

/** The (-1,-1) sentinel marking a person as not present in the world. */
export function isSentinel(position: TilePosition): boolean {
  return position.x === -1 && position.y === -1;
}

/**
 * Whether the person is currently walking or waiting on the pavement off-plot
 * (as opposed to the sentinel, which means absent). Pavement positions always
 * have x in {-2,-1} or y beyond the grid rows; the sentinel is excluded.
 */
export function inPavementWalk(branch: Branch, position: TilePosition): boolean {
  if (!usesPavement(branch) || isSentinel(position)) return false;
  return position.x < 0 || position.y >= branch.grid.height || position.y < 0;
}

/** Pavement end row just beyond the flush road end: -1 north, height south. */
export function endRow(end: PavementEnd, gridHeight: number): number {
  return end === 'north' ? -1 : gridHeight;
}

/** Spawn position one tile beyond the chosen road end, in the walking lane. */
export function spawnPosition(end: PavementEnd, gridHeight: number): TilePosition {
  return { x: PAVEMENT_LANE_X, y: endRow(end, gridHeight) };
}

/** Roll a person's arrival end, 50/50 north/south, from the seeded PRNG. */
export function rollArrivalEnd(world: World): PavementEnd {
  return nextPrng(world.prng) < 0.5 ? 'north' : 'south';
}

/** Roll the departure end: 90% the end they arrived from, 10% the opposite. */
export function rollDepartureEnd(world: World, arrivalEnd: PavementEnd): PavementEnd {
  const same = nextPrng(world.prng) < 0.9;
  if (same) return arrivalEnd;
  return arrivalEnd === 'north' ? 'south' : 'north';
}

/** West-edge tiles of the plot, north to south. */
export function westGoals(branch: Branch): TilePosition[] {
  return Array.from({ length: branch.grid.height }, (_, y) => ({ x: 0, y }));
}

function westEdgePassable(branch: Branch, position: TilePosition): boolean {
  const tile = branch.grid.tiles[position.y * branch.grid.width + position.x];
  const blocking = branch.items.some(
    (item) =>
      item.type !== 'chair' &&
      itemTiles(item).some((itemTile) => itemTile.x === position.x && itemTile.y === position.y),
  );
  return tile?.structure !== 'wall' && !blocking;
}

// Per-revision cache of target-distance flood fills: several people share the
// same few workstation targets, and the fill is the expensive part of crossing
// selection. Keyed by target tile plus access; layout changes invalidate.
const distanceCache = new WeakMap<
  Branch,
  { revision: number; entries: Map<string, Map<string, number>> }
>();

function cachedDistances(
  branch: Branch,
  target: TilePosition,
  access: MovementAccess,
  options?: MovementOptions,
): Map<string, number> {
  let cache = distanceCache.get(branch);
  if (cache?.revision !== branch.layoutRevision) {
    cache = { revision: branch.layoutRevision, entries: new Map() };
    distanceCache.set(branch, cache);
  }
  const cacheKey = `${target.x},${target.y}|${access}|${options === undefined ? '' : 'opts'}`;
  const existing = cache.entries.get(cacheKey);
  if (existing !== undefined) return existing;
  const distances = distancesFromPositions(branch, [target], access, options);
  cache.entries.set(cacheKey, distances);
  return distances;
}

export interface CrossingChoice {
  crossing: TilePosition;
  interiorDistance: number;
}

/**
 * Cheapest open west-edge crossing into the plot towards `target`, minimizing
 * interior route cost plus pavement walking distance from the given end row.
 * Returns null when no open crossing has an interior route — the honest
 * no-route signal that drives pavement accumulation.
 */
export function chooseArrivalCrossing(
  branch: Branch,
  target: TilePosition,
  access: MovementAccess,
  end: PavementEnd,
  options?: MovementOptions,
): CrossingChoice | null {
  const distances = cachedDistances(branch, target, access, options);
  const startRow = endRow(end, branch.grid.height);
  let best: CrossingChoice | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let y = 0; y < branch.grid.height; y += 1) {
    const crossing = { x: 0, y };
    if (!westEdgePassable(branch, crossing)) continue;
    const interior = distances.get(`${crossing.x},${crossing.y}`);
    if (interior === undefined) continue;
    const cost = interior + Math.abs(startRow - y);
    if (cost < bestCost) {
      bestCost = cost;
      best = { crossing, interiorDistance: interior };
    }
  }
  return best;
}

/**
 * Cheapest west-edge crossing out of the plot from the person's position,
 * minimizing interior cost plus pavement walking distance to the exit end.
 */
export function chooseDepartureCrossing(
  branch: Branch,
  person: TilePosition,
  access: MovementAccess,
  end: PavementEnd,
  options?: MovementOptions,
): CrossingChoice | null {
  const distances = distancesFromPositions(branch, [person], access, options);
  const exitRow = endRow(end, branch.grid.height);
  let best: CrossingChoice | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let y = 0; y < branch.grid.height; y += 1) {
    const crossing = { x: 0, y };
    if (!westEdgePassable(branch, crossing)) continue;
    const interior = distances.get(`${crossing.x},${crossing.y}`);
    if (interior === undefined) continue;
    const cost = interior + Math.abs(exitRow - y);
    if (cost < bestCost) {
      bestCost = cost;
      best = { crossing, interiorDistance: interior };
    }
  }
  return best;
}

/**
 * One scripted off-plot step towards the crossing row, then east onto the
 * plot. Returns true once the person stands on the west-edge crossing tile.
 */
export function stepPavementArrival(person: { x: number; y: number }, crossingY: number): boolean {
  if (person.y !== crossingY) {
    person.y += Math.sign(crossingY - person.y);
    return false;
  }
  if (person.x < 0) {
    person.x += 1;
    return person.x === 0;
  }
  return true;
}

/**
 * One scripted off-plot step towards the exit end: first west into the
 * walking lane, then along the corridor. Returns true when the person has
 * reached the end row and should despawn.
 */
export function stepPavementDeparture(
  person: { x: number; y: number },
  exitY: number,
  gridHeight: number,
): boolean {
  void gridHeight;
  if (person.x === PAVEMENT_INNER_X) {
    person.x = PAVEMENT_LANE_X;
    return false;
  }
  if (person.y !== exitY) {
    person.y += Math.sign(exitY - person.y);
    return false;
  }
  return true;
}

/**
 * Interior path from the crossing tile to the target, or null when the
 * crossing has no route (should not happen for a chosen crossing — the flood
 * fill and the path share movement rules, but layout changes can interleave).
 */
export function interiorPathFromCrossing(
  branch: Branch,
  crossing: TilePosition,
  target: TilePosition,
  access: MovementAccess,
  options?: MovementOptions,
): TilePosition[] | null {
  return findPath(branch, crossing, target, access, options);
}

/** Interior path from the person to their chosen departure crossing. */
export function interiorPathToCrossing(
  branch: Branch,
  person: TilePosition,
  crossing: TilePosition,
  access: MovementAccess,
  options?: MovementOptions,
): TilePosition[] | null {
  return findPathToPositions(branch, person, [crossing], access, options);
}
