import { RIVAL_RULES } from './constants.js';
import { nextPrng, type PrngState } from './prng.js';
import type { Money } from './money.js';

/**
 * Castlegate Building Society — Ashcombe's rival. Each town's rival is data
 * keyed by town id, the same approach as the livelihood mix: adding a town is
 * a data change here, not a code change. Only Ashcombe is playable now; other
 * towns arrive with their own rivals when they unlock.
 */
export interface RivalTerms {
  name: string;
  savingsRateBps: number;
  currentAccountFeePence: number;
  /** Normal loan rates by band — Castlegate lends only to people it reads as
   *  low or medium risk, so there is no high band. Ashcombe's values: low at
   *  7.5%, half a point above the high-street default — measurement for the
   *  brief put it there, and the level suits a cautious society that would
   *  rather not take much loan business — and medium at 9.5%.
   *  The two-point spread mirrors the underlying risk arithmetic (a 2%
   *  default chance against 6%) the way a cautious society prices risk it
   *  would rather not take much of. */
  loanLowRateBps: number;
  loanMediumRateBps: number;
  /** Review bounds per band: the society's committee never prices outside
   *  these, whatever the season's evidence. Normal plus or minus 2 points. */
  loanLowMinBps: number;
  loanLowMaxBps: number;
  loanMediumMinBps: number;
  loanMediumMaxBps: number;
}

export const TOWN_RIVALS: Record<'ashcombe', RivalTerms> = {
  ashcombe: {
    name: 'Castlegate Building Society',
    savingsRateBps: 200,
    currentAccountFeePence: 100,
    loanLowRateBps: 750,
    loanMediumRateBps: 950,
    loanLowMinBps: 550,
    loanLowMaxBps: 950,
    loanMediumMinBps: 750,
    loanMediumMaxBps: 1150,
  },
};

/**
 * A Castlegate loan book entry. Mirrors the player's ActiveLoan shape minus
 * everything banking-side: no recovery inputs (the society's losses do not
 * affect it, so there is nothing to collect), no interest accrual state (its
 * income is untracked), and the borrower is always a register resident — the
 * society lends to the town, never to walk-ins. Outstanding reduces by the
 * same daily principal arithmetic as the player's loans.
 */
export interface RivalLoan {
  id: string;
  borrowerId: string;
  amount: Money;
  outstanding: Money;
  rateBps: number;
  termDays: number;
  band: 'low' | 'medium';
  approvedDay: number;
  stressValue: number;
  troubleDayOfTerm: number;
  baseDefaultChance: number;
  daysElapsed: number;
  principalRepaid: Money;
}

/**
 * The off-screen record of one application to Castlegate, mirroring the
 * player's loan application history so measurement and tests read both banks
 * the same way. Castlegate decides at the moment of choosing: no visit, no
 * interview wait, no queue. The player never sees these.
 */
export interface RivalLoanApplication {
  id: string;
  day: number;
  amount: Money;
  requestedAmount: Money;
  termDays: number;
  assessment: 'low' | 'medium' | 'high';
  /** The rate quoted, or null when none was made: an application read as
   *  high is turned away before pricing. */
  rateBps: number | null;
  result: 'approved' | 'declined' | 'declined-terms';
  reason: 'risk' | 'rate' | null;
  borrowerId: string;
}

/**
 * A Castlegate offer for new savers: the normal rate plus a point for a
 * fortnight. The rate is fixed when the offer starts — it is an advertised
 * price, not a formula — so a mid-offer review does not move it.
 */
export interface RivalOffer {
  startDay: number;
  endDay: number;
  rateBps: number;
}

/**
 * Castlegate's machinery in the world state: its own random stream, the
 * running offer, and the season's joiner and leaver tallies that the next
 * review judges. The review counters reset each review; they count midnight
 * decisions, the same unit as the town's last-night joiner and leaver totals.
 */
