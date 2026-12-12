import {
  REGULATOR_CLEAR_MIDNIGHTS,
  REGULATOR_HEALTHY_CUSHION_BPS,
  REGULATOR_NOTICE_CUSHION_BPS,
  REGULATOR_NOTICE_DAYS,
  REGULATOR_REPEAT_NOTICE_DAYS,
  REGULATOR_REPEAT_NOTICE_WINDOW_DAYS,
} from './constants.js';
import { BANK_RUN_RULES } from './constants.js';
import type { SimEvent } from './events.js';
import { noteBadNews } from './trust.js';
import { toMoney, type Money } from './money.js';
import { worldTimeAtTick } from './time.js';
import { getTotalOutstandingLoans } from './loans.js';
import { getYourMoneyBalance, type World } from './world.js';

export interface RegulatorStatus {
  state: World['regulator']['state'];
  daysLeft: number | null;
  ownMoneyPence: Money;
  amountLentPence: Money;
  /** Extra own money needed to reach the 5% regulatory minimum. */
  ownMoneyNeededForMinimumPence: Money;
  /** Lending reduction that would reach the 5% minimum; zero while own money is negative. */
  lendingReductionForMinimumPence: Money;
  /** Extra own money needed to return to the 8% healthy cushion. */
  ownMoneyNeededForHealthyPence: Money;
  /** Lending reduction that would return to the 8% cushion; zero while own money is negative. */
  lendingReductionForHealthyPence: Money;
  /** Clear midnights still needed to lift the current notice; null outside notice. */
  clearMidnightsNeeded: number | null;
  /** Whether the first-deposit latch means the midnight check now applies. */
  hasTakenDeposit: boolean;
  /** Whether today's figures would fail the 5%/non-negative minimum if midnight fell now. */
  belowMinimumNow: boolean;
}

function ratioAtLeast(ownMoneyPence: number, amountLentPence: number, cushionBps: number): boolean {
  if (amountLentPence === 0) return ownMoneyPence >= 0;
  return BigInt(ownMoneyPence) * 10_000n >= BigInt(amountLentPence) * BigInt(cushionBps);
}

function requiredOwnMoney(amountLentPence: number, cushionBps: number): Money {
  return toMoney(Number((BigInt(amountLentPence) * BigInt(cushionBps) + 9_999n) / 10_000n));
}

function ownMoneyNeeded(ownMoneyPence: number, amountLentPence: number, cushionBps: number): Money {
  return toMoney(Math.max(0, requiredOwnMoney(amountLentPence, cushionBps) - ownMoneyPence));
}

function lendingReductionNeeded(
  ownMoneyPence: number,
  amountLentPence: number,
  cushionBps: number,
): Money {
  if (ownMoneyPence < 0) return toMoney(0);
  const maximumLent = Number((BigInt(ownMoneyPence) * 10_000n) / BigInt(cushionBps));
  return toMoney(Math.max(0, amountLentPence - maximumLent));
}

export function getRegulatorStatus(world: World): RegulatorStatus {
  const ownMoneyPence = getYourMoneyBalance(world);
  const amountLentPence = getTotalOutstandingLoans(world);
  const today = worldTimeAtTick(world.tick).day;
  const deadlineDay = world.regulator.deadlineDay;
  const belowMinimumNow =
    world.regulator.hasTakenDeposit &&
    !(
      ownMoneyPence >= 0 &&
      ratioAtLeast(ownMoneyPence, amountLentPence, REGULATOR_NOTICE_CUSHION_BPS)
    );
  return {
    state: world.regulator.state,
    daysLeft:
      world.regulator.state === 'under-notice' && deadlineDay !== null
        ? Math.max(0, deadlineDay - today)
        : null,
    ownMoneyPence,
    amountLentPence,
    ownMoneyNeededForMinimumPence: ownMoneyNeeded(
      ownMoneyPence,
      amountLentPence,
      REGULATOR_NOTICE_CUSHION_BPS,
    ),
    lendingReductionForMinimumPence: lendingReductionNeeded(
      ownMoneyPence,
      amountLentPence,
      REGULATOR_NOTICE_CUSHION_BPS,
    ),
    ownMoneyNeededForHealthyPence: ownMoneyNeeded(
      ownMoneyPence,
      amountLentPence,
      REGULATOR_HEALTHY_CUSHION_BPS,
    ),
    lendingReductionForHealthyPence: lendingReductionNeeded(
      ownMoneyPence,
      amountLentPence,
      REGULATOR_HEALTHY_CUSHION_BPS,
    ),
    clearMidnightsNeeded:
      world.regulator.state === 'under-notice'
        ? Math.max(0, REGULATOR_CLEAR_MIDNIGHTS - world.regulator.clearMidnights)
        : null,
    hasTakenDeposit: world.regulator.hasTakenDeposit,
    belowMinimumNow,
  };
}

