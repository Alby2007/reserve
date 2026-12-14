import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  BORROWER_HIGH_RISK_MEMORY_DAYS,
  BORROWER_POOL_MAX,
  BORROWER_POOL_SIZE,
  BORROWER_REFRESH_CHANCE_CAP,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  BORROWER_RATE_TOLERANCE_HIGH_BPS,
  BORROWER_RATE_TOLERANCE_MEDIUM_BPS,
  BORROWER_REPAYMENT_COOLING_OFF_DAYS,
  MAX_LOAN_RATE_BPS,
  STARTING_TRUST,
} from './constants.js';
import {
  localEconomyBorrowerGrowthFactor,
  localEconomyReturnFactor,
  type LocalEconomyCondition,
} from './localEconomy.js';
import { trustAppealFactor } from './trust.js';
import { TOWN_LIVELIHOOD_MIXES } from './livelihoods.js';
import { drawPerson, type Person, type Personality } from './people.js';
import { nextPrng, type PrngState } from './prng.js';
import { assessmentCorrectBps } from './staffProfile.js';
import { worldTimeAtTick } from './time.js';

export type LoanRisk = 'low' | 'medium' | 'high';

/** Player-set nominal annual loan rates, one per visible pricing band. */
export interface LoanRatesBps {
  low: number;
  medium: number;
  high: number;
}

/** One dated interview assessment — noisy evidence, kept forever. */
export interface CreditAssessment {
  day: number;
  risk: LoanRisk;
}

/** One completed loan outcome — repaid or defaulted, kept forever. */
export interface CreditOutcome {
  day: number;
  outcome: 'repaid' | 'defaulted';
}

/**
 * One latent potential borrower in the town population. The rate threshold is
 * hidden individual rate sensitivity: the borrower is in the market while the
 * player rate is at or below it. Creditworthiness is the hidden persistent
 * truth drawn once at creation; credit memory is the bank's permanent record
 * of assessments and outcomes. Active loans remove borrowers from the market;
 * repaid borrowers return after cooling off; defaulters return after a much
 * longer cooling-off.
 */
export interface Borrower {
  id: string;
  person: Person;
  /** Raw hidden rate tolerance before the creditworthiness shift. As well as
   * acceptance, it drives the adverse-selection multiplier on default chance. */
  rateThresholdBps: number;
  /** Hidden persistent creditworthiness: drawn once at creation, fixed for
   *  life, the sole driver of the class base default probability. Never displayed. */
  creditworthiness: LoanRisk;
  /** Hidden persistent recoverable wealth in [0,1], loosely correlated with
   *  creditworthiness but noisy. Never displayed or used in underwriting. */
  means: number;
  /** Credit memory: every interview assessment, dated. Banks don't forget. */
  assessments: CreditAssessment[];
  /** Credit memory: every completed loan outcome, dated. */
  creditOutcomes: CreditOutcome[];
  coolingUntilDay: number | null;
  /** Memory flag: this borrower has defaulted at least once. Market re-entry
   *  is governed purely by the long cooling-off; this flag drives the
   *  strictness override (treated as high risk regardless of assessment). */
  defaulted: boolean;
}

/** The structural slice of world state population mechanics read and write.
 *  World satisfies it structurally; the leaf module never imports world.js. */
interface BorrowerWorldView {
  tick: number;
  loanRatesBps: LoanRatesBps;
  borrowers: Borrower[];
  loans: readonly { borrowerId: string | null }[];
}

