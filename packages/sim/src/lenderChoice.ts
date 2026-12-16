/**
 * How a resident chooses between the two lenders. When the loan-market roll
 * fires, the resident scores both banks and picks with probabilities from
 * those scores — a logit choice, so the higher score usually wins but not
 * always; the randomness of the draw itself is the personal preference term,
 * drawn fresh each time, which is why some people pick the dearer bank
 * anyway. Because the choice is binary only the score difference matters,
 * and it is written here as the player's edge: positive favours you.
 *
 * The terms, per the brief:
 *  - rate: the advertised lowest band rates, the figures a resident sees.
 *  - home bank: a bonus for the bank they already bank with.
 *  - trust: the town's trust in your bank counts for or against you, scaled
 *    so the starting trust is neutral; Castlegate is steady, which folds
 *    into the zero baseline — its side of the term never moves.
 *  - service: impatient movers compare your service record against a steady
 *    figure for Castlegate.
 * Personality scales the weights: bargain-hunters follow the rate,
 * planners and steady earners stay home, worriers follow trust, the
 * impatient follow service. Every weight is data here, not code.
 *
 * This module is a leaf: pure arithmetic over plain values plus the one
 * draw. The demand loop in customers.ts assembles the view.
 */
import type { Personality } from './people.js';
import { nextPrng, type PrngState } from './prng.js';
import type { ResidentBank } from './residents.js';

/** The logit weights per personality. Units: the rate term is per point of
 *  advertised-rate difference (100bps), so a one-point cheaper rate moves
 *  the score by the rate weight; home, trust and service are unitless
 *  bonuses at their natural scales. Calibration: the home pull is modest —
 *  at equal rates even the loyal choose their home bank only about 56% of
 *  the time — because measurement (docs/lean-bank-findings.md) showed
 *  stronger home pull drains the player's application volume past the
 *  point the brief allows, and even these weights do not fully hold it.
 *  The ordering is the behavioural spec: loyal stickiest, ordinary next,
 *  bargain-hunters barely care. */
export const LENDER_CHOICE_WEIGHTS: Record<
  Personality,
  { rate: number; home: number; trust: number; service: number }
> = {
  // Bargain-hunters shop around: rate heavily, home lightly.
  bargain: { rate: 1.4, home: 0.05, trust: 0.3, service: 0 },
  // Worriers follow trust above everything.
  worrier: { rate: 0.4, home: 0.2, trust: 1.2, service: 0 },
  // The loyal rarely leave their bank: home heavily, the rest middling.
  loyal: { rate: 0.6, home: 0.25, trust: 0.6, service: 0 },
  // Ordinary is the in-between weighting the brief describes.
  ordinary: { rate: 0.6, home: 0.15, trust: 0.5, service: 0 },
  // The impatient favour whoever serves them faster.
  impatient: { rate: 0.6, home: 0.1, trust: 0.3, service: 1.0 },
};

/** The trust level at which the trust term is neutral — the town's starting
 *  trust, so a new bank starts level with the steady society and earns or
 *  squanders the edge from there. The scale divisor turns the 0–100 trust
 *  range into roughly ±1 logit unit either side of neutral. */
export const LENDER_CHOICE_TRUST_NEUTRAL = 40;
export const LENDER_CHOICE_TRUST_SCALE = 50;

/** Castlegate's steady service figure, on the town service scale (0.5–1.2).
 *  The society is neither slick nor dreadful: the middle of the scale. Your
 *  record is the live town service summary, so a fast branch genuinely
 *  pulls the impatient your way. */
export const LENDER_CHOICE_RIVAL_SERVICE = 0.85;

/** The chance a resident with a fresh setback — turned down on risk or
 *  refused the rate at one bank — tries the other bank instead of the
 *  ordinary choice on their next application. Bargain-hunters shop on,
 *  planners stay loyal even to a bank that turned them down. */
export const LENDER_RETRY_CHANCE: Record<Personality, number> = {
  bargain: 0.7,
  worrier: 0.4,
  loyal: 0.25,
  ordinary: 0.4,
  impatient: 0.5,
};

/** Everything the choice reads, assembled by the caller so the arithmetic
 *  here stays pure. Rates are the advertised lowest-band figures; service is
 *  the live town service summary on its 0.5–1.2 scale. */
export interface LenderChoiceView {
  yourAdvertisedBps: number;
  rivalAdvertisedBps: number;
  homeBank: ResidentBank;
  personality: Personality;
  trust: number;
  yourService: number;
}

/** The player's edge in logit units: positive favours you, negative
 *  Castlegate. Pure and draw-free, exported so tests can assert the score
 *  arithmetic directly. */
export function lenderScoreDifference(view: LenderChoiceView): number {
  const weights = LENDER_CHOICE_WEIGHTS[view.personality];
  const rateTerm = (weights.rate * (view.rivalAdvertisedBps - view.yourAdvertisedBps)) / 100;
  const homeTerm = view.homeBank === 'you' ? weights.home : -weights.home;
  const trustTerm =
    (weights.trust * (view.trust - LENDER_CHOICE_TRUST_NEUTRAL)) / LENDER_CHOICE_TRUST_SCALE;
  const serviceTerm = weights.service * (view.yourService - LENDER_CHOICE_RIVAL_SERVICE);
  return rateTerm + homeTerm + trustTerm + serviceTerm;
}

/** The probability the resident chooses you given the score difference. */
export function lenderChoiceProbability(scoreDifference: number): number {
  return 1 / (1 + Math.exp(-scoreDifference));
}

/**
 * The choice itself: one draw from the dedicated lender-choice stream. The
 * draw is the personal preference term the brief asks for — in a logit the
 * uniform pick over score-implied probabilities is exactly the Gumbel noise
 * of a random-utility choice, so some residents pick the dearer bank every
 * time the weights say they usually shouldn't.
 */
export function chooseLender(prng: PrngState, view: LenderChoiceView): ResidentBank {
  const probability = lenderChoiceProbability(lenderScoreDifference(view));
  return nextPrng(prng) < probability ? 'you' : 'castlegate';
}

/** Where a resident whose application roll fires actually goes. The logit
 *  decides ordinarily; a resident carrying a setback memory — turned down or
 *  priced out at one bank — first draws the retry chance of walking straight
 *  into the other, however the soft factors lean. The memory is consumed
 *  either way: it is one moment of determination, not a permanent lean. The
 *  retry draw is consumed whenever a setback exists, and the logit draw only
 *  when the retry fails — the caller must not reorder or short-circuit the
 *  draws, since the stream's sequence is the determinism. */
export function chooseLenderForDemand(
  prng: PrngState,
  view: LenderChoiceView,
  setbackLender: ResidentBank | null,
  retryChance: number,
): ResidentBank {
  if (setbackLender !== null) {
    const other = setbackLender === 'you' ? 'castlegate' : 'you';
    if (nextPrng(prng) < retryChance) return other;
    return chooseLender(prng, view);
  }
  return chooseLender(prng, view);
}
