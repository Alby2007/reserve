/**
 * Pure item-rendering direction decisions. Kept free of Pixi and DOM APIs so
 * the sprite-frame rules are directly testable in the node test environment.
 */

import type { ItemFacing } from '@reserve/sim';

/** Direction opposite an item's faced side. */
export function oppositeItemFacing(facing: ItemFacing): ItemFacing {
  if (facing === 'north') return 'south';
  if (facing === 'south') return 'north';
  if (facing === 'east') return 'west';
  return 'east';
}

/**
 * Directional OakDesk frame for a teller counter. The item's faced side is
 * its staff side, while each source frame is keyed by the direction its carved
 * front faces; the carved front must face customers, opposite the staff side.
 */
export function tellerCounterFrameFacing(facing: ItemFacing): ItemFacing {
  return oppositeItemFacing(facing);
}