/** Latch the first customer deposit. Called only from completed deposit service. */
export function noteRegulatorDeposit(world: World): void {
  world.regulator.hasTakenDeposit = true;
}

/**
 * Midnight regulator assessment. This runs only after every other midnight
 * process in step(), so same-night interest, fees, collections, write-offs and
 * recoveries are already reflected in the ledger.
 */
export function processRegulatorMidnight(world: World): SimEvent[] {
  if (!world.regulatorEnabled) return [];
  if (world.regulator.state === 'closed') return [];
  if (!world.regulator.hasTakenDeposit) return [];

  const events: SimEvent[] = [];
  const day = worldTimeAtTick(world.tick).day;
  const ownMoneyPence = getYourMoneyBalance(world);
  const amountLentPence = getTotalOutstandingLoans(world);
  const clear =
    ownMoneyPence >= 0 &&
    ratioAtLeast(ownMoneyPence, amountLentPence, REGULATOR_NOTICE_CUSHION_BPS);
  const healthy =
    ownMoneyPence >= 0 &&
    ratioAtLeast(ownMoneyPence, amountLentPence, REGULATOR_HEALTHY_CUSHION_BPS);

  if (world.regulator.state === 'under-notice') {
    world.regulator.clearMidnights = clear ? world.regulator.clearMidnights + 1 : 0;
    const deadlineDay = world.regulator.deadlineDay ?? day;
    if (!clear && day >= deadlineDay) {
      world.regulator.state = 'closed';
      world.regulator.deadlineDay = null;
      world.regulator.clearMidnights = 0;
      events.push({
        type: 'regulator.closed',
        tick: world.tick,
        day,
        ownMoneyPence,
        amountLentPence,
      });
      return events;
    }
    if (world.regulator.clearMidnights >= REGULATOR_CLEAR_MIDNIGHTS) {
      world.regulator.state = healthy ? 'healthy' : 'thin';
      world.regulator.deadlineDay = null;
      world.regulator.clearMidnights = 0;
      world.regulator.lastLiftedDay = day;
      events.push({
        type: 'regulator.notice-lifted',
        tick: world.tick,
        day,
        ownMoneyPence,
        amountLentPence,
      });
      if (world.regulator.state === 'thin') {
        events.push({
          type: 'regulator.warned',
          tick: world.tick,
          day,
          ownMoneyPence,
          amountLentPence,
        });
      }
    }
    return events;
  }

  world.regulator.clearMidnights = 0;
  if (!clear) {
    world.regulator.state = 'under-notice';
    const repeat =
      world.regulator.lastLiftedDay !== null &&
      day - world.regulator.lastLiftedDay <= REGULATOR_REPEAT_NOTICE_WINDOW_DAYS;
    world.regulator.deadlineDay =
      day + (repeat ? REGULATOR_REPEAT_NOTICE_DAYS : REGULATOR_NOTICE_DAYS);
    noteBadNews(world, BANK_RUN_RULES.trustCostNoticeServed);
    events.push({
      type: 'regulator.notice-served',
      tick: world.tick,
      day,
      deadlineDay: world.regulator.deadlineDay,
      repeat,
      ownMoneyPence,
      amountLentPence,
    });
    return events;
  }

  if (!healthy) {
    if (world.regulator.state !== 'thin') {
      events.push({
        type: 'regulator.warned',
        tick: world.tick,
        day,
        ownMoneyPence,
        amountLentPence,
      });
    }
    world.regulator.state = 'thin';
    return events;
  }

  world.regulator.state = 'healthy';
  return events;
}
