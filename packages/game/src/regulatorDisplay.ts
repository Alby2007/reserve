import { BANK_RUN_NEWS_LINE } from './bankRunDisplay';
import {
  formatCalendarDate,
  formatMoney,
  toMoney,
  TRANSIT_FEE_PENCE,
  type Money,
  type RegulatorStatus,
} from '@reserve/sim';

export const REGULATOR_THIN_WARNING_MESSAGE = 'Regulator warning: your cushion is thin.';
export const REGULATOR_FAILING_NOW_LINE = 'Below the minimum. The regulator checks at midnight.';
export const REGULATOR_FAILING_NOW_HEADER = 'Below minimum';

export function regulatorStateLabel(status: RegulatorStatus): string {
  if (status.state === 'under-notice') return 'Under notice';
  return `${status.state[0]?.toUpperCase() ?? ''}${status.state.slice(1)}`;
}

function midnightWord(count: number): string {
  return count === 1 ? 'midnight' : 'midnights';
}

function neededLine(
  ownNeededPence: Money,
  lendingReductionPence: Money,
  targetText: string | null = null,
): string | null {
  if (ownNeededPence === 0) return null;
  const target = targetText === null ? '.' : ` ${targetText}.`;
  return `Needs ${formatMoney(ownNeededPence)} more of your money${
    lendingReductionPence > 0 ? `, or ${formatMoney(lendingReductionPence)} less out on loan` : ''
  }${target}`;
}

/** Guidance inside the Regulator section, based on the latest midnight state and today's figures. */
export function regulatorGuidanceLine(status: RegulatorStatus): string | null {
  if (status.state === 'under-notice') {
    if (status.ownMoneyNeededForMinimumPence === 0) {
      const count = status.clearMidnightsNeeded;
      if (count !== null && count > 0) {
        return `You're above the minimum. Hold it for ${count} more ${midnightWord(count)}.`;
      }
      return 'You are above the minimum. The regulator checks at midnight.';
    }
    return neededLine(status.ownMoneyNeededForMinimumPence, status.lendingReductionForMinimumPence);
  }
  if (regulatorFailingNowLine(status) !== null) {
    return neededLine(
      status.ownMoneyNeededForMinimumPence,
      status.lendingReductionForMinimumPence,
      'to get above the minimum',
    );
  }
  if (status.state === 'thin') {
    const healthy = neededLine(
      status.ownMoneyNeededForHealthyPence,
      status.lendingReductionForHealthyPence,
      'to be rated healthy',
    );
    return healthy === null
      ? null
      : `${healthy} Below the minimum, the regulator puts the bank under notice.`;
  }
  return null;
}

/** Intraday warning shown only after the first deposit has activated the midnight check. */
export function regulatorFailingNowLine(status: RegulatorStatus): string | null {
  if (
    (status.state === 'healthy' || status.state === 'thin') &&
    status.hasTakenDeposit &&
    status.belowMinimumNow
  ) {
    return REGULATOR_FAILING_NOW_LINE;
  }
  return null;
}

function joinActions(actions: readonly string[]): string {
  if (actions.length <= 1) return actions[0] ?? '';
  return `${actions.slice(0, -1).join(', ')}, or ${actions[actions.length - 1]}`;
}

export interface RegulatorCardModel {
  title: string;
  paragraphs: string[];
  buttonText: string;
}

export interface LoanWriteOffSummary {
  count: number;
  totalWrittenOffPence: Money;
}

/** The closed-bank card's opening line: the date the regulator shut the bank,
 * then the position it was judged on. */
export function regulatorEndLine(
  day: number,
  ownMoneyPence: Money,
  amountLentPence: Money,
): string {
  return `Closed on ${formatCalendarDate(day)}. Your money ${formatMoney(ownMoneyPence)}; lent out ${formatMoney(amountLentPence)}.`;
}

export function loanWriteOffLine(writeOff: LoanWriteOffSummary): string {
  return `${writeOff.count === 1 ? 'A loan has' : 'Loans have'} gone bad: ${formatMoney(writeOff.totalWrittenOffPence)} written off. It came out of your money. Some may be recovered later.`;
}

