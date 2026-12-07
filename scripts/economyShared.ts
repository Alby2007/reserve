import {
  CHAIR_COST_PENCE,
  DESK_COST_PENCE,
  MINUTES_PER_DAY,
  SAFE_COST_PENCE,
  START_OF_DAY_MINUTES,
  TELLER_COUNTER_COST_PENCE,
  type World,
} from '@reserve/sim';

import { send } from './paceBank.ts';

export const SAMPLE_DAYS = [7, 14, 28, 42, 56] as const;
export const HORIZON_DAYS = 56;
export const BASE_SEED_COUNT = 30;
export const SENSITIVITY_SEEDS = [1, 2] as const;
export const PLOTS = ['edge-of-town', 'high-street'] as const;

export type EconomyPlotId = (typeof PLOTS)[number];
export type BaseStyleName =
  'cautious' | 'balanced' | 'aggressive' | 'sloppy' | 'banded-strict-2t' | 'banded-strict-4t';
/** Base styles plus measurement-only styles that never join the default run. */
export type StyleName = BaseStyleName | 'banded-strict-2t-skilled' | 'banded-strict-4t-skilled';
export type Strictness = 'strict' | 'normal' | 'loose';

export interface StaffMeasurementRatings {
  officerAccuracy: number;
  officerSpeed: number;
  tellerSpeed: number;
  tellerFriendliness: number;
}

export interface StyleConfig {
  tellerCount: number;
  loanOfficerCount: number;
  savingsRateBps: number;
  loanRateBps: number;
  strictness: Strictness;
  /** Order when vault cash is below this threshold, or exactly at zero for sloppy. */
  vaultThresholdPence: number;
  /** Fixed shipment size requested when the threshold rule fires. */
  cashOrderPence: number;
  /** Central-bank reserves the policy tries not to spend on vault shipments. */
  cashOrderReserveFloorPence: number;
  /** Sloppy play notices only an actually empty vault. */
  orderOnlyWhenEmpty: boolean;
  /** Measurement-only homogeneous staff ratings. Omitted means baseline 50/50 hires. */
  staffRatings?: StaffMeasurementRatings | undefined;
  /**
   * Banded pricing: when present, the flat rate is applied first and these
   * band rates then replace it through loans.set-band-rate, exactly as the
   * game does. Rates are 700/800/1,000bps, the low/medium/high triple the
   * risk-priced and adaptive styles start from in
   * docs/evidence/risk-based-pricing.md.
   */
  loanBandRatesBps?: { low: number; medium: number; high: number } | undefined;
}

export const BASE_STYLES: Record<BaseStyleName, StyleConfig> = {
  cautious: {
    tellerCount: 2,
    loanOfficerCount: 1,
    savingsRateBps: 250,
    loanRateBps: 650,
    strictness: 'strict',
    vaultThresholdPence: 1_000_000,
    cashOrderPence: 3_000_000,
    cashOrderReserveFloorPence: 1_000_000,
    orderOnlyWhenEmpty: false,
  },
  balanced: {
    tellerCount: 2,
    loanOfficerCount: 1,
    savingsRateBps: 200,
    loanRateBps: 700,
    strictness: 'normal',
    vaultThresholdPence: 500_000,
    cashOrderPence: 2_000_000,
    cashOrderReserveFloorPence: 1_000_000,
    orderOnlyWhenEmpty: false,
  },
  aggressive: {
    tellerCount: 2,
    loanOfficerCount: 1,
    savingsRateBps: 100,
    loanRateBps: 800,
    strictness: 'loose',
    vaultThresholdPence: 100_000,
    cashOrderPence: 500_000,
    cashOrderReserveFloorPence: 200_000,
    orderOnlyWhenEmpty: false,
  },
  sloppy: {
    tellerCount: 1,
    loanOfficerCount: 0,
    savingsRateBps: 200,
    loanRateBps: 700,
    strictness: 'normal',
    vaultThresholdPence: 0,
    cashOrderPence: 1_000_000,
    cashOrderReserveFloorPence: 0,
    orderOnlyWhenEmpty: true,
  },
  'banded-strict-2t': {
    tellerCount: 2,
    loanOfficerCount: 1,
    savingsRateBps: 200,
    loanRateBps: 700,
    strictness: 'strict',
    vaultThresholdPence: 1_000_000,
    cashOrderPence: 3_000_000,
    cashOrderReserveFloorPence: 1_000_000,
    orderOnlyWhenEmpty: false,
    loanBandRatesBps: { low: 700, medium: 800, high: 1000 },
  },
  'banded-strict-4t': {
    tellerCount: 4,
    loanOfficerCount: 1,
    savingsRateBps: 200,
    loanRateBps: 700,
    strictness: 'strict',
    vaultThresholdPence: 1_000_000,
    cashOrderPence: 3_000_000,
    cashOrderReserveFloorPence: 1_000_000,
    orderOnlyWhenEmpty: false,
    loanBandRatesBps: { low: 700, medium: 800, high: 1000 },
  },
};