export interface RivalState {
  prng: PrngState;
  /** Castlegate's lending stream: every off-screen interview, term and
   *  stress draw the society makes. Dedicated so that the town's lending
   *  behaviour never perturbs the player's streams or the society's own
   *  review rolls. */
  loanPrng: PrngState;
  offer: RivalOffer | null;
  seasonJoiners: { savings: number; current: number };
  seasonLeavers: { savings: number; current: number };
  loans: RivalLoan[];
  nextLoanNumber: number;
  loanApplications: RivalLoanApplication[];
  /** The season's lending evidence the loan-rate review judges: residents
   *  banking with Castlegate who borrowed from the player instead, against
   *  the player's own customers who borrowed from Castlegate. Home-bank
   *  borrowing counts neither way — only the poaching margin matters.
   *  Tallied at origination and reset each review. */
  seasonLending: {
    castlegateCustomersBorrowedFromYou: number;
    yourCustomersBorrowedFromCastlegate: number;
  };
}

export function createRivalState(seed: number): RivalState {
  return {
    prng: { state: (seed ^ 0x9e3779b9) >>> 0 },
    loanPrng: { state: (seed ^ 0x27d4eb2f) >>> 0 },
    offer: null,
    seasonJoiners: { savings: 0, current: 0 },
    seasonLeavers: { savings: 0, current: 0 },
    loans: [],
    nextLoanNumber: 1,
    loanApplications: [],
    seasonLending: {
      castlegateCustomersBorrowedFromYou: 0,
      yourCustomersBorrowedFromCastlegate: 0,
    },
  };
}

/** The savings rate the player's own customers measure against: the offer
 * rate while one runs, the normal rate otherwise. Castlegate's existing
 * customers are not offered the deal, so joining is always judged against
 * the normal rate. */
export function rivalSavingsRateForLeavers(
  savingsRateBps: number,
  offer: RivalOffer | null,
  day: number,
): number {
  if (offer !== null && day >= offer.startDay && day < offer.endDay) return offer.rateBps;
  return savingsRateBps;
}

/** The review judgement for one product: whether Castlegate is losing to the
 * player this season. Net joiners must reach whichever is larger of the
 * people floor and the account share. */
export function reviewIsLosing(netJoiners: number, playerAccounts: number): boolean {
  const threshold = Math.max(
    RIVAL_RULES.losingMinPeople,
    Math.ceil(RIVAL_RULES.losingAccountShare * playerAccounts),
  );
  return netJoiners >= threshold;
}

export type ReviewMove = 'raise' | 'cut' | 'hold';

/** What one review decides for one price, given the season, the economy and
 * both sides' prices. The revision after the first measurement: Castlegate
 * only competes when it is losing on price — losing on service alone it
 * holds, because a better rate cannot win back customers who left for better
 * service. When it is not losing, competitive positions relax back toward the
 * society's normal terms in any economy, and in a weak economy a comfortable
 * society at or beyond its normal terms shaves costs further. The mirror for
 * the fee: competition is a cut, relaxation is a rise, because the attractive
 * direction for a fee is down. The sleepy act chance is rolled by the caller,
 * so a hold here is a rule hold, not a sleepy one. */
export function reviewDecision(
  direction: 'rate' | 'fee',
  losing: boolean,
  economyWeak: boolean,
  playerPrice: number,
  rivalPrice: number,
  normalPrice: number,
): ReviewMove {
  const competitiveMove: ReviewMove = direction === 'rate' ? 'raise' : 'cut';
  const relaxMove: ReviewMove = direction === 'rate' ? 'cut' : 'raise';
  const playerWinsPrice =
    direction === 'rate' ? playerPrice > rivalPrice : playerPrice < rivalPrice;
  if (losing) return playerWinsPrice ? competitiveMove : 'hold';
  const onCompetitiveSideOfNormal =
    direction === 'rate' ? rivalPrice > normalPrice : rivalPrice < normalPrice;
  if (onCompetitiveSideOfNormal) return relaxMove;
  const atOrBeyondNormal =
    direction === 'rate' ? rivalPrice <= normalPrice : rivalPrice >= normalPrice;
  if (economyWeak && atOrBeyondNormal) return relaxMove;
  return 'hold';
}

