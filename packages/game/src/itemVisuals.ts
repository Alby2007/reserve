/**
 * Pure item-rendering direction decisions. Kept free of Pixi and DOM APIs so
 * the sprite-frame rules are directly testable in the node test environment.
 */

import type { ItemFacing } from '@reserve/sim';

/**
 * Directional OakDesk frame whose green mat is on a teller counter's faced
 * staff side. The sheet's north/south frames carry the mat on the side
 * opposite their name, while the east/west frames carry it on the named side.
 */
export function tellerCounterFrameFacing(facing: ItemFacing): ItemFacing {
  if (facing === 'north') return 'south';
  if (facing === 'south') return 'north';
  return facing;
}
