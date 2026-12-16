/**
 * The pure credit primitives: the hidden-trait draws, the interview noise,
 * the underwriting memory window and the cooling-off arithmetic. Everything
 * here is draw-order-explicit pure machinery operating on structural slices —
 * the register that owns the people these describe lives in residents.ts.
 */
import {
  BORROWER_HIGH_RISK_MEMORY_DAYS,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  BORROWER_RATE_TOLERANCE_HIGH_BPS,
  BORROWER_RATE_TOLERANCE_MEDIUM_BPS,
  BORROWER_REPAYMENT_COOLING_OFF_DAYS,
  MAX_LOAN_RATE_BPS,
} from './constants.js';
import { localEconomyReturnFactor, type LocalEconomyCondition } from './localEconomy.js';
import { nextPrng, type PrngState } from './prng.js';
import { assessmentCorrectBps } from './staffProfile.js';
import type { Personality } from './people.js';

export type LoanRisk = 'low' | 'medium' | 'high';

/** Player-set nominal annual loan rates, one per visible pricing band. */
export interface LoanRatesBps {
  low: number;
  medium: number;
  high: number;
}

/** One dated interview assessment — noisy evidence, kept forever. Entries
 * are tagged with the bank whose file they sit in: banks never see each
 * other's records, so every memory read filters by lender. */
export interface CreditAssessment {
  day: number;
  risk: LoanRisk;
  lender: 'you' | 'castlegate';
}

/** One completed loan outcome — repaid or defaulted, kept forever. The
 * lender tag is which bank's loan it was: the strictness override reads only
 * the bank's own; the resident's cooling-off counts both, because the
 * borrower knows their whole history. */
export interface CreditOutcome {
  day: number;
  outcome: 'repaid' | 'defaulted';
  lender: 'you' | 'castlegate';
}

/**
 * Personality weights of the lending population — the same mix the old
 * aggregate loan demand drew per applicant, and the weights the register's
 * would-borrow flag growth leans with.
 */
export const BORROWER_PERSON_WEIGHTS = {
  ordinary: 60,
  loyal: 10,
  bargain: 10,
  impatient: 10,
  worrier: 10,
} as const;

/**
 * Hidden rate sensitivity: triangular over [min, min+span], centred on the
 * rival rate, so the density — and therefore the activation gained per rate
 * cut — diminishes toward the tails. Drawn as the sum of two uniforms.
 */
export function drawRateThresholdBps(prng: PrngState): number {
  const first = nextPrng(prng);
  const second = nextPrng(prng);
  return (
    BORROWER_RATE_THRESHOLD_MIN_BPS +
    Math.round((BORROWER_RATE_THRESHOLD_SPAN_BPS * (first + second)) / 2)
  );
}

/**
 * Effective hidden tolerance for the rate this borrower will accept. The raw
 * triangular draw is persistent and unchanged; creditworthiness applies a
 * deterministic additive shift. Riskier borrowers have fewer alternatives, so
 * medium/high hidden creditworthiness tolerates +150/+600bps, clamped only by
 * the player command's maximum rate. This consumes no generator draws.
 */
export function effectiveRateThresholdBps(
  creditworthiness: LoanRisk,
  drawnThresholdBps: number,
): number {
  const shift =
    creditworthiness === 'medium'
      ? BORROWER_RATE_TOLERANCE_MEDIUM_BPS
      : creditworthiness === 'high'
        ? BORROWER_RATE_TOLERANCE_HIGH_BPS
        : 0;
  return Math.min(MAX_LOAN_RATE_BPS, drawnThresholdBps + shift);
}

/** Creditworthiness draw: the same 45/30/25 distribution shape as the retired
 *  per-application risk machinery — pacing parity by construction. */
export function drawCreditworthiness(prng: PrngState): LoanRisk {
  const draw = nextPrng(prng) * 100;
  if (draw < 45) return 'low';
  if (draw < 75) return 'medium';
  return 'high';
}

/**
 * Hidden recoverable wealth. The centre moves with creditworthiness (low .68,
 * medium .45, high .22) while triangular noise of +/- .45 creates wide overlap:
 * low-risk defaulters usually have more to recover from, but some have almost
 * nothing and a minority of high-risk defaulters have substantial means.
 * Consumes two draws from the credit generator.
 */
export function drawMeans(prng: PrngState, creditworthiness: LoanRisk): number {
  const centre = creditworthiness === 'low' ? 0.68 : creditworthiness === 'medium' ? 0.45 : 0.22;
  const noise = (nextPrng(prng) + nextPrng(prng) - 1) * 0.45;
  return Math.min(1, Math.max(0, centre + noise));
}

/**
 * Interview assessment noise, symmetric and distance-aware. Officer accuracy
 * maps piecewise-linearly to correctness (rating 0→40%, 50→60%, 100→90%);
 * edge-truth misses split 75% neighbouring band and 25% far band, while medium
 * truth splits misses evenly. The noise never shrinks with repetition: the
 * interview is fundamentally limited evidence.
 */
