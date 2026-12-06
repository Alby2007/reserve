import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  BORROWER_POOL_SIZE,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  BORROWER_RATE_TOLERANCE_HIGH_BPS,
  BORROWER_RATE_TOLERANCE_MEDIUM_BPS,
  BORROWER_REPAYMENT_COOLING_OFF_DAYS,
  MAX_LOAN_RATE_BPS,
} from './constants.js';
import { drawPerson, type Person } from './people.js';
import { nextPrng, type PrngState } from './prng.js';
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
  rateThresholdBps: number;
  /** Hidden persistent creditworthiness: drawn once at creation, fixed for
   *  life, the sole driver of default probability. Never displayed. */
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
 * medium/high hidden creditworthiness tolerates +100/+250bps, clamped only by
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
 * Interview assessment noise, symmetric and distance-aware: correct 60% of
 * the time, one band off 30%, two bands off 10%. Wrong in both directions —
 * genuinely-low borrowers read medium or high, genuinely-high read medium or
 * low. The noise never shrinks with repetition: the interview is
 * fundamentally limited evidence.
 */
export function drawAssessment(prng: PrngState, truth: LoanRisk): LoanRisk {
  const draw = nextPrng(prng);
  if (truth === 'medium') {
    if (draw < 0.2) return 'low';
    if (draw < 0.8) return 'medium';
    return 'high';
  }
  if (draw < 0.6) return truth;
  if (draw < 0.9) return 'medium';
  return truth === 'low' ? 'high' : 'low';
}

function drawBorrower(prng: PrngState, creditPrng: PrngState, nextNumber: number): Borrower {
  const person = drawPerson(prng, BORROWER_PERSON_WEIGHTS);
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
): {
  borrowers: Borrower[];
  nextBorrowerNumber: number;
} {
  const borrowers: Borrower[] = [];
  for (let index = 0; index < BORROWER_POOL_SIZE; index += 1) {
    borrowers.push(drawBorrower(prng, creditPrng, index + 1));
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

/** Release bookkeeping when a loan repays: the outcome enters credit memory
 *  and the borrower cools off, then returns to the market. */
export function noteLoanRepaid(
  world: { tick: number; borrowers: Borrower[] },
  borrowerId: string | null,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  const day = worldTimeAtTick(world.tick).day;
  borrower.creditOutcomes.push({ day, outcome: 'repaid' });
  borrower.coolingUntilDay = day + BORROWER_REPAYMENT_COOLING_OFF_DAYS;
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
 * Midnight population processing: a slow trickle of new latent borrowers
 * keeps the long game alive. The rate is deliberately well below the pool's
 * sustainable lending throughput so refresh never re-creates infinite demand.
 */
export function processBorrowerPopulationMidnight(world: {
  prng: PrngState;
  creditPrng: PrngState;
  borrowers: Borrower[];
  nextBorrowerNumber: number;
}): void {
  if (nextPrng(world.prng) < BORROWER_DAILY_REFRESH_CHANCE) {
    world.borrowers.push(drawBorrower(world.prng, world.creditPrng, world.nextBorrowerNumber));
    world.nextBorrowerNumber += 1;
  }
}
