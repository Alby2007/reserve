import {
  DOOR_COST_PREMIUM_PENCE,
  FLOOR_COST_PENCE,
  FOUNDATION_COST_PREMIUM_PENCE,
  VAULT_DOOR_COST_PREMIUM_PENCE,
  WALL_COST_PENCE,
} from './constants.js';
import type { StructureKind, Tile } from './world.js';

/** Capital value of one tile decomposed into the components that built it. */
export interface TileCapitalComponents {
  floor: number;
  foundation: number;
  wall: number;
  doorPremium: number;
  vaultDoorPremium: number;
}

export function tileCapitalComponents(tile: Tile): TileCapitalComponents {
  return {
    floor: tile.floor === 'indoor' ? FLOOR_COST_PENCE : 0,
    foundation: tile.foundation ? FOUNDATION_COST_PREMIUM_PENCE : 0,
    wall: tile.structure !== 'none' ? WALL_COST_PENCE : 0,
    doorPremium: tile.structure === 'door' ? DOOR_COST_PREMIUM_PENCE : 0,
    vaultDoorPremium: tile.structure === 'vault-door' ? VAULT_DOOR_COST_PREMIUM_PENCE : 0,
  };
}

export function tileCapitalComponentSum(tile: Tile): number {
  const components = tileCapitalComponents(tile);
  return (
    components.floor +
    components.foundation +
    components.wall +
    components.doorPremium +
    components.vaultDoorPremium
  );
}

/** Full capital value removed when a structure is demolished from a tile. */
export function structureRemovalValue(structure: StructureKind): number {
  if (structure === 'wall') return WALL_COST_PENCE;
  if (structure === 'door') return WALL_COST_PENCE + DOOR_COST_PREMIUM_PENCE;
  if (structure === 'vault-door') return WALL_COST_PENCE + VAULT_DOOR_COST_PREMIUM_PENCE;
  return 0;
}
