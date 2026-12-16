import {
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  CUSTOMER_ARRIVAL_WEIGHTED_MINUTES,
  CUSTOMER_PEAK_END_MINUTE,
  CUSTOMER_PEAK_START_MINUTE,
  BANK_RUN_RULES,
  RIVAL_RULES,
} from './constants.js';
import {
  rivalSavingsRateForLeavers,
  rollOfferStarts,
  rollReviewActs,
  startOffer,
  TOWN_RIVALS,
} from './rival.js';
import {
  applyLoanReviewMove,
  applyReviewMove,
  loanReviewDecision,
  reviewDecision,
  reviewIsLosing,
} from './rivalReview.js';
import { pushLogLine } from './townLog.js';
import {
  blendedPricePart,
  leaverChances,
  personPricePart,
  productPricePart,
  townServiceSummary,
  type TownAppealSummary,
} from './townAppeal.js';
import { processLocalEconomyMidnight } from './localEconomy.js';
import { isBankTrading, isBranchTrading } from './opening.js';
import { nextPrng } from './prng.js';
import { processResidentArrivalsMidnight, type Resident } from './residents.js';
import { getPlotDefinition } from './plots.js';
import { worldTimeAtTick } from './time.js';
import { trustAppealFactor } from './trust.js';
import type { DepositProduct, Person, World } from './world.js';

export { trustAppealFactor } from './trust.js';
export {
  currentFeeAppeal,
  expectedLeavers,
  joinerDriver,
  leaverCapShare,
  leaverChances,
  leaverDriver,
  leaverPricePart,
  personPricePart,
  productPricePart,
  savingsRateAppeal,
  townServiceSummary,
  type TownAppealSummary,
  type TownServiceSummary,
} from './townAppeal.js';

function highestTradingPlotJoinerFactor(world: World): number {
  return world.branches.reduce(
    (highest, branch) =>
      isBranchTrading(branch)
        ? Math.max(highest, getPlotDefinition(branch.plotId).joinerFactor)
        : highest,
    0,
  );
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
  // The pool of potential joiners is every resident who does not already hold
  // this product with you — the whole Castlegate side plus your own customers
  // yet to open the second product. At the start that is the whole town,
  // exactly as the retired population-minus-accounts arithmetic began.
  const held = holdingsIndex(world);
  const eligible = world.town.residents.filter(
    (resident) => !holdsProduct(held, product, resident),
  ).length;
  return (
    eligible * 0.004 * getTownAppeal(world, product).appeal * highestTradingPlotJoinerFactor(world)
  );
}

/** Nightly trust loss for a visible withdrawal queue, in proportion to how far
 * yesterday's peak passed the threshold, capped per night. */
