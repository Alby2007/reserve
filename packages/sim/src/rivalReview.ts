/** Pure seasonal review rules for Castlegate's deposit prices and loan rates.
 * Extracted from the rival state/offer module so the decision logic stays
 * independent of the society's stored state and scheduler rolls. */
import { RIVAL_RULES } from './constants.js';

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
 * both sides' prices. Castlegate only competes when it is losing on price —
 * losing on service alone it holds, because a better rate cannot win back
 * customers who left for better service. When it is not losing, prices relax
 * one step back toward the society's normal terms: competitive positions in
 * any economy, and downturn positions once the economy is no longer weak. In
 * a weak economy a comfortable society at or inside the downturn gate shaves
 * costs further, but never beyond weakEconomyMaxSteps past normal. The gate
 * is a decision rule rather than a state clamp: a price already beyond it is
 * neither shaved further nor recovered while the weakness lasts. The mirror
 * for the fee: competition and recovery are cuts, relaxation and shaving are
 * rises, because the attractive direction for a fee is down. The sleepy act
 * chance is rolled by the caller, so a hold here is a rule hold, not a sleepy
 * one. */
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
  const onDownturnSideOfNormal =
    direction === 'rate' ? rivalPrice < normalPrice : rivalPrice > normalPrice;
  if (!economyWeak && onDownturnSideOfNormal) return competitiveMove;
  const steps = direction === 'rate' ? RIVAL_RULES.savingsStepBps : RIVAL_RULES.feeStepPence;
  const distance = RIVAL_RULES.weakEconomyMaxSteps * steps;
  const insideDownturnGate =
    direction === 'rate'
      ? rivalPrice > normalPrice - distance
      : rivalPrice < normalPrice + distance;
  if (economyWeak && insideDownturnGate) return relaxMove;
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
