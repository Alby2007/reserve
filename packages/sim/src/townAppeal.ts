import { BANK_RUN_RULES } from './constants.js';
import { rivalSavingsRateForLeavers } from './rival.js';
import type { LogDriver } from './townLog.js';
import { worldTimeAtTick } from './time.js';
import { trustAppealFactor } from './trust.js';
import type { DepositProduct, Personality, TownServiceHistoryDay, World } from './world.js';

/**
 * The town switching arithmetic, extracted from town.ts as a leaf module: the
 * price, service and trust factors that decide who joins and who leaves, the
 * leaver chances themselves, and the driver attribution the town log reads.
 * town.ts keeps the midnight orchestration; this module is what banking.ts
 * and depositSelectors.ts can use without closing a module cycle.
 */

export interface TownServiceSummary {
  service: number;
  unhappyShare: number;
  averageWaitMinutes: number;
}

export interface TownAppealSummary extends TownServiceSummary {
  price: number;
  trustFactor: number;
  appeal: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function townServiceSummary(history: readonly TownServiceHistoryDay[]): TownServiceSummary {
  if (history.length === 0) return { service: 1.2, unhappyShare: 0, averageWaitMinutes: 0 };
  const totals = history.reduce(
    (total, day) => ({
      served: total.served + day.served,
      gaveUp: total.gaveUp + day.gaveUp,
      turnedAway: total.turnedAway + day.turnedAway,
      unservedAtClosing: total.unservedAtClosing + day.unservedAtClosing,
      totalWaitMinutes: total.totalWaitMinutes + day.totalWaitMinutes,
    }),
    { served: 0, gaveUp: 0, turnedAway: 0, unservedAtClosing: 0, totalWaitMinutes: 0 },
  );
  const visits = totals.served + totals.gaveUp + totals.turnedAway + totals.unservedAtClosing;
  const unhappyShare =
    visits === 0 ? 0 : (totals.gaveUp + totals.turnedAway + totals.unservedAtClosing) / visits;
  const averageWaitMinutes = totals.served === 0 ? 0 : totals.totalWaitMinutes / totals.served;
  const service = clamp(
    1.2 - 3 * unhappyShare - 0.02 * Math.max(0, averageWaitMinutes - 2),
    0.5,
    1.2,
  );
  return { service, unhappyShare, averageWaitMinutes };
}

export function savingsRateAppeal(playerRateBps: number, rivalRateBps: number): number {
  const points = (playerRateBps - rivalRateBps) / 100;
  return clamp(1 + 0.4 * points, 0.2, 2.5);
}

export function currentFeeAppeal(playerFeePence: number, rivalFeePence: number): number {
  const poundsDifference = (rivalFeePence - playerFeePence) / 100;
  return clamp(1 + 0.4 * poundsDifference, 0.2, 2.5);
}

function productPriceDifference(world: World, product: DepositProduct): number {
  return product === 'savings'
    ? (world.savingsRateBps - world.town.rivalSavingsRateBps) / 100
    : (world.town.rivalCurrentAccountFeePence - world.currentAccountFeePence) / 100;
}

/**
 * The price difference the player's own customers feel when deciding whether
 * to leave or move money: while Castlegate runs an offer they measure against
 * the offer rate. Castlegate's existing customers are not offered the deal,
 * so joining keeps the normal comparison above.
 */
function leaverPriceDifference(world: World, product: DepositProduct): number {
  if (product !== 'savings') return productPriceDifference(world, product);
  const day = worldTimeAtTick(world.tick).day;
  const effectiveRival = rivalSavingsRateForLeavers(
    world.town.rivalSavingsRateBps,
    world.town.rival.offer,
    day,
  );
  return (world.savingsRateBps - effectiveRival) / 100;
}

export function leaverPricePart(
  world: World,
  product: DepositProduct,
  personality: Personality,
): number {
  const multiplier = personality === 'bargain' ? 0.8 : 0.4;
  return clamp(1 + multiplier * leaverPriceDifference(world, product), 0.2, 2.5);
}

export function productPricePart(world: World, product: DepositProduct): number {
  return clamp(1 + 0.4 * productPriceDifference(world, product), 0.2, 2.5);
}

export function personPricePart(
  world: World,
  product: DepositProduct,
  personality: Personality,
): number {
  const multiplier = personality === 'bargain' ? 0.8 : 0.4;
  return clamp(1 + multiplier * productPriceDifference(world, product), 0.2, 2.5);
}

export function blendedPricePart(world: World, product: DepositProduct): number {
  return 0.9 * productPricePart(world, product) + 0.1 * personPricePart(world, product, 'bargain');
}

function moodFactor(mood: number): number {
  return mood >= 50 ? 1 : mood >= 25 ? 2 : 4;
}

function accountLeaverChance(world: World, account: World['savingsAccounts'][number]): number {
  const appeal =
    leaverPricePart(world, account.product, account.person.personality) *
    townServiceSummary(world.town.serviceHistory).service *
    trustAppealFactor(world.town.trust);
  const panic =
    account.person.personality === 'worrier'
      ? 0.008 * Math.max(0, 35 - world.town.trust)
      : 0.004 * Math.max(0, 30 - world.town.trust);
  const loyalFactor = account.person.personality === 'loyal' ? 0.4 : 1;
  return ((0.004 / (appeal * appeal)) * moodFactor(account.mood) + panic) * loyalFactor;
}

/**
 * The share of staying accounts that may decide to leave on one night. 15%
 * while trust holds at or above the floor, rising evenly to 30% at trust 0:
 * once a run has the town's ear there is no slow version of it.
 */
export function leaverCapShare(trust: number): number {
  const { leaverCapShareNormal, leaverCapShareAtZeroTrust, leaverCapTrustFloor } = BANK_RUN_RULES;
  if (trust >= leaverCapTrustFloor) return leaverCapShareNormal;
  if (trust <= 0) return leaverCapShareAtZeroTrust;
  return (
    leaverCapShareNormal +
    ((leaverCapShareAtZeroTrust - leaverCapShareNormal) * (leaverCapTrustFloor - trust)) /
      leaverCapTrustFloor
  );
}

/** Per-account leaving chances for one product, after the staying cap. */
export function leaverChances(world: World, product: DepositProduct): Map<string, number> {
  const staying = world.savingsAccounts.filter(
    (account) => account.product === product && !account.leaving,
  );
  const chances = new Map<string, number>();
  let total = 0;
  for (const account of staying) {
    const chance = accountLeaverChance(world, account);
    chances.set(account.id, chance);
    total += chance;
  }
  const cap = staying.length * leaverCapShare(world.town.trust);
  if (total > cap) {
    const scale = cap / total;
    for (const [id, chance] of chances) chances.set(id, chance * scale);
  }
  return chances;
}

export function expectedLeavers(world: World, product: DepositProduct = 'savings'): number {
  let expected = 0;
  for (const chance of leaverChances(world, product).values()) expected += chance;
  return expected;
}

/**
 * The strongest pull behind a joining decision, for the town log: the factor
 * furthest above parity among price, service and trust, or null when nothing
 * is above parity — the joining then needs no explanation. Ties break towards
 * price, the most legible reason. Deterministic — no draws.
 */
export function joinerDriver(world: World, product: DepositProduct): LogDriver | null {
  const price = productPricePart(world, product);
  const service = townServiceSummary(world.town.serviceHistory).service;
  const trustFactor = trustAppealFactor(world.town.trust);
  const pulls: Array<[LogDriver, number]> = [
    ['price', price - 1],
    ['service', service - 1],
    ['trust', trustFactor - 1],
  ];
  let best: LogDriver = 'price';
  let bestPull = -Infinity;
  for (const [driver, pull] of pulls) {
    if (pull > bestPull) {
      best = driver;
      bestPull = pull;
    }
  }
  // Nothing pulled: every factor at or below parity means the joining needs
  // no explanation, and the log does not invent one.
  if (bestPull <= 0) return null;
  return best;
}

/**
 * The largest driver behind a leaving decision, for the town log, worked out
 * by counterfactual: how much of the account's leaving chance disappears when
 * one push is neutralised, everything else held as it is. Price and service
 * neutralise to parity, worry drops the panic term and holds trust at parity,
 * mood drops the mood multiplier. The largest loss wins, or null when no
 * push explains any of the chance — the leaving then needs no explanation.
 * Ties break in a fixed order. Deterministic — no draws, as the brief requires.
 */
export function leaverDriver(
  world: World,
  account: World['savingsAccounts'][number],
): LogDriver | null {
  const serviceNow = townServiceSummary(world.town.serviceHistory).service;
  const trustNow = trustAppealFactor(world.town.trust);
  const priceNow = leaverPricePart(world, account.product, account.person.personality);
  const moodNow = moodFactor(account.mood);
  const panicNow =
    account.person.personality === 'worrier'
      ? 0.008 * Math.max(0, 35 - world.town.trust)
      : 0.004 * Math.max(0, 30 - world.town.trust);
  const loyalFactor = account.person.personality === 'loyal' ? 0.4 : 1;
  const chance = (price: number, service: number, trustF: number, mood: number, panic: number) => {
    const appeal = price * service * trustF;
    return ((0.004 / (appeal * appeal)) * mood + panic) * loyalFactor;
  };
  const base = chance(priceNow, serviceNow, trustNow, moodNow, panicNow);
  const deltas: Array<[LogDriver, number]> = [
    ['price', base - chance(Math.max(priceNow, 1), serviceNow, trustNow, moodNow, panicNow)],
    ['service', base - chance(priceNow, Math.max(serviceNow, 1), trustNow, moodNow, panicNow)],
    ['worry', base - chance(priceNow, serviceNow, Math.max(trustNow, 1), moodNow, 0)],
    ['mood', base - chance(priceNow, serviceNow, trustNow, 1, panicNow)],
  ];
  let best: LogDriver = 'price';
  let bestDelta = -Infinity;
  for (const [driver, delta] of deltas) {
    if (delta > bestDelta) {
      best = driver;
      bestDelta = delta;
    }
  }
  // Nothing pushed: every account has a small nightly chance of leaving even
  // when nothing is wrong, and the log does not invent a reason for it.
  if (bestDelta <= 0) return null;
  return best;
}
