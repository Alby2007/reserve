import {
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  TRANSIT_FEE_PENCE,
  type ActiveLoan,
  type LocalEconomyCondition,
  type LoanRisk,
} from '@reserve/sim';

import type {
  EconomyDailyLine,
  EconomyPlotId,
  EconomyServiceSummary,
  StaffMeasurementRatings,
  StyleConfig,
  BaseStyleName,
  Strictness,
} from './economyShared.ts';
import { BASE_STYLES } from './economyShared.ts';

export const COHORT_FIRST_DAY = 8;
export const COHORT_LAST_DAY = 28;
export const COHORT_MAX_DAY = 160;
export const FIXED_STYLE_HORIZON_DAYS = 56;
export const ADAPTIVE_STYLE_HORIZON_DAYS = 112;
export const DEFAULT_COHORT_SEEDS = 20;
export const DEFAULT_STYLE_SEEDS = 30;
export const LOAN_RATES_BPS = [500, 600, 700, 800] as const;
export const STRICTNESS_LEVELS = ['loose', 'normal', 'strict'] as const;

export type AdaptiveStyleName = 'adaptive-strictness' | 'deposit-aware' | 'risk-priced';
export type LoanBookStyleName = BaseStyleName | AdaptiveStyleName;
export type StrictnessLevel = (typeof STRICTNESS_LEVELS)[number];
export type LoanRateGridBps = (typeof LOAN_RATES_BPS)[number];

export interface CohortTask {
  kind: 'cohort';
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  strictness: StrictnessLevel;
  loanRateBps: LoanRateGridBps;
}

export interface StyleTask {
  kind: 'style';
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  styleName: LoanBookStyleName;
  horizonDays: number;
  /** Optional homogeneous staff-quality measurement profile. */
  staffRatings?: StaffMeasurementRatings | undefined;
}

export type LoanBookTask = CohortTask | StyleTask;

export interface BalanceDailyLine extends EconomyDailyLine {
  defaults: number;
  hudMoney: number;
  activeLoans: number;
  deposits: number;
  savingsDeposits: number;
  currentDeposits: number;
  vaultCash: number;
  reserves: number;
  loansOutstanding: number;
  customerArrived: number;
  customerServed: number;
  customerGaveUp: number;
  customerTurnedAway: number;
  customerUnservedAtClosing: number;
  customerWaitMinutes: number;
  loanArrived: number;
  loanInterviewed: number;
  loanTurnedAway: number;
  loanGaveUp: number;
  loanUnservedAtClosing: number;
  approved: number;
  declinedRisk: number;
  declinedReserves: number;
  declinedTerms: number;
  amountLent: number;
  savingsRateBps: number;
  loanRateBps: number;
  strictness: Strictness;
  inMarketBorrowers: number;
}

export interface CohortVolume {
  arrived: number;
  interviewed: number;
  turnedAway: number;
  gaveUp: number;
  unservedAtClosing: number;
  approved: number;
  declinedRisk: number;
  declinedReserves: number;
  declinedTerms: number;
  amountLent: number;
}

export type CohortLoanOutcome = 'active' | 'repaid' | 'defaulted';

export interface CohortLoanRecord {
  id: string;
  amount: number;
  termDays: number;
  assessment: LoanRisk;
  pricingBand: LoanRisk;
  rateBps: number;
  approvedDay: number;
  hiddenStressValue: number;
  hiddenTroubleDayOfTerm: number;
  hiddenBaseDefaultChance: number;
  hiddenRecoveryMeans: number;
  hiddenRecoveryNoise: number;
  hiddenRecoveryDelayDays: number;
  interestReceived: number;
  principalRepaid: number;
  amountWrittenOff: number;
  recoveryDueDay: number | null;
  recoveryPostedDay: number | null;
  amountRecovered: number;
  recoveryEconomyCondition: LocalEconomyCondition | null;
  recoveryResolved: boolean;
  paymentCount: number;
  outcome: CohortLoanOutcome;
  outcomeDay: number | null;
  outcomeDayOfTerm: number | null;
}