export function drawAssessment(prng: PrngState, truth: LoanRisk, accuracy = 50): LoanRisk {
  // nextPrng is exactly a uint32 / 2^32, so recover the integer unit and
  // cross-multiply basis-point thresholds. This keeps comparisons exact —
  // quantising to 10,000 bins would move draws within one basis point of the
  // legacy thresholds — while keeping all threshold arithmetic integral.
  const drawUnits = Math.floor(nextPrng(prng) * 0x1_0000_0000);
  const unitDenominator = 0x1_0000_0000;
  const belowBps = (bps: number): boolean => drawUnits * 10_000 < bps * unitDenominator;
  const correctBps = assessmentCorrectBps(accuracy);
  const missBps = 10_000 - correctBps;
  if (truth === 'medium') {
    // Legacy ordering places the low miss first, then correct medium, then the
    // high miss. That ordering is part of the rating-50 identity.
    const lowMissBps = Math.floor(missBps / 2);
    if (belowBps(lowMissBps)) return 'low';
    return belowBps(lowMissBps + correctBps) ? 'medium' : 'high';
  }
  if (belowBps(correctBps)) return truth;
  const neighbourMissBps = Math.floor((missBps * 3) / 4);
  const inNeighbourMiss = belowBps(correctBps + neighbourMissBps);
  if (truth === 'low') return inNeighbourMiss ? 'medium' : 'high';
  return inNeighbourMiss ? 'medium' : 'low';
}

/**
 * The day of the borrower's most recent high-risk assessment inside the
 * underwriting memory window for one lender, or null when nothing binds.
 * Pure and draw-free: reads only that bank's own recorded assessments —
 * never the hidden truth, never the other bank's file —
 * counting a rating exactly BORROWER_HIGH_RISK_MEMORY_DAYS old as still in
 * memory and anything older as forgotten. Assessments newer than `day` are
 * ignored, so a past decision can be reconstructed exactly as it was made.
 */
export function recentHighRiskAssessmentDay(
  borrower: {
    assessments: readonly { day: number; risk: LoanRisk; lender: 'you' | 'castlegate' }[];
  },
  day: number,
  lender: 'you' | 'castlegate' = 'you',
): number | null {
  let latest: number | null = null;
  for (const assessment of borrower.assessments) {
    if (assessment.lender !== lender) continue;
    if (assessment.risk !== 'high') continue;
    if (assessment.day > day) continue;
    if (day - assessment.day > BORROWER_HIGH_RISK_MEMORY_DAYS) continue;
    if (latest === null || assessment.day > latest) latest = assessment.day;
  }
  return latest;
}

/**
 * Whether this bank's own records hold a default against the borrower. The
 * strictness override — a prior defaulter is always treated as high risk —
 * reads this per lender: defaulting Castlegate does not mark you in your
 * bank's file, and vice versa. Pure and draw-free.
 */
export function hasDefaultedWith(
  borrower: { creditOutcomes: readonly { outcome: string; lender: 'you' | 'castlegate' }[] },
  lender: 'you' | 'castlegate',
): boolean {
  return borrower.creditOutcomes.some(
    (entry) => entry.outcome === 'defaulted' && entry.lender === lender,
  );
}

/**
 * Personality scaling of the repayment cooling-off, in integer percent of the
 * 90-day base. The ratios are the design weights (loyal 55 : ordinary and
 * impatient 75 : bargain and worrier 100) scaled uniformly so the mean
 * first-return cooling-off over a fresh 300-borrower pool at a steady economy
 * is about 55 days; rounding to integer percent is what remains of the exact
 * scale factor (~0.783).
 */
export const REPAYMENT_COOLING_OFF_PERSONALITY_PERCENT = {
  loyal: 43,
  ordinary: 59,
  impatient: 59,
  bargain: 78,
  worrier: 78,
} as const;

/**
 * Cooling-off days after a repaid loan. Pure and draw-free.
 *
 * Reads: the borrower's personality (fixed at generation), the number of
 * 'repaid' outcomes in credit memory INCLUDING the one being recorded now,
 * and the local economy condition in force on the repayment day itself —
 * the caller passes the condition read at the repayment tick, never a later
 * one. All arithmetic is integer percent with a single rounding at the end,
 * so there is no floating-point drift across platforms. Result is clamped to
 * [21, 120] days.
 */
/**
 * The hard bounds on the repayment cooling-off, [21, 120] days. With the
 * calibrated factor table the reachable range is actually 26–98 days, so
 * these endpoints are defensive rather than operative; exported so the clamp
 * itself is testable.
 */
export function clampRepaymentCoolingOffDays(days: number): number {
  return Math.min(120, Math.max(21, days));
}

export function repaymentCoolingOffDays(
  personality: Personality,
  repaidCount: number,
  condition: LocalEconomyCondition,
): number {
  const personalityPercent = REPAYMENT_COOLING_OFF_PERSONALITY_PERCENT[personality];
  const relationshipPercent = repaidCount >= 3 ? 80 : repaidCount === 2 ? 90 : 100;
  const economyPercent = localEconomyReturnFactor(condition);
  const scaled = Math.round(
    (BORROWER_REPAYMENT_COOLING_OFF_DAYS *
      personalityPercent *
      relationshipPercent *
      economyPercent) /
      1_000_000,
  );
  return clampRepaymentCoolingOffDays(scaled);
}
