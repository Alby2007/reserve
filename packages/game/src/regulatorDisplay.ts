import {
  formatMoney,
  toMoney,
  TRANSIT_FEE_PENCE,
  type Money,
  type RegulatorStatus,
} from '@reserve/sim';

export const REGULATOR_THIN_WARNING_MESSAGE = 'Regulator warning: your cushion is thin.';
export const REGULATOR_FAILING_NOW_LINE = 'Below the minimum. The regulator checks at midnight.';

export function regulatorStateLabel(status: RegulatorStatus): string {
  if (status.state === 'under-notice') return 'Under notice';
  return `${status.state[0]?.toUpperCase() ?? ''}${status.state.slice(1)}`;
}

function midnightWord(count: number): string {
  return count === 1 ? 'midnight' : 'midnights';
}

function neededLine(ownNeededPence: Money, lendingReductionPence: Money): string | null {
  if (ownNeededPence === 0) return null;
  return `Needs ${formatMoney(ownNeededPence)} more of your money${
    lendingReductionPence > 0 ? `, or ${formatMoney(lendingReductionPence)} less out on loan.` : '.'
  }`;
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
  if (status.state === 'thin') {
    return neededLine(status.ownMoneyNeededForHealthyPence, status.lendingReductionForHealthyPence);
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

/** Cause-specific wording for the notice-served interruption. */
export function regulatorNoticeCardModel(
  status: RegulatorStatus,
  vaultCashPence: number,
): RegulatorCardModel {
  const reason =
    status.ownMoneyPence < 0
      ? 'The regulator is worried that your money is below zero.'
      : 'The regulator is worried that too little of your money is behind your loans.';
  const actions = [
    ...(status.amountLentPence > 0 ? ['stop new lending or reduce what is out on loan'] : []),
    'cut staff',
    'sell what you do not need',
    'earn more from rates and fees',
  ];
  const reserveSentence =
    vaultCashPence >= 500_000
      ? ` If there is spare cash in the vault, sending it to the reserve account costs a ${formatMoney(toMoney(TRANSIT_FEE_PENCE))} collection fee, but the cash then earns interest.`
      : '';
  return {
    title: 'Regulator notice',
    paragraphs: [
      `${reason} You have ${status.daysLeft ?? 0} days to repair it.`,
      `You can ${joinActions(actions)}. Any of these may help; none is guaranteed to be enough.${reserveSentence}`,
    ],
    buttonText: 'Keep going',
  };
}

/** Cause-independent lifted card; the follow-up sentence names a still-thin cushion. */
export function regulatorLiftedCardModel(status: RegulatorStatus): RegulatorCardModel {
  return {
    title: 'Regulator notice lifted',
    paragraphs: [
      `The regulator has lifted the notice.${
        status.state === 'thin'
          ? ' Your cushion is still thin.'
          : ' Your money is back above the healthy level.'
      }`,
    ],
    buttonText: 'Keep going',
  };
}