export interface CohortRunResult {
  kind: 'cohort';
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  strictness: StrictnessLevel;
  loanRateBps: LoanRateGridBps;
  ticks: number;
  completedDay: number;
  cohort: CohortLoanRecord[];
  volume: CohortVolume;
  daily: BalanceDailyLine[];
}

export interface SettingChange {
  day: number;
  setting: 'strictness' | 'savings rate' | 'loan rate';
  from: string;
  to: string;
}

export interface StyleRunResult {
  kind: 'style';
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  styleName: LoanBookStyleName;
  horizonDays: number;
  ticks: number;
  initialYourMoney: number;
  finalYourMoney: number;
  netWorthByDay: Record<number, number>;
  daily: BalanceDailyLine[];
  service: EconomyServiceSummary;
  settingChanges: SettingChange[];
  staffRatings?: StaffMeasurementRatings | undefined;
  loanOutcomeCounts: {
    made: number;
    active: number;
    repaid: number;
    defaulted: number;
  };
  loanOutcomeCountsByDay: Record<
    number,
    {
      made: number;
      active: number;
      repaid: number;
      defaulted: number;
    }
  >;
}

export type LoanBookRunResult = CohortRunResult | StyleRunResult;

export interface CohortSeedSummary {
  loansApproved: number;
  totalLent: number;
  meanTermDays: number | null;
  defaultsByCount: number;
  defaultRateByCount: number | null;
  amountWrittenOff: number;
  defaultRateByAmount: number | null;
  interestReceived: number;
  interestPer100: number | null;
  lossPer100: number | null;
  amountRecovered: number;
  recoveryPer100: number | null;
  netLossPer100: number | null;
  netBeforeRecoveriesPer100: number | null;
  netPer100: number | null;
}

export const COHORT_CASH_STYLE: StyleConfig = {
  ...BASE_STYLES.balanced,
  savingsRateBps: 200,
};

export const RISK_PRICED_INITIAL_STYLE: StyleConfig = {
  ...BASE_STYLES.balanced,
  savingsRateBps: 200,
  loanRateBps: 700,
  strictness: 'normal',
};

export const ADAPTIVE_INITIAL_STYLE: StyleConfig = {
  ...BASE_STYLES.balanced,
  savingsRateBps: 200,
  loanRateBps: 700,
  strictness: 'normal',
};

export function createCohortLoanRecord(loan: ActiveLoan): CohortLoanRecord {
  return {
    id: loan.id,
    amount: loan.amount,
    termDays: loan.termDays,
    assessment: loan.assessment,
    pricingBand: loan.pricingBand,
    rateBps: loan.rateBps,
    approvedDay: loan.approvedDay,
    hiddenStressValue: loan.stressValue,
    hiddenTroubleDayOfTerm: loan.troubleDayOfTerm,
    hiddenBaseDefaultChance: loan.baseDefaultChance,
    hiddenRecoveryMeans: loan.recoveryMeans,
    hiddenRecoveryNoise: loan.recoveryNoise,
    hiddenRecoveryDelayDays: loan.recoveryDelayDays,
    interestReceived: 0,
    principalRepaid: 0,
    amountWrittenOff: 0,
    recoveryDueDay: null,
    recoveryPostedDay: null,
    amountRecovered: 0,
    recoveryEconomyCondition: null,
    recoveryResolved: false,
    paymentCount: 0,
    outcome: 'active',
    outcomeDay: null,
    outcomeDayOfTerm: null,
  };
}

export function applyLoanRepaymentToRecord(
  record: CohortLoanRecord,
  principal: number,
  interest: number,
): void {
  if (record.outcome !== 'active') return;
  record.paymentCount += 1;
  record.principalRepaid += principal;
  record.interestReceived += interest;
  if (record.principalRepaid >= record.amount) {
    record.outcome = 'repaid';
    record.outcomeDayOfTerm = record.paymentCount;
    record.outcomeDay = record.approvedDay + record.paymentCount;
  }
}

