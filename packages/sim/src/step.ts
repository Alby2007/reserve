import type { SimEvent } from './events.js';
import { processStaffTick } from './staff.js';
import type { World } from './world.js';

export function step(world: World): SimEvent[] {
  if (world.tick >= Number.MAX_SAFE_INTEGER) {
    throw new Error('World tick cannot advance beyond the safe integer range');
  }

  world.tick += 1;

  return processStaffTick(world);
}
