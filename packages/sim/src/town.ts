import {
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  CUSTOMER_ARRIVAL_WEIGHTED_MINUTES,
  CUSTOMER_PEAK_END_MINUTE,
  CUSTOMER_PEAK_START_MINUTE,
} from './constants.js';
import { getAccountCapacity, hasUsableVault } from './banking.js';
import { nextPrng } from './prng.js';
import { getPlotDefinition } from './plots.js';
import { getUsableCounters } from './staff.js';
import type { Branch, TownServiceHistoryDay, World } from './world.js';

export interface TownServiceSummary {
  service: number;
  unhappyShare: number;
  averageWaitMinutes: number;
}

export interface TownAppealSummary extends TownServiceSummary {
  rate: number;
  trustFactor: number;
  appeal: number;
}

export interface BankOpenStatus {
  open: boolean;
  missing: string[];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function branchOpenForJoiners(branch: Branch): boolean {
  return (
    hasUsableVault(branch) &&
    getUsableCounters(branch).length > 0 &&
    branch.staff.some((staff) => staff.role === 'teller' && !staff.fired)
  );
}

function highestOpenPlotJoinerFactor(world: World): number {
  return world.branches.reduce(
    (highest, branch) =>
      branchOpenForJoiners(branch)
        ? Math.max(highest, getPlotDefinition(branch.plotId).joinerFactor)
        : highest,
    0,
  );
}

/** Whether the bank can take savings customers at all. */
export function getBankOpenStatus(world: World): BankOpenStatus {
  const missing: string[] = [];
  if (!world.branches.some((branch) => hasUsableVault(branch))) missing.push('a usable vault');
  if (!world.branches.some((branch) => getUsableCounters(branch).length > 0)) {
    missing.push('a usable counter');
  }
  if (
    !world.branches.some((branch) =>
      branch.staff.some((staff) => staff.role === 'teller' && !staff.fired),
    )
  ) {
    missing.push('a hired teller');
  }
  if (getAccountCapacity(world) <= 0) missing.push('account capacity');
  const open = world.branches.some(
    (branch) =>
      hasUsableVault(branch) &&
      getUsableCounters(branch).length > 0 &&
      branch.staff.some((staff) => staff.role === 'teller' && !staff.fired),
  );
  return { open: open && getAccountCapacity(world) > 0, missing };
}

export function townServiceSummary(history: readonly TownServiceHistoryDay[]): TownServiceSummary {
  if (history.length === 0) return { service: 1.2, unhappyShare: 0, averageWaitMinutes: 0 };
  const totals = history.reduce(
    (total, day) => ({
      served: total.served + day.served,
      gaveUp: total.gaveUp + day.gaveUp,
      turnedAway: total.turnedAway + day.turnedAway,
      unservedAtClosing: total.unservedAtClosing + day.unservedAtClosing,
      totalWaitMinutes: total.totalWaitMinutes + day.totalWaitMinutes,
    }),
    { served: 0, gaveUp: 0, turnedAway: 0, unservedAtClosing: 0, totalWaitMinutes: 0 },
  );
  const visits = totals.served + totals.gaveUp + totals.turnedAway + totals.unservedAtClosing;
  const unhappyShare =
    visits === 0 ? 0 : (totals.gaveUp + totals.turnedAway + totals.unservedAtClosing) / visits;
  const averageWaitMinutes = totals.served === 0 ? 0 : totals.totalWaitMinutes / totals.served;
  const service = clamp(
    1.2 - 3 * unhappyShare - 0.02 * Math.max(0, averageWaitMinutes - 2),
    0.5,
    1.2,
  );
  return { service, unhappyShare, averageWaitMinutes };
}

export function savingsRateAppeal(playerRateBps: number, rivalRateBps: number): number {
  const points = (playerRateBps - rivalRateBps) / 100;
  return clamp(1 + 0.4 * points, 0.2, 2.5);
}

/** Trust contribution to appeal. */
export function trustAppealFactor(trust: number): number {
  return 0.5 + trust / 120;
}

export function getTownAppeal(world: World): TownAppealSummary {
  const service = townServiceSummary(world.town.serviceHistory);
  const rate = savingsRateAppeal(world.savingsRateBps, world.town.rivalSavingsRateBps);
  const trustFactor = trustAppealFactor(world.town.trust);
  return {
    ...service,
    rate,
    trustFactor,
    appeal: rate * service.service * trustFactor,
  };
}

export function expectedJoiners(world: World): number {
  const castlegate = world.town.population - world.savingsAccounts.length;
  return castlegate * 0.004 * getTownAppeal(world).appeal * highestOpenPlotJoinerFactor(world);
}

export function expectedLeavers(world: World, appeal = getTownAppeal(world).appeal): number {
  const staying = world.savingsAccounts.filter((account) => !account.leaving).length;
  let expected = (staying * 0.004) / (appeal * appeal);
  if (world.town.trust < 30) expected += staying * 0.004 * (30 - world.town.trust);
  return Math.min(expected, staying * 0.15);
}

function roundByChance(world: World, value: number): number {
  const whole = Math.floor(value);
  return whole + (nextPrng(world.prng) < value - whole ? 1 : 0);
}

function randomArrivalMinute(world: World): number {
  const draw = nextPrng(world.prng) * CUSTOMER_ARRIVAL_WEIGHTED_MINUTES;
  let cursor = 0;
  for (
    let minute = CUSTOMER_ARRIVAL_START_MINUTE;
    minute < CUSTOMER_ARRIVAL_END_MINUTE;
    minute += 1
  ) {
    const peak = minute >= CUSTOMER_PEAK_START_MINUTE && minute < CUSTOMER_PEAK_END_MINUTE;
    cursor += peak ? 2 : 1;
    if (draw < cursor) return minute;
  }
  return CUSTOMER_ARRIVAL_END_MINUTE - 1;
}

function flagRandomStayingAccounts(world: World, count: number): void {
  const staying = world.savingsAccounts.filter((account) => !account.leaving);
  for (let index = 0; index < count; index += 1) {
    const choice = index + Math.floor(nextPrng(world.prng) * (staying.length - index));
    const chosen = staying[choice];
    if (chosen === undefined) break;
    staying[choice] = staying[index]!;
    staying[index] = chosen;
    chosen.leaving = true;
  }
}

/** Runs the nightly town switching rules after daily figures have rolled over. */
export function processTownMidnight(world: World): void {
  const yesterday = world.customerFiguresYesterday;
  if (yesterday.withdrawalsRefused > 0) {
    world.town.trust = Math.max(
      0,
      world.town.trust - Math.min(30, yesterday.withdrawalsRefused * 3),
    );
  } else if (getBankOpenStatus(world).open) {
    world.town.trust = Math.min(100, world.town.trust + (world.town.trust < 30 ? 4 : 1));
  }

  const counterVisits =
    yesterday.served + yesterday.gaveUp + yesterday.turnedAway + yesterday.unservedAtClosing;
  if (counterVisits > 0) {
    world.town.serviceHistory.push({
      served: yesterday.served,
      gaveUp: yesterday.gaveUp,
      turnedAway: yesterday.turnedAway,
      unservedAtClosing: yesterday.unservedAtClosing,
      totalWaitMinutes: yesterday.totalWaitMinutes,
    });
    world.town.serviceHistory = world.town.serviceHistory.slice(-3);
  }

  const appeal = getTownAppeal(world).appeal;
  const joinerExpectation = expectedJoiners(world);
  const leaverExpectation = expectedLeavers(world, appeal);
  const joiners = roundByChance(world, joinerExpectation);
  const leavers = roundByChance(world, leaverExpectation);
  world.town.lastNightJoiners = joiners;
  world.town.lastNightLeavers = leavers;

  flagRandomStayingAccounts(world, leavers);
  world.town.pendingVisits = [];
  for (let index = 0; index < joiners; index += 1) {
    world.town.pendingVisits.push({
      kind: 'joiner',
      accountId: null,
      minute: randomArrivalMinute(world),
    });
  }
  for (const account of world.savingsAccounts) {
    if (!account.leaving) continue;
    world.town.pendingVisits.push({
      kind: 'leaver',
      accountId: account.id,
      minute: randomArrivalMinute(world),
    });
  }
}
