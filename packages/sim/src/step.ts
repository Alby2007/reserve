import type { SimEvent } from './events.js';
import { enforceVaultCapacity, processBankingTick } from './banking.js';
import { processCashCycle, processRushDeliveries } from './cashShipments.js';
import { processBorrowFlagMidnight } from './residents.js';
import { processLivelihoodShocksMidnight } from './livelihoods.js';
import { processLoanRecoveriesMidnight, processLoansMidnight } from './loans.js';
import { processRivalLoansMidnight } from './rivalLending.js';
import { processResidentMoneyMidnight } from './wages.js';
import { processCustomersTick, rollCustomerDailyFigures, spawnBankArrivals } from './customers.js';
import { rollMoneyFigures } from './moneyFigures.js';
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
    // Rumours and shocks first: a shock landing tonight tips the town's mood
    // before the loan trouble tests below read it, and its extra default
    // checks start counting from tomorrow.
    for (const shockEvent of processLivelihoodShocksMidnight(
      world,
      worldTimeAtTick(world.tick).day,
    )) {
      events.push({ ...shockEvent, tick: world.tick, day: worldTimeAtTick(world.tick).day });
    }
    // Castlegate's book first: its extra checks must fire before the shared
    // one-shot cleanup inside the player's processing drops them.
    // Wages, spending and standing orders move before the night's repayments,
    // so a Friday's pay can cover a Friday-night repayment.
    processResidentMoneyMidnight(world);
    processRivalLoansMidnight(world);
    const loanWriteOff = processLoansMidnight(world);
    if (loanWriteOff !== null) events.push(loanWriteOff);
    processBorrowFlagMidnight(world);
  }
  rollCustomerDailyFigures(world);
  // The money figures roll at exactly the same point as the customer ones, so
  // postings land in the same day-column in both systems.
  rollMoneyFigures(world);
  if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
    processTownMidnight(world);
    processLoanRecoveriesMidnight(world);
    events.push(...processStaffPoolMidnight(world));
  }
  for (const branch of world.branches) {
    processCustomersTick(world, branch);
    // The most account-closing customers waiting at once in this branch —
    // inside or queuing to get in. Routine withdrawals never count: a busy
    // normal day must not spread fear by itself. Depositors, joiners and loan
    // applicants never count either; someone being served is not waiting.
    const waitingClosers = branch.customers.filter(
      (customer) =>
        customer.transactionType === 'close' &&
        (customer.status === 'walking-in' || customer.status === 'queuing'),
    ).length;
    world.closingQueuePeaksToday[branch.id] = Math.max(
      world.closingQueuePeaksToday[branch.id] ?? 0,
      waitingClosers,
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