export function loanWriteOffCardModel(writeOff: LoanWriteOffSummary): RegulatorCardModel {
  return {
    title: writeOff.count === 1 ? 'A loan has gone bad' : 'Loans have gone bad',
    paragraphs: [
      `${formatMoney(writeOff.totalWrittenOffPence)} was written off. It came out of your money. Some may be recovered later.`,
    ],
    buttonText: 'Keep going',
  };
}

/** Cause-specific wording for the notice-served interruption. */
export function regulatorNoticeCardModel(
  status: RegulatorStatus,
  spareCashPence: Money,
  cashRuleEnabled = false,
  writeOff: LoanWriteOffSummary | null = null,
  repeat = false,
): RegulatorCardModel {
  const reason =
    status.ownMoneyPence < 0
      ? 'The regulator is worried that your money is below zero.'
      : 'The regulator is worried that too little of your money is behind your loans.';
  const actions = [
    ...(status.amountLentPence > 0
      ? [
          'stop new lending (Personal loans in Services) and let repayments bring the loan book down',
        ]
      : []),
    'cut staff',
    'sell what you do not need',
    'earn more from rates and fees',
  ];
  const reserveSentence =
    !cashRuleEnabled && spareCashPence >= 500_000
      ? ` If there is spare cash in the vault, sending it to the reserve account costs a ${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee, but the cash then earns interest.`
      : '';
  return {
    title: 'Regulator notice',
    paragraphs: [
      `${reason} You have ${status.daysLeft ?? 0} days to repair it.${
        repeat ? ' The last notice was lifted recently, so there is less time.' : ''
      }`,
      `You can ${joinActions(actions)}. Any of these may help; none is guaranteed to be enough.${reserveSentence}`,
      ...(writeOff === null ? [] : [loanWriteOffLine(writeOff)]),
      BANK_RUN_NEWS_LINE,
    ],
    buttonText: 'Keep going',
  };
}

/** Cause-independent lifted card; the follow-up sentence names a still-thin cushion. */
export function regulatorLiftedCardModel(
  status: RegulatorStatus,
  writeOff: LoanWriteOffSummary | null = null,
): RegulatorCardModel {
  return {
    title: 'Regulator notice lifted',
    paragraphs: [
      `The regulator has lifted the notice. If the bank slips again soon, there will be less time to fix it.${
        status.state === 'thin'
          ? ' Your cushion is still thin.'
          : ' Your money is back above the healthy level.'
      }`,
      ...(writeOff === null ? [] : [loanWriteOffLine(writeOff)]),
    ],
    buttonText: 'Keep going',
  };
}

export interface RegulatorHudView {
  failingNowLine: string | null;
  guidanceLine: string | null;
  modeLabel: string | null;
  cushionText: string | null;
}

/** What the HUD shows about the regulator. A free run shows plain figures and no regulator wording. */
export function regulatorHudView(
  regulatorEnabled: boolean,
  status: RegulatorStatus,
): RegulatorHudView {
  if (regulatorEnabled) {
    return {
      failingNowLine: regulatorFailingNowLine(status),
      guidanceLine: regulatorGuidanceLine(status),
      modeLabel: null,
      cushionText: null,
    };
  }
  return {
    failingNowLine: null,
    guidanceLine: null,
    modeLabel: FREE_RUN_LABEL,
    cushionText: cushionNoRegulatorText(status.ownMoneyPence, status.amountLentPence),
  };
}

export const FREE_RUN_LABEL = 'Free run';
export const CUSHION_NO_REGULATOR_LABEL = 'Cushion (no regulator)';

/** Plain information for a free-run bank: own money as a share of what is lent out. */
export function cushionNoRegulatorText(ownMoneyPence: number, amountLentPence: number): string {
  if (amountLentPence <= 0) return 'Nothing lent out';
  if (ownMoneyPence < 0) return 'Below zero';
  return `${((ownMoneyPence * 100) / amountLentPence).toFixed(1)}% of lent out`;
}
