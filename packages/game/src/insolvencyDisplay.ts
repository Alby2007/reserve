import {
  formatCalendarDate,
  formatMoney,
  toMoney,
  type InsolvencyStatus,
  type StaffQuitEvent,
} from '@reserve/sim';

import { BANK_RUN_NEWS_LINE } from './bankRunDisplay';

export interface InsolvencyCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

export const INSOLVENCY_WAYS_OUT =
  'Ways out: sell equipment, borrow in an emergency, bring cash in, cut costs.';

function missedPaymentText(status: InsolvencyStatus): string | null {
  if (status.reasonWage && status.reasonWithdrawal) {
    return "It couldn't pay wages and a customer's withdrawal today.";
  }
  if (status.reasonWage) return "It couldn't pay wages today.";
  if (status.reasonWithdrawal) return "It couldn't pay a customer's withdrawal today.";
  return null;
}

/** Plain days wording, matching the regulator notice's "N days left". */
function daysText(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

export function insolvencyStatusBarText(status: InsolvencyStatus): string | null {
  if (status.state !== 'warned') return null;
  return `Can't meet debts: ${daysText(status.daysLeft ?? 0)} left`;
}

export function insolvencyWarningCardModel(status: InsolvencyStatus): InsolvencyCardModel {
  const reasons = [
    status.reasonDebts ? 'It owes more than it owns.' : null,
    missedPaymentText(status),
  ].filter((line): line is string => line !== null);
  return {
    title: "Your bank can't meet its debts.",
    paragraphs: [
      reasons.join(' '),
      `If this isn't fixed within ${daysText(status.daysLeft ?? 0)}, the bank will go into administration.`,
      INSOLVENCY_WAYS_OUT,
      BANK_RUN_NEWS_LINE,
    ],
    buttonText: 'Keep going',
  };
}

export function insolvencyLiftedCardModel(): InsolvencyCardModel {
  return {
    title: 'Your bank can meet its debts again.',
    paragraphs: [],
    buttonText: 'Keep going',
  };
}

export function insolvencyEndCardModel(
  day: number,
  netWorthPence: number,
  owedToDepositorsPence: number,
): InsolvencyCardModel {
  return {
    title: 'Your bank has gone into administration.',
    paragraphs: [
      "Administrators have taken over. Customers' deposits will be paid out by the deposit protection scheme.",
      `Administration began on ${formatCalendarDate(day)}. Net worth ${formatMoney(toMoney(netWorthPence))}; owed to depositors ${formatMoney(toMoney(owedToDepositorsPence))}.`,
    ],
    buttonText: '',
  };
}

export function staffQuitMessage(event: StaffQuitEvent): string {
  return `${event.staffName} has quit after ${daysText(event.unpaidDays)} without pay.`;
}
