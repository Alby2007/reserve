import type { SimEvent } from './events.js';
import { enforceVaultCapacity, processBankingTick } from './banking.js';
import { processCashCycle, processRushDeliveries } from './cashShipments.js';
import { processBorrowerPopulationMidnight } from './borrowers.js';
import { processLoanRecoveriesMidnight, processLoansMidnight } from './loans.js';
import { processCustomersTick, rollCustomerDailyFigures, spawnBankArrivals } from './customers.js';
import { processStaffTick } from './staff.js';
import { processStaffPoolMidnight } from './staffPool.js';
import { processSafes, processVaultDoors } from './tellerCash.js';
import { processEmergencyLenderMidnight } from './emergencyLender.js';
import { processInsolvencyMidnight } from './insolvency.js';
import { processRegulatorMidnight } from './regulator.js';
import { processTownMidnight } from './town.js';
import { worldTimeAtTick } from './time.js';
import type { World } from './world.js';

export function step(world: World): SimEvent[] {
  if (world.tick >= Number.MAX_SAFE_INTEGER) {
    throw new Error('World tick cannot advance beyond the safe integer range');
  }

  world.tick += 1;

  if (world.regulator.state === 'closed' || world.insolvency.state === 'administration') return [];

  const events: SimEvent[] = [];
  for (const branch of world.branches) {
    processVaultDoors(world, branch);
    processSafes(world, branch);
    events.push(...processStaffTick(world, branch));
  }
  processBankingTick(world);
  events.push(...(world.pendingSimEvents as SimEvent[]));
  world.pendingSimEvents = [];
  events.push(...processCashCycle(world));
  events.push(...processRushDeliveries(world));
  if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
    const loanWriteOff = processLoansMidnight(world);
    if (loanWriteOff !== null) events.push(loanWriteOff);
    processBorrowerPopulationMidnight(world);
  }
  rollCustomerDailyFigures(world);
  if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
    processTownMidnight(world);
    processLoanRecoveriesMidnight(world);
    events.push(...processStaffPoolMidnight(world));
  }
  for (const branch of world.branches) {
    processCustomersTick(world, branch);
    // The most withdrawal and account-closing customers waiting at once in
    // this branch — inside or queuing to get in. Depositors, joiners and loan
    // applicants never count; someone being served is not waiting.
    const waitingWithdrawals = branch.customers.filter(
      (customer) =>
        (customer.transactionType === 'withdraw' || customer.transactionType === 'close') &&
        (customer.status === 'walking-in' || customer.status === 'queuing'),
    ).length;
    world.withdrawalQueuePeaksToday[branch.id] = Math.max(
      world.withdrawalQueuePeaksToday[branch.id] ?? 0,
      waitingWithdrawals,
    );
  }
  spawnBankArrivals(world);
  enforceVaultCapacity(world);
  if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
    events.push(...processRegulatorMidnight(world));
    events.push(...processInsolvencyMidnight(world));
    events.push(...processEmergencyLenderMidnight(world));
  }
  return events;
}
