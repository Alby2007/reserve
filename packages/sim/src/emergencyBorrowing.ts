/**
 * Emergency borrowing from the central bank (lender of last resort). The
 * facility is bank-level like reserves: secured against the loan book, each
 * active loan counting for a share of its outstanding amount by the band it
 * was priced at, priced at a penalty spread over the reserve rate, and never a
 * cheap way to fund lending. The term, review and calls live in
 * emergencyLender.ts. Amounts are integer pence; each share is integer basis
 * points rounded down once per loan.
 */
import {
  EMERGENCY_BORROWING_STEP_PENCE,
  EMERGENCY_SECURITY_SHARE_HIGH_BPS,
  EMERGENCY_SECURITY_SHARE_LOW_BPS,
  EMERGENCY_SECURITY_SHARE_MEDIUM_BPS,
} from './constants.js';
import { formatMoney, toMoney, type Money } from './money.js';
import {
  getEmergencyBorrowingOwed,
  getReservesBalance,
  type ActiveLoan,
  type LoanRisk,
  type World,
} from './world.js';

export const EMERGENCY_REFUSED_INSOLVENT =
  "The central bank won't lend to a bank that can't meet its debts.";
export const EMERGENCY_REFUSED_CALLED = 'Repay what the central bank has called in first.';

const SECURITY_SHARE_BPS: Record<LoanRisk, number> = {
  low: EMERGENCY_SECURITY_SHARE_LOW_BPS,
  medium: EMERGENCY_SECURITY_SHARE_MEDIUM_BPS,
  high: EMERGENCY_SECURITY_SHARE_HIGH_BPS,
};

/** What one active loan counts as security: a share of what is still
 * outstanding, chosen by the band the bank priced it at (never the hidden truth). */
export function loanSecurityValuePence(
  loan: Pick<ActiveLoan, 'outstanding' | 'pricingBand'>,
): Money {
  return toMoney(Math.floor((loan.outstanding * SECURITY_SHARE_BPS[loan.pricingBand]) / 10_000));
}

/** Security value of the loan book. Only active loans count: defaulted and
 * written-off loans have already left the list. */
export function emergencySecurityValuePence(world: World): Money {
  return toMoney(world.loans.reduce((total, loan) => total + loanSecurityValuePence(loan), 0));
}

/**
 * How much can be drawn right now: the security value, minus what is already
 * owed, floored at zero. When the book's security shrinks below the owed
 * amount nothing is forced here; the limit simply reads zero (the lender's
 * review on the due day decides whether to call the shortfall).
 */
export function emergencyBorrowingLimitPence(world: World): Money {
  return toMoney(
    Math.max(0, emergencySecurityValuePence(world) - getEmergencyBorrowingOwed(world)),
  );
}

/** Validation for reserves.borrow; mirrors the command checks exactly. */
export function emergencyBorrowRejection(world: World, amountPence: number): string | null {
  if (!Number.isSafeInteger(amountPence) || amountPence <= 0) {
    return 'borrow amount must be a positive integer number of pence';
  }
  if (world.insolvency.state === 'warned') return EMERGENCY_REFUSED_INSOLVENT;
  if (world.emergencyLender.call !== null) return EMERGENCY_REFUSED_CALLED;
  if (amountPence % EMERGENCY_BORROWING_STEP_PENCE !== 0) {
    return `borrow amount must be a multiple of ${formatMoney(toMoney(EMERGENCY_BORROWING_STEP_PENCE))}`;
  }
  const limit = emergencyBorrowingLimitPence(world);
  if (amountPence > limit) {
    return `borrow amount is above the current limit of ${formatMoney(limit)}`;
  }
  return null;
}

/** Validation for reserves.repay; mirrors the command checks exactly. */
export function emergencyRepayRejection(world: World, amountPence: number): string | null {
  if (!Number.isSafeInteger(amountPence) || amountPence <= 0) {
    return 'repay amount must be a positive integer number of pence';
  }
  const owed = getEmergencyBorrowingOwed(world);
  if (amountPence > owed) {
    return `repay amount is above the ${formatMoney(owed)} owed`;
  }
  const reserves = getReservesBalance(world);
  if (amountPence > reserves) {
    return `repay amount is above the ${formatMoney(reserves)} in reserves`;
  }
  return null;
}
