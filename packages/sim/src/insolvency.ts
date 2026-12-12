import { INSOLVENCY_CLEAR_MIDNIGHTS, INSOLVENCY_WARNING_DAYS } from './constants.js';
import { BANK_RUN_RULES } from './constants.js';
import type { SimEvent } from './events.js';
import { noteBadNews } from './trust.js';
import { worldTimeAtTick } from './time.js';
import { getNetWorthBalance, type World } from './world.js';

export interface InsolvencyStatus {
  state: World['insolvency']['state'];
  daysLeft: number | null;
  netWorthPence: number;
  /** Net worth is below zero right now (live, not the last midnight's verdict). */
  owesMoreThanOwnsNow: boolean;
  reasonDebts: boolean;
  reasonWage: boolean;
  reasonWithdrawal: boolean;
}

export function getInsolvencyStatus(world: World): InsolvencyStatus {
  const insolvency = world.insolvency;
  const netWorthPence = getNetWorthBalance(world);
  const today = worldTimeAtTick(world.tick).day;
  return {
    state: insolvency.state,
    daysLeft:
      insolvency.state === 'warned' && insolvency.deadlineDay !== null
        ? Math.max(0, insolvency.deadlineDay - today)
        : null,
    netWorthPence,
    owesMoreThanOwnsNow: netWorthPence < 0,
    reasonDebts: insolvency.reasonDebts,
    reasonWage: insolvency.reasonWage,
    reasonWithdrawal: insolvency.reasonWithdrawal,
  };
}

/** A wage could not be paid today. Called by staff pay. */
export function noteMissedWage(world: World): void {
  world.insolvency.missedWageToday = true;
}

/** A withdrawal was refused today because the bank lacked the cash. */
export function noteMissedWithdrawal(world: World): void {
  world.insolvency.missedWithdrawalToday = true;
}

/**
 * Midnight insolvency assessment. Runs after every other midnight process,
 * including the regulator: a regulator closure on the same midnight stands and
 * administration does not happen. Nothing is checked before the first deposit.
 */
export function processInsolvencyMidnight(world: World): SimEvent[] {
  const insolvency = world.insolvency;
  if (insolvency.state === 'administration') return [];
  const missedWage = insolvency.missedWageToday;
  const missedWithdrawal = insolvency.missedWithdrawalToday;
  insolvency.missedWageToday = false;
  insolvency.missedWithdrawalToday = false;
  if (world.regulator.state === 'closed') return [];
  if (!world.regulator.hasTakenDeposit) return [];

  const day = worldTimeAtTick(world.tick).day;
  const netWorthPence = getNetWorthBalance(world);
  const debts = netWorthPence < 0;
  const insolventTonight = debts || missedWage || missedWithdrawal;
  if (insolventTonight) {
    insolvency.reasonDebts = debts;
    insolvency.reasonWage = missedWage;
    insolvency.reasonWithdrawal = missedWithdrawal;
  }

  if (insolvency.state === 'none') {
    if (!insolventTonight) return [];
    noteBadNews(world, BANK_RUN_RULES.trustCostInsolvencyWarned);
    insolvency.state = 'warned';
    insolvency.deadlineDay = day + INSOLVENCY_WARNING_DAYS;
    insolvency.clearMidnights = 0;
    return [
      {
        type: 'insolvency.warned',
        tick: world.tick,
        day,
        deadlineDay: insolvency.deadlineDay,
        netWorthPence,
        owesMoreThanOwns: debts,
        missedWage,
        missedWithdrawal,
      },
    ];
  }

  insolvency.clearMidnights = insolventTonight ? 0 : insolvency.clearMidnights + 1;
  if (insolvency.clearMidnights >= INSOLVENCY_CLEAR_MIDNIGHTS) {
    insolvency.state = 'none';
    insolvency.deadlineDay = null;
    insolvency.clearMidnights = 0;
    insolvency.reasonDebts = false;
    insolvency.reasonWage = false;
    insolvency.reasonWithdrawal = false;
    return [{ type: 'insolvency.lifted', tick: world.tick, day, netWorthPence }];
  }
  // The same deadline rule as the regulator: administration only falls on a
  // night the bank is still insolvent. A bank clear on the deadline night
  // stays under warning — past the deadline there is no new clock, the next
  // insolvent night is the last — until two clear midnights in a row lift it.
  if (insolventTonight && insolvency.deadlineDay !== null && day >= insolvency.deadlineDay) {
    insolvency.state = 'administration';
    insolvency.deadlineDay = null;
    insolvency.clearMidnights = 0;
    return [{ type: 'insolvency.administration', tick: world.tick, day, netWorthPence }];
  }
  return [];
}
