import type { SimEvent } from './events.js';
import { enforceVaultCapacity, processBankingTick } from './banking.js';
import { processLoansMidnight } from './loans.js';
import { processCustomersTick } from './customers.js';
import { processStaffTick } from './staff.js';
import { worldTimeAtTick } from './time.js';
import type { World } from './world.js';

export function step(world: World): SimEvent[] {
  if (world.tick >= Number.MAX_SAFE_INTEGER) {
    throw new Error('World tick cannot advance beyond the safe integer range');
  }

  world.tick += 1;

  const events = processStaffTick(world);
  processBankingTick(world);
  if (worldTimeAtTick(world.tick).minuteOfDay === 0) processLoansMidnight(world);
  processCustomersTick(world);
  enforceVaultCapacity(world);
  return events;
}
