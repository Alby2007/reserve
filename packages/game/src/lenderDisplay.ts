import { BANK_RUN_NEWS_LINE } from './bankRunDisplay';
import {
  EMERGENCY_CALL_DAYS,
  EMERGENCY_LOAN_TERM_DAYS,
  formatMoney,
  toMoney,
  type EmergencyLenderStatus,
  type LenderCalledEvent,
  type LenderLoansTakenEvent,
} from '@reserve/sim';

export interface LenderCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

/** Plain days wording, matching the regulator and insolvency cards. */
function daysText(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export const LENDER_SAFER_LOANS_LINE =
  'The central bank counts safer loans for more when deciding how much it will lend.';

/** Panel lines under the emergency borrowing figures: due day and security value. */
export function lenderPanelLines(status: EmergencyLenderStatus, owedPence: number): string[] {
  const lines: string[] = [];
  if (status.call !== null) {
    lines.push(
      `Called: ${formatMoney(status.call.amountPence)} due back within ${daysText(status.call.daysLeft)}.`,
    );
  } else if (owedPence > 0 && status.daysToDue !== null) {
    lines.push(`Due back in ${daysText(status.daysToDue)}.`);
  }
  lines.push(`Security value ${formatMoney(status.securityValuePence)}.`);
  lines.push(LENDER_SAFER_LOANS_LINE);
  return lines;
}

export function lenderStatusBarText(status: EmergencyLenderStatus): string | null {
  if (status.call === null) return null;
  return `Central bank call: ${daysText(status.call.daysLeft)} left`;
}

export function lenderRolledOverMessage(): string {
  return `The central bank has rolled over your emergency loan for another ${EMERGENCY_LOAN_TERM_DAYS} days.`;
}

export function lenderCallMetMessage(): string {
  return 'The central bank call has been met.';
}

export function lenderCalledCardModel(call: LenderCalledEvent): LenderCardModel {
  const reason =
    call.reason === 'insolvent'
      ? "Your bank can't meet its debts."
      : 'Your loans no longer cover what you owe.';
  return {
    title: `The central bank wants ${formatMoney(toMoney(call.amountPence))} back within ${daysText(EMERGENCY_CALL_DAYS)}.`,
    paragraphs: [
      reason,
      'If it is not repaid, the central bank will take some of your loans to cover it.',
      BANK_RUN_NEWS_LINE,
    ],
    buttonText: 'Keep going',
  };
}

export function lenderLoansTakenCardModel(taken: LenderLoansTakenEvent): LenderCardModel {
  const paragraphs = [
    `Debt cleared: ${formatMoney(taken.clearedPence)}. Your bank lost ${formatMoney(taken.lostPence)} on the loans.`,
    BANK_RUN_NEWS_LINE,
  ];
  if (taken.stillUnpaidPence > 0) {
    paragraphs.push(`${formatMoney(taken.stillUnpaidPence)} of the call is still owed.`);
  }
  return {
    title:
      taken.loansTaken === 0
        ? 'The central bank has no loans left to take.'
        : `The central bank has taken ${taken.loansTaken} of your ${taken.loansTaken === 1 ? 'loan' : 'loans'} to cover what you owed.`,
    paragraphs,
    buttonText: 'Keep going',
  };
}