/**
 * What one season's loan-rate review decides for the low band — the
 * competitive frontline, the advertised figure residents see. Mirroring the
 * savings review: the society only competes when it is losing borrowers to
 * the player AND the player is cheaper on the advertised comparison; when it
 * is not losing it eases a below-normal rate back up, and in a weak economy
 * it prices more carefully still. The medium band is never the advertised
 * comparison, so competition never cuts it — it moves only through the
 * easing and weak-economy rules, which this same verdict serves since both
 * are raises. A hold here is a rule hold; the sleepy roll is the caller's.
 */
export function loanReviewDecision(
  losing: boolean,
  economyWeak: boolean,
  playerRateBps: number,
  rivalRateBps: number,
  normalRateBps: number,
): ReviewMove {
  if (losing) return playerRateBps < rivalRateBps ? 'cut' : 'hold';
  if (rivalRateBps < normalRateBps) return 'raise';
  // The weak-economy response is a priced risk premium, not a ratchet: the
  // society lends more carefully by pricing one step over its normal rate,
  // and a band already carrying that premium needs no further move — without
  // the gate a soft half-year would walk every band to its ceiling.
  if (economyWeak && rivalRateBps < normalRateBps + RIVAL_RULES.loanStepBps) return 'raise';
  return 'hold';
}

/** Applies one loan-rate review move within the band's town-data bounds;
 *  returns the new value. Steps are a quarter point, mirroring the savings
 *  step. */
export function applyLoanReviewMove(
  value: number,
  move: ReviewMove,
  minBps: number,
  maxBps: number,
): number {
  const step = RIVAL_RULES.loanStepBps;
  const next = move === 'raise' ? value + step : move === 'cut' ? value - step : value;
  return Math.min(maxBps, Math.max(minBps, next));
}

/** Applies one review move within the bounds; returns the new value. */
export function applyReviewMove(
  value: number,
  move: ReviewMove,
  direction: 'rate' | 'fee',
): number {
  if (direction === 'rate') {
    const step = RIVAL_RULES.savingsStepBps;
    const next = move === 'raise' ? value + step : move === 'cut' ? value - step : value;
    return Math.min(RIVAL_RULES.savingsMaxBps, Math.max(RIVAL_RULES.savingsMinBps, next));
  }
  const step = RIVAL_RULES.feeStepPence;
  const next = move === 'raise' ? value + step : move === 'cut' ? value - step : value;
  return Math.min(RIVAL_RULES.feeMaxPence, Math.max(RIVAL_RULES.feeMinPence, next));
}

/** Whether the sleepy society acts on a triggered review this time. The draw
 * comes from Castlegate's own stream, so nothing else's randomness changes. */
export function rollReviewActs(state: RivalState): boolean {
  return nextPrng(state.prng) < RIVAL_RULES.reviewActChance;
}

/** The nightly offer inception roll. Offers cannot start while one runs, so
 * the caller only asks when none is active. */
export function rollOfferStarts(state: RivalState): boolean {
  return nextPrng(state.prng) < RIVAL_RULES.offerNightlyChance;
}

/** Starts an offer at the current normal rate plus the premium, running for
 * the offer duration from today. */
export function startOffer(startDay: number, normalRateBps: number): RivalOffer {
  return {
    startDay,
    endDay: startDay + RIVAL_RULES.offerDurationDays,
    rateBps: normalRateBps + RIVAL_RULES.offerPremiumBps,
  };
}

/** Measurement support for the offer experiment: starts an offer through the
 * same machinery the nightly scheduler uses, standing in for a game that
 * happens to draw one. The driver never calls this in normal play. */
export function forceRivalOffer(state: RivalState, startDay: number, normalRateBps: number): void {
  state.offer = startOffer(startDay, normalRateBps);
}
