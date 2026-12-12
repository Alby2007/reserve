import {
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  CUSTOMER_ARRIVAL_WEIGHTED_MINUTES,
  CUSTOMER_PEAK_END_MINUTE,
  CUSTOMER_PEAK_START_MINUTE,
  RIVAL_CURRENT_ACCOUNT_FEE_PENCE,
  BANK_RUN_RULES,
} from './constants.js';
import { TOWN_LIVELIHOOD_MIXES } from './livelihoods.js';
import { processLocalEconomyMidnight } from './localEconomy.js';
import { isBankTrading, isBranchTrading } from './opening.js';
import { nextPrng } from './prng.js';
import { drawPerson } from './people.js';
import { getPlotDefinition } from './plots.js';
import { worldTimeAtTick } from './time.js';
import { trustAppealFactor } from './trust.js';
import type { DepositProduct, Person, Personality, TownServiceHistoryDay, World } from './world.js';

export { trustAppealFactor } from './trust.js';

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

function highestTradingPlotJoinerFactor(world: World): number {
  return world.branches.reduce(
    (highest, branch) =>
      isBranchTrading(branch)
        ? Math.max(highest, getPlotDefinition(branch.plotId).joinerFactor)
        : highest,
    0,
  );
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
    : (RIVAL_CURRENT_ACCOUNT_FEE_PENCE - world.currentAccountFeePence) / 100;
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

function blendedPricePart(world: World, product: DepositProduct): number {
  return 0.9 * productPricePart(world, product) + 0.1 * personPricePart(world, product, 'bargain');
}

export function getTownAppeal(
  world: World,
  product: DepositProduct = 'savings',
): TownAppealSummary {
  const service = townServiceSummary(world.town.serviceHistory);
  const price = productPricePart(world, product);
  const trustFactor = trustAppealFactor(world.town.trust);
  return {
    ...service,
    price,
    trustFactor,
    appeal: blendedPricePart(world, product) * service.service * trustFactor,
  };
}

export function expectedJoiners(world: World, product: DepositProduct = 'savings'): number {
  if (!world.services[product] || !isBankTrading(world)) return 0;
  const castlegate = world.town.population - world.savingsAccounts.length;
  return (
    castlegate *
    0.004 *
    getTownAppeal(world, product).appeal *
    highestTradingPlotJoinerFactor(world)
  );
}

function moodFactor(mood: number): number {
  return mood >= 50 ? 1 : mood >= 25 ? 2 : 4;
}

function accountLeaverChance(world: World, account: World['savingsAccounts'][number]): number {
  const appeal =
    personPricePart(world, account.product, account.person.personality) *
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

/** Nightly trust loss for a visible withdrawal queue, in proportion to how far
 * yesterday's peak passed the threshold, capped per night. */
export function queueTrustLoss(peak: number): number {
  const { queueThreshold, queueTrustCostPerPerson, queueTrustCostCapPerNight } = BANK_RUN_RULES;
  if (peak <= queueThreshold) return 0;
  return Math.min(queueTrustCostCapPerNight, (peak - queueThreshold) * queueTrustCostPerPerson);
}

export function expectedLeavers(world: World, product: DepositProduct = 'savings'): number {
  let expected = 0;
  for (const chance of leaverChances(world, product).values()) expected += chance;
  return expected;
}

function roundByChance(world: World, value: number): number {
  const whole = Math.floor(value);
  return whole + (nextPrng(world.prng) < value - whole ? 1 : 0);
}

function randomArrivalMinute(world: World): number {
  const draw = nextPrng(world.prng) * CUSTOMER_ARRIVAL_WEIGHTED_MINUTES;
  let cursor = 0;
  for (
    let minute = CUSTOMER_ARRIVAL_START_MINUTE;
    minute < CUSTOMER_ARRIVAL_END_MINUTE;
    minute += 1
  ) {
    const peak = minute >= CUSTOMER_PEAK_START_MINUTE && minute < CUSTOMER_PEAK_END_MINUTE;
    cursor += peak ? 2 : 1;
    if (draw < cursor) return minute;
  }
  return CUSTOMER_ARRIVAL_END_MINUTE - 1;
}

export type DayKind = 'payday' | 'market' | 'normal';

/** Day-of-week kind by day number; the first day is day 1. */
export function dayKind(day: number): DayKind {
  const dayOfWeek = day % 7;
  return dayOfWeek === 5 ? 'payday' : dayOfWeek === 3 ? 'market' : 'normal';
}

/** Visit-frequency multiplier for the day kind and today's weather. */
export function visitDayMultiplier(world: World): number {
  const { day } = worldTimeAtTick(world.tick);
  const kindMultiplier = dayKind(day) === 'payday' ? 1.4 : dayKind(day) === 'market' ? 1.15 : 0.9;
  return kindMultiplier * (world.weather.today === 'fine' ? 1.05 : 0.75);
}

function drawJoinerPerson(world: World, product: DepositProduct): Person {
  const normal = productPricePart(world, product);
  const bargain = personPricePart(world, product, 'bargain');
  return drawPerson(
    world.prng,
    {
      ordinary: 60 * normal,
      loyal: 10 * normal,
      bargain: 10 * bargain,
      impatient: 10 * normal,
      worrier: 10 * normal,
    },
    world.livelihoodPrng,
    TOWN_LIVELIHOOD_MIXES[world.town.id],
  );
}

function rollLeavers(world: World, product: DepositProduct): number {
  const chances = leaverChances(world, product);
  let leavers = 0;
  for (const account of world.savingsAccounts) {
    const chance = chances.get(account.id);
    if (chance === undefined) continue;
    if (nextPrng(world.prng) < chance) {
      account.leaving = true;
      leavers += 1;
    }
  }
  return leavers;
}

/**
 * Nightly trust loss for a day with refused withdrawals, scaled to the share
 * of attempts refused rather than the raw count: a handful of refusals in a
 * busy bank barely registers, while refusing everyone is catastrophic. The
 * loss is the refused percentage of all withdrawal attempts, ceiled, capped
 * at 30, never zero when anyone was refused. Integer arithmetic throughout.
 */
export function refusalTrustLoss(served: number, refused: number): number {
  if (refused <= 0) return 0;
  const attempts = served + refused;
  return Math.min(30, Math.ceil((100 * refused) / attempts));
}

/**
 * Nightly trust gain for a clean day — no refusals — while the bank trades.
 * The fast tiers (6 below the panic line at 30, then 3 up to 70, then 1) are
 * for banks actually recovering from refusals: they apply only while a refusal
 * is still recent — within the last 28 days — and the bank visibly pays out.
 * Every other clean day keeps the original rule, 4 below 30 otherwise 1, so a
 * healthy bank's early-game trust dynamics are unchanged.
 */
export function cleanDayTrustGain(
  trust: number,
  served: number,
  daysSinceLastRefusal: number | null,
): number {
  const recovering = daysSinceLastRefusal !== null && daysSinceLastRefusal <= 28;
  if (recovering && served > 0) {
    if (trust < 30) return 6;
    if (trust < 70) return 3;
    return 1;
  }
  return trust < 30 ? 4 : 1;
}

/** Runs the nightly town switching rules after daily figures have rolled over. */
export function processTownMidnight(world: World): void {
  world.weather.today = world.weather.tomorrow;
  world.weather.tomorrow = nextPrng(world.prng) < 0.85 ? 'fine' : 'bad';
  // Fixed midnight draw order: legacy weather draw first, then exactly one
  // independent local-economy transition draw, then the town switching draws.
  processLocalEconomyMidnight(world);

  const yesterday = world.customerFiguresYesterday;
  const today = worldTimeAtTick(world.tick).day;
  if (yesterday.withdrawalsRefused > 0) {
    world.town.trust = Math.max(
      0,
      world.town.trust -
        refusalTrustLoss(yesterday.withdrawalsServed, yesterday.withdrawalsRefused),
    );
    world.town.lastRefusalDay = today;
  } else if (isBankTrading(world)) {
    const daysSince = world.town.lastRefusalDay === null ? null : today - world.town.lastRefusalDay;
    world.town.trust = Math.min(
      100,
      world.town.trust +
        cleanDayTrustGain(world.town.trust, yesterday.withdrawalsServed, daysSince),
    );
  }

  // A visible queue of people taking money out costs trust in proportion to
  // how far yesterday's peak passed the threshold, on top of any refusal cost.
  const queueLoss = queueTrustLoss(world.closingQueuePeakYesterday);
  if (queueLoss > 0) {
    world.town.trust = Math.max(0, world.town.trust - queueLoss);
  }

  const counterVisits =
    yesterday.served + yesterday.gaveUp + yesterday.turnedAway + yesterday.unservedAtClosing;
  if (counterVisits > 0) {
    world.town.serviceHistory.push({
      served: yesterday.served,
      gaveUp: yesterday.gaveUp,
      turnedAway: yesterday.turnedAway,
      unservedAtClosing: yesterday.unservedAtClosing,
      totalWaitMinutes: yesterday.totalWaitMinutes,
    });
    world.town.serviceHistory = world.town.serviceHistory.slice(-3);
  }

  const products = ['savings', 'current'] as const;
  const joinersByProduct = { savings: 0, current: 0 };
  const leaversByProduct = { savings: 0, current: 0 };
  for (const product of products) {
    const joinerExpectation = expectedJoiners(world, product);
    joinersByProduct[product] =
      joinerExpectation === 0 ? 0 : roundByChance(world, joinerExpectation);

    leaversByProduct[product] = rollLeavers(world, product);
  }

  // Bank-run state: tonight counts as a trigger when at least a tenth of all
  // accounts — and at least a handful in absolute terms — decided to leave,
  // or yesterday's closing queue passed the threshold. One closure in a small
  // new bank is not a run. Two consecutive days below both clear it.
  const totalLeavers = leaversByProduct.savings + leaversByProduct.current;
  const leaverShare =
    world.savingsAccounts.length === 0 ? 0 : totalLeavers / world.savingsAccounts.length;
  const queueOver = world.closingQueuePeakYesterday > BANK_RUN_RULES.queueThreshold;
  if (
    (leaverShare >= 0.1 && totalLeavers >= BANK_RUN_RULES.leaverWaveMinimumAccounts) ||
    queueOver
  ) {
    world.bankRun.active = true;
    world.bankRun.calmDays = 0;
  } else if (world.bankRun.active) {
    world.bankRun.calmDays += 1;
    if (world.bankRun.calmDays >= 2) {
      world.bankRun.active = false;
      world.bankRun.calmDays = 0;
    }
  }

  for (const account of world.savingsAccounts) {
    if (account.mood < 70) account.mood += 1;
  }

  world.town.lastNightJoiners = joinersByProduct.savings + joinersByProduct.current;
  world.town.lastNightLeavers = leaversByProduct.savings + leaversByProduct.current;
  world.town.lastNightJoinersByProduct = joinersByProduct;
  world.town.lastNightLeaversByProduct = leaversByProduct;
  world.town.pendingVisits = [];
  for (const product of products) {
    for (let index = 0; index < joinersByProduct[product]; index += 1) {
      world.town.pendingVisits.push({
        kind: 'joiner',
        product,
        accountId: null,
        person: drawJoinerPerson(world, product),
        minute: randomArrivalMinute(world),
      });
    }
  }
  for (const account of world.savingsAccounts) {
    // Booked accounts arrive as collection visits on collectDay instead of
    // their normal visit. Leavers keep exactly the arrival-minute draw they
    // would have used — one per day as in main — so the draw sequence is
    // unchanged for them whether booked or not. Holders have no midnight
    // draw in main; their collection uses one minute draw per collection
    // day here, the same arrival-time mechanism.
    const today2 = worldTimeAtTick(world.tick).day;
    const booking = world.branches
      .flatMap((branch) => branch.withdrawalBookings)
      .find((candidate) => candidate.accountId === account.id && candidate.collectDay <= today2);
    if (booking !== undefined) {
      world.town.pendingVisits.push({
        kind: 'collection',
        product: account.product,
        accountId: account.id,
        person: account.person,
        minute: randomArrivalMinute(world),
      });
      continue;
    }
    if (!account.leaving) continue;
    if (
      world.branches.some((branch) =>
        branch.withdrawalBookings.some((candidate) => candidate.accountId === account.id),
      )
    )
      continue;
    world.town.pendingVisits.push({
      kind: 'leaver',
      product: account.product,
      accountId: account.id,
      person: account.person,
      minute: randomArrivalMinute(world),
    });
  }
}
