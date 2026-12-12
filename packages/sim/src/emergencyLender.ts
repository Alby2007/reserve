/**
 * The central bank as a lender of last resort that lends for a term. The first
 * draw of an episode sets a due day; on the due day, after the regulator and
 * the insolvency check, the lender reviews: it rolls a solvent, covered loan
 * over, calls the shortfall of a solvent but uncovered one, and calls
 * everything from an insolvent bank. A call gives the bank a few days to
 * repay; if it is not met the lender takes active loans, lowest band first and
 * then oldest first, to cover what is unpaid. Security values and the
 * borrowing limit live in emergencyBorrowing.ts.
 */
import { EMERGENCY_CALL_DAYS, EMERGENCY_LOAN_TERM_DAYS } from './constants.js';
import { emergencySecurityValuePence, loanSecurityValuePence } from './emergencyBorrowing.js';
import { BANK_RUN_RULES } from './constants.js';
import type { SimEvent } from './events.js';
import { noteBadNews } from './trust.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { worldTimeAtTick } from './time.js';
import {
  getEmergencyBorrowingOwed,
  getNetWorthBalance,
  type ActiveLoan,
  type EmergencyCallReason,
  type LoanRisk,
  type World,
} from './world.js';

export interface EmergencyLenderStatus {
  dueDay: number | null;
  daysToDue: number | null;
  call: {
    amountPence: Money;
    deadlineDay: number;
    daysLeft: number;
    reason: EmergencyCallReason;
  } | null;
  securityValuePence: Money;
}

export function getEmergencyLenderStatus(world: World): EmergencyLenderStatus {
  const today = worldTimeAtTick(world.tick).day;
  const { dueDay, call } = world.emergencyLender;
  return {
    dueDay,
    daysToDue: dueDay === null ? null : Math.max(0, dueDay - today),
    call:
      call === null
        ? null
        : {
            amountPence: call.amountPence,
            deadlineDay: call.deadlineDay,
            daysLeft: Math.max(0, call.deadlineDay - today),
            reason: call.reason,
          },
    securityValuePence: emergencySecurityValuePence(world),
  };
}

/** Called after a draw has posted: the first draw of an episode sets the due day. */
export function noteEmergencyDraw(world: World, owedBefore: Money): void {
  if (owedBefore === 0) {
    world.emergencyLender.dueDay = worldTimeAtTick(world.tick).day + EMERGENCY_LOAN_TERM_DAYS;
  }
}

/**
 * Called after a repayment has posted. Repaying everything ends the episode.
 * A repayment reduces the open call; meeting it rolls over whatever is left.
 */
export function noteEmergencyRepayment(world: World, amountPence: Money): SimEvent[] {
  const lender = world.emergencyLender;
  const owed = getEmergencyBorrowingOwed(world);
  const day = worldTimeAtTick(world.tick).day;
  if (owed === 0) {
    const wasCalled = lender.call !== null;
    lender.dueDay = null;
    lender.call = null;
    return wasCalled
      ? [{ type: 'lender.call-met', tick: world.tick, day, owedPence: owed, dueDay: null }]
      : [];
  }
  if (lender.call === null) return [];
  lender.call.amountPence = toMoney(Math.max(0, lender.call.amountPence - amountPence));
  if (lender.call.amountPence > 0) return [];
  lender.call = null;
  lender.dueDay = day + EMERGENCY_LOAN_TERM_DAYS;
  return [
    { type: 'lender.call-met', tick: world.tick, day, owedPence: owed, dueDay: lender.dueDay },
  ];
}

const BAND_ORDER: Record<LoanRisk, number> = { low: 0, medium: 1, high: 2 };

/** Lowest band first, then oldest first (approval day, then list order). */
function loansInTakingOrder(world: World): ActiveLoan[] {
  return world.loans
    .map((loan, index) => ({ loan, index }))
    .sort(
      (a, b) =>
        BAND_ORDER[a.loan.pricingBand] - BAND_ORDER[b.loan.pricingBand] ||
        a.loan.approvedDay - b.loan.approvedDay ||
        a.index - b.index,
    )
    .map((entry) => entry.loan);
}

function takeLoans(world: World, day: number): SimEvent[] {
  const lender = world.emergencyLender;
  let remaining: number = lender.call?.amountPence ?? 0;
  let loansTaken = 0;
  let cleared = 0;
  let lost = 0;
  let surplus = 0;
  for (const loan of loansInTakingOrder(world)) {
    if (remaining <= 0) break;
    const value = loanSecurityValuePence(loan);
    const applied = Math.min(value, remaining);
    const extra = value - applied;
    const loss = loan.outstanding - value;
    postTransaction(world.ledger, world.tick, `Central bank took loan ${loan.id}`, [
      { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: toMoney(applied) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(extra) },
      { accountId: ACCOUNT_IDS.loansSeized, amount: toMoney(loss) },
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(0 - loan.outstanding) },
    ]);
    world.loans = world.loans.filter((candidate) => candidate.id !== loan.id);
    remaining -= applied;
    cleared += applied;
    surplus += extra;
    lost += loss;
    loansTaken += 1;
  }
  lender.call = null;
  const owed = getEmergencyBorrowingOwed(world);
  lender.dueDay = owed === 0 ? null : day + EMERGENCY_LOAN_TERM_DAYS;
  if (loansTaken > 0) noteBadNews(world, BANK_RUN_RULES.trustCostLoansTaken);
  return [
    {
      type: 'lender.loans-taken',
      tick: world.tick,
      day,
      loansTaken,
      clearedPence: toMoney(cleared),
      lostPence: toMoney(lost),
      surplusPence: toMoney(surplus),
      owedPence: owed,
      stillUnpaidPence: toMoney(remaining),
      dueDay: lender.dueDay,
    },
  ];
}

/**
 * Midnight work for the lender: an unmet call at its deadline has loans taken;
 * otherwise a loan on its due day is reviewed. Runs after the regulator and the
 * insolvency check, and not at all once the bank has ended.
 */
export function processEmergencyLenderMidnight(world: World): SimEvent[] {
  if (world.regulator.state === 'closed' || world.insolvency.state === 'administration') return [];
  const lender = world.emergencyLender;
  const day = worldTimeAtTick(world.tick).day;
  const owed = getEmergencyBorrowingOwed(world);
  if (owed === 0) {
    lender.dueDay = null;
    lender.call = null;
    return [];
  }
  if (lender.call !== null) {
    return day >= lender.call.deadlineDay ? takeLoans(world, day) : [];
  }
  if (lender.dueDay === null || day < lender.dueDay) return [];

  const security = emergencySecurityValuePence(world);
  const insolvent = world.insolvency.state === 'warned' || getNetWorthBalance(world) < 0;
  if (!insolvent && security >= owed) {
    lender.dueDay = day + EMERGENCY_LOAN_TERM_DAYS;
    return [
      { type: 'lender.rolled-over', tick: world.tick, day, owedPence: owed, dueDay: lender.dueDay },
    ];
  }
  const reason: EmergencyCallReason = insolvent ? 'insolvent' : 'shortfall';
  const amountPence = insolvent ? owed : toMoney(owed - security);
  lender.call = { amountPence, deadlineDay: day + EMERGENCY_CALL_DAYS, reason };
  lender.dueDay = null;
  noteBadNews(world, BANK_RUN_RULES.trustCostLenderCalled);
  return [
    {
      type: 'lender.called',
      tick: world.tick,
      day,
      amountPence,
      deadlineDay: lender.call.deadlineDay,
      reason,
    },
  ];
}
