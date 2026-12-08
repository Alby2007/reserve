/**
 * Emergency borrowing from the central bank (lender of last resort). The
 * facility is bank-level like reserves: secured against the loan book at a
 * 50 percent advance rate, priced at a penalty spread over the reserve rate,
 * and never a cheap way to fund lending. Amounts are integer pence; the
 * advance-rate arithmetic is integer basis points rounded down once.
 */
import {
  EMERGENCY_BORROWING_HAIRCUT_BPS,
  EMERGENCY_BORROWING_STEP_PENCE,
} from './constants.js';
import { formatMoney, toMoney, type Money } from './money.js';
import { getTotalOutstandingLoans } from './loans.js';
import { getEmergencyBorrowingOwed, getReservesBalance, type World } from './world.js';

/**
 * How much can be drawn right now: half of total outstanding loan principal
 * (sum of active loans' outstanding), minus what is already owed, floored at
 * zero. When the loan book shrinks below twice the owed amount nothing is
 * forced; the limit simply reads zero until repayments catch up.
 */
export function emergencyBorrowingLimitPence(world: World): Money {
  const outstanding = getTotalOutstandingLoans(world);
  const advance = Math.floor((outstanding * EMERGENCY_BORROWING_HAIRCUT_BPS) / 10_000);
  return toMoney(Math.max(0, advance - getEmergencyBorrowingOwed(world)));
}

/** Validation for reserves.borrow; mirrors the command checks exactly. */
export function emergencyBorrowRejection(world: World, amountPence: number): string | null {
  if (!Number.isSafeInteger(amountPence) || amountPence <= 0) {
    return 'borrow amount must be a positive integer number of pence';
  }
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