/**
 * Personality mix of the latent borrower pool — the same mix the old
 * aggregate loan demand drew per applicant.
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

function drawBorrower(
  prng: PrngState,
  creditPrng: PrngState,
  livelihoodPrng: PrngState,
  nextNumber: number,
): Borrower {
  // Only Ashcombe is playable; the mix lookup is keyed by town id so a new
  // town is a data change. Borrowers are Ashcombe people whatever branch they
  // visit.
  const person = drawPerson(
    prng,
    BORROWER_PERSON_WEIGHTS,
    livelihoodPrng,
    TOWN_LIVELIHOOD_MIXES.ashcombe,
  );
  const rateThresholdBps = drawRateThresholdBps(prng);
  const creditworthiness = drawCreditworthiness(prng);
  return {
    id: `borrower-${nextNumber}`,
    person,
    rateThresholdBps,
    creditworthiness,
    means: drawMeans(creditPrng, creditworthiness),
    assessments: [],
    creditOutcomes: [],
    coolingUntilDay: null,
    defaulted: false,
  };
}

/**
 * The latent borrower pool seeded at world creation — and, as the documented
 * one-time migration, drawn at load for pre-population saves. Draw order is
 * fixed so identical seeds produce identical populations.
 */
export function generateInitialBorrowers(
  prng: PrngState,
  creditPrng: PrngState,
  livelihoodPrng: PrngState,
): {
  borrowers: Borrower[];
  nextBorrowerNumber: number;
} {
  const borrowers: Borrower[] = [];
  for (let index = 0; index < BORROWER_POOL_SIZE; index += 1) {
    borrowers.push(drawBorrower(prng, creditPrng, livelihoodPrng, index + 1));
  }
  return { borrowers, nextBorrowerNumber: BORROWER_POOL_SIZE + 1 };
}

function activeLoanBorrowerIds(world: BorrowerWorldView): Set<string> {
  const ids = new Set<string>();
  for (const loan of world.loans) {
    if (loan.borrowerId !== null) ids.add(loan.borrowerId);
  }
  return ids;
}

/**
 * A borrower is in the market when they hold no active loan, have finished
 * any cooling-off, and the advertised lowest band rate is at or below their
 * effective hidden threshold. Defaulters re-enter on the same terms once
 * their long cooling-off elapses.
 */
export function isBorrowerInMarket(
  world: BorrowerWorldView,
  borrower: Borrower,
  loanedIds: ReadonlySet<string>,
): boolean {
  if (loanedIds.has(borrower.id)) return false;
  const day = worldTimeAtTick(world.tick).day;
  if (borrower.coolingUntilDay !== null && borrower.coolingUntilDay > day) return false;
  return (
    world.loanRatesBps.low <=
    effectiveRateThresholdBps(borrower.creditworthiness, borrower.rateThresholdBps)
  );
}

export function getInMarketBorrowers(world: BorrowerWorldView): Borrower[] {
  const loanedIds = activeLoanBorrowerIds(world);
  return world.borrowers.filter((borrower) => isBorrowerInMarket(world, borrower, loanedIds));
}

/** Count of borrowers in the market at the current rate — the honest
 *  replacement for the old noiseless demand multiplier in the UI snapshot. */
export function countInMarketBorrowers(world: BorrowerWorldView): number {
  return getInMarketBorrowers(world).length;
}

/**
 * The day of the borrower's most recent high-risk assessment inside the
 * underwriting memory window, or null when nothing binds. Pure and draw-free:
 * reads only the bank's own recorded assessments — never the hidden truth —
 * counting a rating exactly BORROWER_HIGH_RISK_MEMORY_DAYS old as still in
 * memory and anything older as forgotten. Assessments newer than `day` are
 * ignored, so a past decision can be reconstructed exactly as it was made.
 */
export function recentHighRiskAssessmentDay(
  borrower: { assessments: readonly { day: number; risk: LoanRisk }[] },
  day: number,
): number | null {
  let latest: number | null = null;
  for (const assessment of borrower.assessments) {
    if (assessment.risk !== 'high') continue;
    if (assessment.day > day) continue;
    if (day - assessment.day > BORROWER_HIGH_RISK_MEMORY_DAYS) continue;
    if (latest === null || assessment.day > latest) latest = assessment.day;
  }
  return latest;
}

