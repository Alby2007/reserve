import {
  BORROWER_DAILY_REFRESH_CHANCE,
  BORROWER_POOL_SIZE,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  BORROWER_REPAYMENT_COOLING_OFF_DAYS,
} from './constants.js';
import { drawPerson, type Person } from './people.js';
import { nextPrng, type PrngState } from './prng.js';
import { worldTimeAtTick } from './time.js';

/**
 * One latent potential borrower in the town population. The rate threshold is
 * hidden individual rate sensitivity: the borrower is in the market while the
 * player rate is at or below it. Active loans remove borrowers from the
 * market; repaid borrowers return after cooling off; defaulters exit
 * permanently.
 */
export interface Borrower {
  id: string;
  person: Person;
  rateThresholdBps: number;
  coolingUntilDay: number | null;
  defaulted: boolean;
}

/** The structural slice of world state population mechanics read and write.
 *  World satisfies it structurally; the leaf module never imports world.js. */
interface BorrowerWorldView {
  tick: number;
  loanRateBps: number;
  borrowers: Borrower[];
  loans: readonly { borrowerId: string | null }[];
}

/**
 * Personality mix of the latent borrower pool — the same mix the old
 * aggregate loan demand drew per applicant. The population is the natural
 * future home of persistent creditworthiness; this milestone keeps risk
 * per-application.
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

function drawBorrower(prng: PrngState, nextNumber: number): Borrower {
  return {
    id: `borrower-${nextNumber}`,
    person: drawPerson(prng, BORROWER_PERSON_WEIGHTS),
    rateThresholdBps: drawRateThresholdBps(prng),
    coolingUntilDay: null,
    defaulted: false,
  };
}

/**
 * The latent borrower pool seeded at world creation — and, as the documented
 * one-time migration, drawn at load for pre-population saves. Draw order is
 * fixed so identical seeds produce identical populations.
 */
export function generateInitialBorrowers(prng: PrngState): {
  borrowers: Borrower[];
  nextBorrowerNumber: number;
} {
  const borrowers: Borrower[] = [];
  for (let index = 0; index < BORROWER_POOL_SIZE; index += 1) {
    borrowers.push(drawBorrower(prng, index + 1));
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
 * A borrower is in the market when they have not permanently exited (default),
 * hold no active loan, have finished any post-repayment cooling-off, and the
 * player rate is at or below their hidden threshold. The threshold implicitly
 * prices in the rival alternative — rival response is out of scope.
 */
export function isBorrowerInMarket(
  world: BorrowerWorldView,
  borrower: Borrower,
  loanedIds: ReadonlySet<string>,
): boolean {
  if (borrower.defaulted) return false;
  if (loanedIds.has(borrower.id)) return false;
  const day = worldTimeAtTick(world.tick).day;
  if (borrower.coolingUntilDay !== null && borrower.coolingUntilDay > day) return false;
  return world.loanRateBps <= borrower.rateThresholdBps;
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

/** Release bookkeeping when a loan repays: the borrower cools off, then
 *  returns to the market. */
export function noteLoanRepaid(
  world: { tick: number; borrowers: Borrower[] },
  borrowerId: string | null,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  borrower.coolingUntilDay = worldTimeAtTick(world.tick).day + BORROWER_REPAYMENT_COOLING_OFF_DAYS;
}

/** Default is a permanent exit from the market. */
export function noteLoanDefaulted(
  world: { borrowers: Borrower[] },
  borrowerId: string | null,
): void {
  if (borrowerId === null) return;
  const borrower = world.borrowers.find((candidate) => candidate.id === borrowerId);
  if (borrower === undefined) return;
  borrower.defaulted = true;
}

/**
 * Midnight population processing: a slow trickle of new latent borrowers
 * keeps the long game alive. The rate is deliberately well below the pool's
 * sustainable lending throughput so refresh never re-creates infinite demand.
 */
export function processBorrowerPopulationMidnight(world: {
  prng: PrngState;
  borrowers: Borrower[];
  nextBorrowerNumber: number;
}): void {
  if (nextPrng(world.prng) < BORROWER_DAILY_REFRESH_CHANCE) {
    world.borrowers.push(drawBorrower(world.prng, world.nextBorrowerNumber));
    world.nextBorrowerNumber += 1;
  }
}