export function applyLoanWriteOffToRecord(record: CohortLoanRecord, amount: number): void {
  if (record.outcome !== 'active') return;
  record.amountWrittenOff += amount;
  record.outcome = 'defaulted';
  record.outcomeDayOfTerm = record.paymentCount + 1;
  record.outcomeDay = record.approvedDay + record.paymentCount + 1;
  if (record.hiddenRecoveryDelayDays !== null) {
    record.recoveryDueDay = record.outcomeDay + record.hiddenRecoveryDelayDays;
  }
}

export function applyLoanRecoveryToRecord(
  record: CohortLoanRecord,
  amount: number,
  day: number,
  economyCondition: LocalEconomyCondition,
): void {
  if (record.outcome !== 'defaulted' || record.recoveryResolved) return;
  record.amountRecovered += amount;
  record.recoveryPostedDay = day;
  record.recoveryEconomyCondition = economyCondition;
  record.recoveryResolved = true;
}

export function cohortLoans(
  records: readonly CohortLoanRecord[],
  firstDay = COHORT_FIRST_DAY,
  lastDay = COHORT_LAST_DAY,
): CohortLoanRecord[] {
  return records.filter(
    (record) => record.approvedDay >= firstDay && record.approvedDay <= lastDay,
  );
}

export function cohortComplete(
  records: readonly CohortLoanRecord[],
  firstDay = COHORT_FIRST_DAY,
  lastDay = COHORT_LAST_DAY,
): boolean {
  return cohortLoans(records, firstDay, lastDay).every(
    (record) =>
      record.outcome === 'repaid' || (record.outcome === 'defaulted' && record.recoveryResolved),
  );
}

export function summarizeCohortLoans(records: readonly CohortLoanRecord[]): CohortSeedSummary {
  const loansApproved = records.length;
  const totalLent = records.reduce((total, record) => total + record.amount, 0);
  const defaultsByCount = records.filter((record) => record.outcome === 'defaulted').length;
  const amountWrittenOff = records.reduce((total, record) => total + record.amountWrittenOff, 0);
  const amountRecovered = records.reduce((total, record) => total + record.amountRecovered, 0);
  const interestReceived = records.reduce((total, record) => total + record.interestReceived, 0);
  return {
    loansApproved,
    totalLent,
    meanTermDays:
      loansApproved === 0
        ? null
        : records.reduce((total, record) => total + record.termDays, 0) / loansApproved,
    defaultsByCount,
    defaultRateByCount: loansApproved === 0 ? null : defaultsByCount / loansApproved,
    amountWrittenOff,
    defaultRateByAmount: totalLent === 0 ? null : amountWrittenOff / totalLent,
    interestReceived,
    interestPer100: totalLent === 0 ? null : (interestReceived / totalLent) * 100,
    lossPer100: totalLent === 0 ? null : (amountWrittenOff / totalLent) * 100,
    amountRecovered,
    recoveryPer100: totalLent === 0 ? null : (amountRecovered / totalLent) * 100,
    netLossPer100:
      totalLent === 0 ? null : ((amountWrittenOff - amountRecovered) / totalLent) * 100,
    netBeforeRecoveriesPer100:
      totalLent === 0 ? null : ((interestReceived - amountWrittenOff) / totalLent) * 100,
    netPer100:
      totalLent === 0
        ? null
        : ((interestReceived - amountWrittenOff + amountRecovered) / totalLent) * 100,
  };
}

export const ADAPTIVE_COOLDOWN_DAYS = 7;
export const ADAPTIVE_WINDOW_DAYS = 14;
export const WRITE_OFF_TIGHTENING_NUMERATOR = 1;
export const WRITE_OFF_TIGHTENING_DENOMINATOR = 2;
export const IDLE_RESERVE_FLOOR_PENCE = 1_000_000;
export const IDLE_SHARE_LOWER_SAVER = 0.5;
export const IDLE_SHARE_RAISE_SAVER = 0.25;
export const DEPOSIT_AWARE_INITIAL_SAVER_RATE_BPS = 200;
export const IN_MARKET_RATE_REFUSAL_COUNT = 0;
export const IN_MARKET_RATE_SURPLUS_COUNT = 25;
export const RATE_STEP_BPS = 25;
export const BORROWER_RATE_RANGE_MIN_BPS = BORROWER_RATE_THRESHOLD_MIN_BPS;
export const BORROWER_RATE_RANGE_MAX_BPS =
  BORROWER_RATE_THRESHOLD_MIN_BPS + BORROWER_RATE_THRESHOLD_SPAN_BPS;