/** Record the interview assessment in credit memory, dated. */
export function noteAssessed(
  world: { tick: number; borrowers: Borrower[] },
  borrowerId: string | null,
  risk: LoanRisk,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  borrower.assessments.push({ day: worldTimeAtTick(world.tick).day, risk });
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

/** Release bookkeeping when a loan repays: the outcome enters credit memory
 *  and the borrower cools off, then returns to the market. */
export function noteLoanRepaid(
  world: {
    tick: number;
    borrowers: Borrower[];
    localEconomy: { condition: LocalEconomyCondition };
  },
  borrowerId: string | null,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  const day = worldTimeAtTick(world.tick).day;
  borrower.creditOutcomes.push({ day, outcome: 'repaid' });
  // The count includes the outcome pushed just above; the economy condition is
  // the one in force on this repayment day.
  const repaidCount = borrower.creditOutcomes.filter((entry) => entry.outcome === 'repaid').length;
  borrower.coolingUntilDay =
    day +
    repaymentCoolingOffDays(borrower.person.personality, repaidCount, world.localEconomy.condition);
}

/** Default is a long absence, not an exit: the outcome enters credit memory,
 *  the defaulter flag is set (the strictness override reads it), and the
 *  borrower re-enters the market after the defaulter cooling-off. */
export function noteLoanDefaulted(
  world: { tick: number; borrowers: Borrower[] },
  borrowerId: string | null,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  const day = worldTimeAtTick(world.tick).day;
  borrower.creditOutcomes.push({ day, outcome: 'defaulted' });
  borrower.defaulted = true;
  borrower.coolingUntilDay = day + BORROWER_DEFAULTER_COOLING_OFF_DAYS;
}

/**
 * The daily probability that one new latent borrower enters the pool: the
 * base rate scaled by the trust the bank has earned (exactly 1.0 at the
 * starting trust) and by the town economy, hard-capped so demand never
 * becomes near-certain. Pure and draw-free.
 */
export function borrowerRefreshChance(trust: number, condition: LocalEconomyCondition): number {
  const trustFactor = trustAppealFactor(trust) / trustAppealFactor(STARTING_TRUST);
  return Math.min(
    BORROWER_REFRESH_CHANCE_CAP,
    Math.max(
      0,
      BORROWER_DAILY_REFRESH_CHANCE * trustFactor * localEconomyBorrowerGrowthFactor(condition),
    ),
  );
}

/**
 * Midnight population processing: new latent borrowers arrive at a rate the
 * bank earns through trust and the town economy, bounded by the pool ceiling
 * so demand stays finite. Midnight ordering: this runs BEFORE
 * processTownMidnight in step.ts, so the trust and local economy read here
 * are the values in force during the day just ended — tonight's town and
 * economy updates have not been applied yet. Exactly one generator draw per
 * midnight in the same position as the retired flat-chance rule, and at most
 * one new borrower a day; the draw is consumed even when the pool is full, so
 * the draw stream never depends on pool size. At the starting trust in a
 * steady economy the chance is exactly BORROWER_DAILY_REFRESH_CHANCE and
 * behaviour is identical to the retired flat rule until the pool ceiling
 * binds.
 */
export function processBorrowerPopulationMidnight(world: {
  prng: PrngState;
  creditPrng: PrngState;
  livelihoodPrng: PrngState;
  borrowers: Borrower[];
  nextBorrowerNumber: number;
  town: { trust: number };
  localEconomy: { condition: LocalEconomyCondition };
}): void {
  const chance = borrowerRefreshChance(world.town.trust, world.localEconomy.condition);
  if (nextPrng(world.prng) < chance && world.borrowers.length < BORROWER_POOL_MAX) {
    world.borrowers.push(
      drawBorrower(world.prng, world.creditPrng, world.livelihoodPrng, world.nextBorrowerNumber),
    );
    world.nextBorrowerNumber += 1;
  }
}