/**
 * Measurement-only styles. These are deliberately NOT in BASE_STYLES: the
 * default `pnpm economy` style list derives from BASE_STYLES, and adding them
 * there would change the default report. Evidence harnesses (for example
 * scripts/townGrowthEvidence.ts) reference them directly. Both are identical
 * to their banded-strict counterparts - same band rates, same cash rules -
 * except the loan officer is hired with accuracy 85 while every other rating
 * stays at the baseline 50.
 */
export const MEASUREMENT_ONLY_STYLES: Record<string, StyleConfig> = {
  'banded-strict-2t-skilled': {
    ...BASE_STYLES['banded-strict-2t'],
    staffRatings: {
      officerAccuracy: 85,
      officerSpeed: 50,
      tellerSpeed: 50,
      tellerFriendliness: 50,
    },
  },
  'banded-strict-4t-skilled': {
    ...BASE_STYLES['banded-strict-4t'],
    staffRatings: {
      officerAccuracy: 85,
      officerSpeed: 50,
      tellerSpeed: 50,
      tellerFriendliness: 50,
    },
  },
};

/**
 * Applies banded loan rates through loans.set-band-rate in an order that never
 * violates the low <= medium <= high command rule: raises high to low, then
 * lowers low to high. Commands consume no PRNG draws.
 */
export function applyLoanBandRates(
  world: World,
  target: { low: number; medium: number; high: number },
): void {
  for (const band of ['high', 'medium', 'low'] as const) {
    if (target[band] > world.loanRatesBps[band]) {
      send(world, { type: 'loans.set-band-rate', band, rateBps: target[band] });
    }
  }
  for (const band of ['low', 'medium', 'high'] as const) {
    if (target[band] < world.loanRatesBps[band]) {
      send(world, { type: 'loans.set-band-rate', band, rateBps: target[band] });
    }
  }
}

export const STYLE_NAMES = Object.keys(BASE_STYLES) as BaseStyleName[];

export interface SensitivityVariant {
  setting: 'loan rate' | 'saver rate' | 'strictness' | 'tellers';
  label: string;
}

export interface EconomyTask {
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  styleName: StyleName;
  style: StyleConfig;
  sensitivity?: SensitivityVariant | undefined;
  /** Run length in game days. Omitted means HORIZON_DAYS (56). */
  horizonDays?: number | undefined;
}

export interface EconomyDailyLine {
  day: number;
  reserveInterest: number;
  loanInterest: number;
  fees: number;
  interestPaid: number;
  wages: number;
  transitFees: number;
  writtenOff: number;
  recovered: number;
}

export function operatingProfitForDailyLine(day: EconomyDailyLine): number {
  return (
    day.reserveInterest +
    day.loanInterest +
    day.fees +
    day.recovered -
    day.interestPaid -
    day.wages -
    day.transitFees -
    day.writtenOff
  );
}

export function operatingProfitForDailyLines(lines: readonly EconomyDailyLine[]): number {
  return lines.reduce((total, day) => total + operatingProfitForDailyLine(day), 0);
}

export interface EconomyServiceSummary {
  arrived: number;
  served: number;
  gaveUp: number;
  unservedAtClosing: number;
  turnedAway: number;
  withdrawalsRefused: number;
  waitMinutes: number;
  trustAtEnd: number;
  loanArrived: number;
  loanInterviewed: number;
  loanGaveUp: number;
  loanTurnedAway: number;
  loanUnservedAtClosing: number;
}

export interface EconomyRunResult {
  id: string;
  seed: number;
  plotId: EconomyPlotId;
  styleName: StyleName;
  sensitivity?: SensitivityVariant | undefined;
  ticks: number;
  /** HUD your-money measure (reserves + vault cash + loans − deposits) per sample day. */
  yourMoneyByDay: Record<number, number>;
  /** True net worth (your money + premises, land and equipment book value) per sample day. */
  netWorthByDay: Record<number, number>;
  finalYourMoney: number;
  initialYourMoney: number;
  finalNetWorth: number;
  initialNetWorth: number;
  endInsolvent: boolean;
  firstNegativeYourMoneyDay: number | null;
  firstUnpaidDay: number | null;
  firstNotTradingDay: number | null;
  affordabilityDays: {
    thirdCounter: number | null;
    secondLoanDesk: number | null;
    secondSafe: number | null;
  };
  daily: EconomyDailyLine[];
  service: EconomyServiceSummary;
}

export function endOfDayTick(day: number): number {
  return MINUTES_PER_DAY - START_OF_DAY_MINUTES + (day - 1) * MINUTES_PER_DAY;
}

export const GROWTH_COSTS = {
  thirdCounter: TELLER_COUNTER_COST_PENCE + CHAIR_COST_PENCE,
  secondLoanDesk: DESK_COST_PENCE + 2 * CHAIR_COST_PENCE,
  secondSafe: SAFE_COST_PENCE,
} as const;

export type GrowthStep = keyof typeof GROWTH_COSTS;
