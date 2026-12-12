import { RIVAL_RULES } from './constants.js';
import { nextPrng, type PrngState } from './prng.js';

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
}

export const TOWN_RIVALS: Record<'ashcombe', RivalTerms> = {
  ashcombe: {
    name: 'Castlegate Building Society',
    savingsRateBps: 200,
    currentAccountFeePence: 100,
  },
};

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
  offer: RivalOffer | null;
  seasonJoiners: { savings: number; current: number };
  seasonLeavers: { savings: number; current: number };
}

export function createRivalState(seed: number): RivalState {
  return {
    prng: { state: (seed ^ 0x9e3779b9) >>> 0 },
    offer: null,
    seasonJoiners: { savings: 0, current: 0 },
    seasonLeavers: { savings: 0, current: 0 },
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

/** The driver behind one log line, in words the panel can echo in the
 * season summary. */
export type LogDriver = 'price' | 'service' | 'worry' | 'mood' | 'trust';

export type TownLogKind = 'joined' | 'left' | 'moved' | 'castlegate';

/**
 * One line in the town log. The text is written when the line is made; the
 * structured fields are what the season summary counts. `amountPence` is
 * present on moved and left lines — the measurement reads it back for the drain
 * attribution, but the panel never shows it.
 */
export interface TownLogEntry {
  day: number;
  kind: TownLogKind;
  product: 'savings' | 'current' | null;
  personName: string | null;
  driver: LogDriver | null;
  amountPence: number | null;
  text: string;
}

export function pushLogLine(log: TownLogEntry[], entry: TownLogEntry): TownLogEntry[] {
  return [entry, ...log].slice(0, RIVAL_RULES.logKeepLines);
}

function productWord(product: 'savings' | 'current'): string {
  return product === 'savings' ? 'savings' : 'current';
}

/** Deterministic wording variety: the line picks its phrasing by day and
 * name rather than any random draw, so the log never perturbs a stream. */
function variant(day: number, name: string, count: number): number {
  let hash = day;
  for (let index = 0; index < name.length; index += 1) hash = (hash + name.charCodeAt(index)) | 0;
  return Math.abs(hash) % count;
}

const JOINER_REASONS: Record<string, string[]> = {
  price: ['Your rate beats theirs.', 'Your price is the better deal.', 'You pay the better rate.'],
  service: ['Word is the counter treats people well.', 'People say the service is good.'],
  trust: ['People trust the bank.', "The bank's good name did it."],
};

const LEAVER_REASONS: Record<string, string[]> = {
  price: [
    "Castlegate's rate is better.",
    'The price is better at Castlegate.',
    'Castlegate pays more.',
  ],
  service: ['The service here has worn thin.', 'Too much waiting at the counter.'],
  worry: ['People are worried about the bank.', 'Talk about the bank has frightened them.'],
  mood: ['They have not been happy here.', 'Their own experience did it.'],
};

/** One joined line: "Mary Webb opened a savings account. Your rate beats
 * Castlegate's." */
export function joinerLogText(
  day: number,
  personName: string,
  product: 'savings' | 'current',
  driver: LogDriver,
): string {
  const reasons = JOINER_REASONS[driver] ?? JOINER_REASONS['price']!;
  const reason = reasons[variant(day, personName, reasons.length)]!;
  return `Day ${day}: ${personName} opened a ${productWord(product)} account. ${reason}`;
}

export function leaverLogText(
  day: number,
  personName: string,
  product: 'savings' | 'current',
  driver: LogDriver,
): string {
  const reasons = LEAVER_REASONS[driver] ?? LEAVER_REASONS['price']!;
  const reason = reasons[variant(day, personName, reasons.length)]!;
  return `Day ${day}: ${personName} closed a ${productWord(product)} account. ${reason}`;
}

export function movedLogText(day: number, personName: string): string {
  return `Day ${day}: ${personName} moved part of their savings to Castlegate.`;
}

/** A driver summary phrase for the season line: "Most who left mentioned
 * Castlegate's better rate." */
export function driverMentionPhrase(driver: LogDriver, kind: 'left' | 'joined'): string {
  if (driver === 'price') {
    return kind === 'left' ? "Castlegate's better rate" : 'your better rate';
  }
  if (driver === 'service') return kind === 'left' ? 'the service' : 'the good service';
  if (driver === 'worry') return 'worry about the bank';
  if (driver === 'trust') return "the bank's good name";
  return 'their own experience';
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