export function queueTrustLoss(peak: number): number {
  const { queueThreshold, queueTrustCostPerPerson, queueTrustCostCapPerNight } = BANK_RUN_RULES;
  if (peak <= queueThreshold) return 0;
  return Math.min(queueTrustCostCapPerNight, (peak - queueThreshold) * queueTrustCostPerPerson);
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

/**
 * The weight one resident carries in tonight's joiner pick for a product.
 * The retired invented-person draw weighted personality by population base
 * times price tilt; the register's candidates already exist in population
 * proportions, so only the price tilt belongs in the per-person weight —
 * bargain-hunters are pulled hardest when the price is good, exactly as
 * before. Pure and draw-free.
 */
function joinerPickWeight(
  world: World,
  product: DepositProduct,
  personality: Person['personality'],
): number {
  return personality === 'bargain'
    ? personPricePart(world, product, 'bargain')
    : productPricePart(world, product);
}

/**
 * Whether a resident can be picked for a joiner visit of this product at all:
 * Castlegate residents, who switch banks when their account opens, and your
 * own residents who do not yet hold this product — the second-product opening
 * the register makes possible, which changes nothing about their bank. One
 * person holds at most one account per product.
 */
export function canJoinProduct(world: World, product: DepositProduct, resident: Resident): boolean {
  return !world.savingsAccounts.some(
    (account) => account.residentId === resident.id && account.product === product,
  );
}

/** The same question with the account book pre-indexed — the midnight joiner
 *  flow asks it once per resident per pick, where the naive scan would square
 *  the town inside a single night. Keys are `residentId|product`. The lookup
 *  is identical to `canJoinProduct`, never a different rule. */
function holdingsIndex(world: World): Set<string> {
  const held = new Set<string>();
  for (const account of world.savingsAccounts) {
    held.add(`${account.residentId}|${account.product}`);
  }
  return held;
}

function holdsProduct(
  held: ReadonlySet<string>,
  product: DepositProduct,
  resident: Resident,
): boolean {
  return held.has(`${resident.id}|${product}`);
}

/**
 * Pick tonight's joiner from the register: a weighted draw without
 * replacement across the night's picks (the caller excludes residents already
 * picked tonight). Consumes exactly one generator draw per pick. Returns null
 * only when nobody is eligible — a whole town banking with you, or every
 * eligible resident already picked tonight.
 */
export function pickJoinerResident(
  world: World,
  product: DepositProduct,
  excludedIds: ReadonlySet<string>,
): Resident | null {
  const candidates: Resident[] = [];
  const weights: number[] = [];
  let total = 0;
  const held = holdingsIndex(world);
  for (const resident of world.town.residents) {
    if (excludedIds.has(resident.id)) continue;
    if (holdsProduct(held, product, resident)) continue;
    const weight = joinerPickWeight(world, product, resident.person.personality);
    candidates.push(resident);
    weights.push(weight);
    total += weight;
  }
  if (candidates.length === 0 || total <= 0) return null;
  let draw = nextPrng(world.prng) * total;
  for (let index = 0; index < candidates.length; index += 1) {
    draw -= weights[index] ?? 0;
    if (draw < 0) return candidates[index] ?? null;
  }
  return candidates[candidates.length - 1] ?? null;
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

  // Castlegate. The season tallies accumulate tonight's decisions first, then
  // the review judges the season just ended: reviews happen on season
  // boundaries, days 7, 14, 21 and so on. All of Castlegate's own rolls draw
  // from its dedicated stream, so the society's behaviour never perturbs the
  // town's randomness.
  world.town.rival.seasonJoiners.savings += joinersByProduct.savings;
  world.town.rival.seasonJoiners.current += joinersByProduct.current;
  world.town.rival.seasonLeavers.savings += leaversByProduct.savings;
  world.town.rival.seasonLeavers.current += leaversByProduct.current;
  if (today % RIVAL_RULES.reviewPeriodDays === 0) {
    const economyWeak =
      world.localEconomy.condition === 'soft' || world.localEconomy.condition === 'slump';
    const savingsAccounts = world.savingsAccounts.filter(
      (account) => account.product === 'savings',
    ).length;
    const currentAccounts = world.savingsAccounts.length - savingsAccounts;
    const savingsLosing = reviewIsLosing(
      world.town.rival.seasonJoiners.savings - world.town.rival.seasonLeavers.savings,
      savingsAccounts,
    );
    const normalTerms = TOWN_RIVALS[world.town.id];
    const savingsMove = reviewDecision(
      'rate',
      savingsLosing,
      economyWeak,
      world.savingsRateBps,
      world.town.rivalSavingsRateBps,
      normalTerms.savingsRateBps,
    );
    if (savingsMove !== 'hold' && rollReviewActs(world.town.rival)) {
      const before = world.town.rivalSavingsRateBps;
      const after = applyReviewMove(before, savingsMove, 'rate');
      if (after !== before) {
        world.town.rivalSavingsRateBps = after;
        const pct = (after / 100).toFixed(2).replace(/\.?0+$/, '');
        world.town.log = pushLogLine(world.town.log, {
          day: today,
          kind: 'castlegate',
          product: null,
          personName: null,
          driver: null,
          amountPence: null,
          text: `Day ${today}: Castlegate ${savingsMove === 'raise' ? 'raised' : 'cut'} its savings rate to ${pct}%.`,
        });
      }
    }
    const feeLosing = reviewIsLosing(
      world.town.rival.seasonJoiners.current - world.town.rival.seasonLeavers.current,
      currentAccounts,
    );
    const feeMove = reviewDecision(
      'fee',
      feeLosing,
      economyWeak,
      world.currentAccountFeePence,
      world.town.rivalCurrentAccountFeePence,
      normalTerms.currentAccountFeePence,
    );
    if (feeMove !== 'hold' && rollReviewActs(world.town.rival)) {
      const before = world.town.rivalCurrentAccountFeePence;
      const after = applyReviewMove(before, feeMove, 'fee');
      if (after !== before) {
        world.town.rivalCurrentAccountFeePence = after;
        const pounds = (after / 100).toFixed(2).replace(/\.?0+$/, '');
        world.town.log = pushLogLine(world.town.log, {
          day: today,
          kind: 'castlegate',
          product: null,
          personName: null,
          driver: null,
          amountPence: null,
          text: `Day ${today}: Castlegate ${feeMove === 'raise' ? 'raised' : 'cut'} its current account fee to £${pounds}.`,
        });
      }
    }
    // The loan-rate review mirrors the savings one, at the same meeting.
    // The trigger is the poaching margin among the season's borrowers, the
    // comparison is the advertised low-band figures residents see, and the
    // competitive cut lands on the low band — the frontline. The medium band
    // never faces that comparison, so it moves only through the easing and
    // weak-economy rules; each band is its own price, moving at most one
    // step, exactly as the savings rate and the fee each move at most one.
    const loanLosing = reviewIsLosing(
      world.town.rival.seasonLending.castlegateCustomersBorrowedFromYou -
        world.town.rival.seasonLending.yourCustomersBorrowedFromCastlegate,
      world.loans.length,
    );
    const lowMove = loanReviewDecision(
      loanLosing,
      economyWeak,
      world.loanRatesBps.low,
      world.town.rivalLoanRatesBps.low,
      normalTerms.loanLowRateBps,
    );
    if (lowMove !== 'hold' && rollReviewActs(world.town.rival)) {
      const before = world.town.rivalLoanRatesBps.low;
      const after = applyLoanReviewMove(
        before,
        lowMove,
        normalTerms.loanLowMinBps,
        normalTerms.loanLowMaxBps,
      );
      if (after !== before) {
        world.town.rivalLoanRatesBps.low = after;
        const pct = (after / 100).toFixed(2).replace(/\.?0+$/, '');
        world.town.log = pushLogLine(world.town.log, {
          day: today,
          kind: 'castlegate',
          product: null,
          personName: null,
          driver: null,
          amountPence: null,
          text: `Day ${today}: Castlegate ${lowMove === 'raise' ? 'raised' : 'cut'} its loan rate to ${pct}%.`,
        });
      }
    }
    const mediumMove = loanReviewDecision(
      false,
      economyWeak,
      world.loanRatesBps.medium,
      world.town.rivalLoanRatesBps.medium,
      normalTerms.loanMediumRateBps,
    );
    if (mediumMove !== 'hold' && rollReviewActs(world.town.rival)) {
      const before = world.town.rivalLoanRatesBps.medium;
      const after = applyLoanReviewMove(
        before,
        mediumMove,
        normalTerms.loanMediumMinBps,
        normalTerms.loanMediumMaxBps,
      );
      if (after !== before) {
        world.town.rivalLoanRatesBps.medium = after;
        const pct = (after / 100).toFixed(2).replace(/\.?0+$/, '');
        world.town.log = pushLogLine(world.town.log, {
          day: today,
          kind: 'castlegate',
          product: null,
          personName: null,
          driver: null,
          amountPence: null,
          text: `Day ${today}: Castlegate ${mediumMove === 'raise' ? 'raised' : 'cut'} its medium loan rate to ${pct}%.`,
        });
      }
    }
    world.town.rival.seasonLending = {
      castlegateCustomersBorrowedFromYou: 0,
      yourCustomersBorrowedFromCastlegate: 0,
    };
    world.town.rival.seasonJoiners = { savings: 0, current: 0 };
    world.town.rival.seasonLeavers = { savings: 0, current: 0 };
  }

  // Offers start only while none is running; an offer never interrupts itself.
  if (world.town.rival.offer === null || today >= world.town.rival.offer.endDay) {
    if (world.town.rival.offer !== null && today >= world.town.rival.offer.endDay) {
      world.town.rival.offer = null;
    }
    if (rollOfferStarts(world.town.rival)) {
      world.town.rival.offer = startOffer(today, world.town.rivalSavingsRateBps);
      const pct = (world.town.rival.offer.rateBps / 100).toFixed(2).replace(/\.?0+$/, '');
      world.town.log = pushLogLine(world.town.log, {
        day: today,
        kind: 'castlegate',
        product: null,
        personName: null,
        driver: null,
        amountPence: null,
        text: `Day ${today}: Castlegate is offering ${pct}% to new savers until day ${world.town.rival.offer.endDay}.`,
      });
    }
  }

  for (const account of world.savingsAccounts) {
    if (account.mood < 70) account.mood += 1;
  }

  world.town.lastNightJoiners = joinersByProduct.savings + joinersByProduct.current;
  world.town.lastNightLeavers = leaversByProduct.savings + leaversByProduct.current;
  world.town.lastNightJoinersByProduct = joinersByProduct;
  world.town.lastNightLeaversByProduct = leaversByProduct;
  // New residents move in before tonight's joiners are picked. One who chose
  // you at the arrival moment is coming to open their account tomorrow — the
  // choice is an intention, not an affiliation: they bank with Castlegate
  // until the account actually opens, and it is the opening that switches
  // them. Their visit is scheduled on top of the organic flow, never inside
  // it. Savings is the account a newcomer opens: it is the product every
  // bank runs from its first day.
  const appealTonight = getTownAppeal(world, 'savings').appeal;
  const arrival = processResidentArrivalsMidnight(world, appealTonight);
  const arrivalJoinerResident = arrival !== null && arrival.pickedYou ? arrival.resident : null;

  world.town.pendingVisits = [];
  const pickedTonight = new Set<string>();
  // The newcomer is coming in tomorrow regardless, so tonight's organic
  // picks leave them alone: one person never carries two joiner visits.
  if (arrivalJoinerResident !== null) pickedTonight.add(arrivalJoinerResident.id);
  for (const product of products) {
    for (let index = 0; index < joinersByProduct[product]; index += 1) {
      const joiner = pickJoinerResident(world, product, pickedTonight);
      if (joiner === null) continue;
      pickedTonight.add(joiner.id);
      world.town.pendingVisits.push({
        kind: 'joiner',
        product,
        accountId: null,
        residentId: joiner.id,
        person: joiner.person,
        minute: randomArrivalMinute(world),
      });
    }
  }
  // The newcomer is coming to open an account — but nobody walks in to open
  // one at a bank that plainly cannot open accounts tonight, the same gate
  // the organic joiner flow observes.
  if (arrivalJoinerResident !== null && world.services.savings && isBankTrading(world)) {
    world.town.pendingVisits.push({
      kind: 'joiner',
      product: 'savings',
      accountId: null,
      residentId: arrivalJoinerResident.id,
      person: arrivalJoinerResident.person,
      minute: randomArrivalMinute(world),
    });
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
        residentId: account.residentId,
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
      residentId: account.residentId,
      person: account.person,
      minute: randomArrivalMinute(world),
    });
  }

  // Rate-chasers move part of their money before they think about leaving:
  // bargain-hunting savers facing a gap of at least the rule size — against
  // the offer rate while one runs — each get a nightly chance of a part move.
  // A move is an ordinary counter withdrawal visit for a quarter to a half of
  // the balance, drawn now; the account stays open, and one account moves at
  // most once in the cooldown window. When the chance is zero the loop is
  // skipped whole, so a frozen Castlegate consumes no draws at all. The roll
  // runs after Castlegate's own midnight decisions, so rate-chasers — the
  // most attentive customers in town — respond to a new offer or an ended one
  // a night sooner than ordinary leavers do. It must run after the pending
  // visits reset above, or tonight's move visits would be wiped.
  if (RIVAL_RULES.partMoveNightlyChance > 0) {
    const effectiveRival = rivalSavingsRateForLeavers(
      world.town.rivalSavingsRateBps,
      world.town.rival.offer,
      today,
    );
    const gapBps = effectiveRival - world.savingsRateBps;
    if (gapBps >= RIVAL_RULES.partMoveGapBps) {
      const shareSpan = RIVAL_RULES.partMoveMaxShare - RIVAL_RULES.partMoveMinShare;
      for (const account of world.savingsAccounts) {
        if (account.product !== 'savings') continue;
        if (account.person.personality !== 'bargain') continue;
        if (account.leaving || account.balance <= 0) continue;
        if (
          account.lastPartMoveDay !== null &&
          today - account.lastPartMoveDay < RIVAL_RULES.partMoveCooldownDays
        )
          continue;
        if (nextPrng(world.prng) >= RIVAL_RULES.partMoveNightlyChance) continue;
        const share = RIVAL_RULES.partMoveMinShare + nextPrng(world.prng) * shareSpan;
        const amountPence = Math.max(1, Math.floor(account.balance * share));
        account.lastPartMoveDay = today;
        world.town.pendingVisits.push({
          kind: 'part-move',
          product: account.product,
          accountId: account.id,
          residentId: account.residentId,
          person: account.person,
          minute: randomArrivalMinute(world),
          amountPence,
        });
      }
    }
  }
}