export interface AdaptiveStrictnessInput {
  strictness: Strictness;
  writeOffsLast14Days: number;
  loanInterestLast14Days: number;
  defaultsLast14Days: number;
  loanTurnedAwayLast14Days: number;
  daysSinceStrictnessChange: number;
}

function stricter(strictness: Strictness): Strictness | null {
  if (strictness === 'loose') return 'normal';
  if (strictness === 'normal') return 'strict';
  return null;
}

function looser(strictness: Strictness): Strictness | null {
  if (strictness === 'strict') return 'normal';
  if (strictness === 'normal') return 'loose';
  return null;
}

export function adaptiveStrictnessDecision(input: AdaptiveStrictnessInput): Strictness | null {
  if (input.daysSinceStrictnessChange < ADAPTIVE_COOLDOWN_DAYS) return null;
  const heavyLosses =
    input.writeOffsLast14Days > 0 &&
    input.writeOffsLast14Days * WRITE_OFF_TIGHTENING_DENOMINATOR >
      input.loanInterestLast14Days * WRITE_OFF_TIGHTENING_NUMERATOR;
  if (heavyLosses) return stricter(input.strictness);
  if (input.defaultsLast14Days === 0 && input.loanTurnedAwayLast14Days > 0) {
    return looser(input.strictness);
  }
  return null;
}

export interface DepositAwareRateInput {
  deposits: number;
  vaultCash: number;
  reserves: number;
  pendingCashOrder: number;
  savingsRateBps: number;
  loanRateBps: number;
  inMarketBorrowers: number;
  daysSinceSavingsRateChange: number;
  daysSinceLoanRateChange: number;
}

export interface DepositAwareRateDecision {
  savingsRateBps: number | null;
  loanRateBps: number | null;
}

export function idleCashForDepositAware(input: DepositAwareRateInput): number {
  const committed = input.pendingCashOrder + (input.pendingCashOrder > 0 ? TRANSIT_FEE_PENCE : 0);
  const reservesAboveFloor = Math.max(0, input.reserves - committed - IDLE_RESERVE_FLOOR_PENCE);
  return input.vaultCash + reservesAboveFloor;
}

export function depositAwareRateDecision(input: DepositAwareRateInput): DepositAwareRateDecision {
  const decision: DepositAwareRateDecision = { savingsRateBps: null, loanRateBps: null };
  if (input.deposits > 0 && input.daysSinceSavingsRateChange >= ADAPTIVE_COOLDOWN_DAYS) {
    const idleShare = idleCashForDepositAware(input) / input.deposits;
    if (idleShare > IDLE_SHARE_LOWER_SAVER && input.savingsRateBps > 0) {
      decision.savingsRateBps = input.savingsRateBps - RATE_STEP_BPS;
    } else if (
      idleShare < IDLE_SHARE_RAISE_SAVER &&
      input.savingsRateBps < DEPOSIT_AWARE_INITIAL_SAVER_RATE_BPS
    ) {
      decision.savingsRateBps = input.savingsRateBps + RATE_STEP_BPS;
    }
  }

  if (input.daysSinceLoanRateChange >= ADAPTIVE_COOLDOWN_DAYS) {
    if (
      input.inMarketBorrowers <= IN_MARKET_RATE_REFUSAL_COUNT &&
      input.loanRateBps > BORROWER_RATE_RANGE_MIN_BPS
    ) {
      decision.loanRateBps = input.loanRateBps - RATE_STEP_BPS;
    } else if (
      input.inMarketBorrowers >= IN_MARKET_RATE_SURPLUS_COUNT &&
      input.loanRateBps < BORROWER_RATE_RANGE_MAX_BPS
    ) {
      decision.loanRateBps = input.loanRateBps + RATE_STEP_BPS;
    }
  }
  return decision;
}
