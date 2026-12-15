import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  createWorld,
  deserialise,
  forceRivalOffer,
  hashWorld,
  joinerDriver,
  joinerLogText,
  leaverDriver,
  leaverLogText,
  postTransaction,
  pushLogLine,
  RESERVE_ANNUAL_RATE_BPS,
  reviewDecision,
  reviewIsLosing,
  RIVAL_RULES,
  rivalSavingsRateForLeavers,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type Personality,
  type TownLogEntry,
  type World,
} from '@reserve/sim';

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function stepDays(world: World, days: number): void {
  stepToTick(world, world.tick + days * 1440);
}

/** Accounts belong to real register residents now, and save validation
 *  requires the account's person copy to match the resident exactly — so a
 *  fixture that wants a bargain or worrier holder must allocate a resident
 *  who genuinely is one. Personality-selecting allocation does that; the
 *  resident's bank flips to you as a real opening would. */
function addSavingsAccount(
  world: World,
  overrides: Partial<Omit<World['savingsAccounts'][number], 'person' | 'residentId'>> = {},
  personality: Personality = 'ordinary',
): World['savingsAccounts'][number] {
  const owner = world.town.residents.find(
    (resident) =>
      resident.bank === 'castlegate' &&
      resident.person.personality === personality &&
      !world.savingsAccounts.some(
        (account) => account.residentId === resident.id && account.product === 'savings',
      ),
  );
  if (owner === undefined) {
    throw new Error(`no unbanked ${personality} resident left in the register`);
  }
  owner.bank = 'you';
  const account = {
    id: `account-${world.nextSavingsAccountNumber}`,
    product: 'savings' as const,
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(100_000),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    leaving: false,
    lastPartMoveDay: null,
    ...overrides,
  };
  world.nextSavingsAccountNumber += 1;
  // The deposit posts against reserves rather than vault cash so the fixture
  // stays valid in an unbuilt world, where branches have no vault capacity.
  postTransaction(world.ledger, world.tick, 'Test opening deposit', [
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(account.balance) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - account.balance) },
  ]);
  world.savingsAccounts.push(account);
  return account;
}

describe('review rules', () => {
  it('raises the savings rate only when losing on price', () => {
    // Losing while the player pays more: competition — raise.
    expect(reviewDecision('rate', true, false, 250, 200, 200)).toBe('raise');
    expect(reviewDecision('rate', true, true, 250, 200, 200)).toBe('raise');
    // Losing at parity or while the player pays less: service alone — hold.
    expect(reviewDecision('rate', true, false, 200, 200, 200)).toBe('hold');
    expect(reviewDecision('rate', true, true, 150, 200, 200)).toBe('hold');
    // And the hold is a rule hold: the easing branches are for a society that
    // is not losing, so a service-loss never eases the rate back either.
    expect(reviewDecision('rate', true, false, 200, 300, 200)).toBe('hold');
  });

  it('eases the savings rate back toward normal when not losing, in any economy', () => {
    // Above normal and not losing: cut one step, weak economy or not.
    expect(reviewDecision('rate', false, false, 200, 250, 200)).toBe('cut');
    expect(reviewDecision('rate', false, true, 200, 250, 200)).toBe('cut');
    // At normal in a normal economy there is nothing to do.
    expect(reviewDecision('rate', false, false, 200, 200, 200)).toBe('hold');
    // Below normal stays put in a normal economy: there is no reversion upward.
    expect(reviewDecision('rate', false, false, 200, 150, 200)).toBe('hold');
  });

  it('cuts the savings rate in a weak economy when comfortable at or below normal', () => {
    expect(reviewDecision('rate', false, true, 200, 200, 200)).toBe('cut');
    expect(reviewDecision('rate', false, true, 200, 150, 200)).toBe('cut');
    expect(reviewDecision('rate', false, false, 200, 200, 200)).toBe('hold');
  });

  it('cuts the fee only when losing on price, and mirrors the easing', () => {
    // Losing while the player charges less: competition — cut.
    expect(reviewDecision('fee', true, false, 75, 100, 100)).toBe('cut');
    // Losing at parity or above: service alone — hold.
    expect(reviewDecision('fee', true, false, 100, 100, 100)).toBe('hold');
    expect(reviewDecision('fee', true, true, 125, 100, 100)).toBe('hold');
    // Below normal and not losing: ease back up, in any economy.
    expect(reviewDecision('fee', false, false, 100, 75, 100)).toBe('raise');
    expect(reviewDecision('fee', false, true, 100, 75, 100)).toBe('raise');
    // At normal in a normal economy: hold. Above normal stays put there too.
    expect(reviewDecision('fee', false, false, 100, 100, 100)).toBe('hold');
    expect(reviewDecision('fee', false, false, 100, 125, 100)).toBe('hold');
    // Weak economy at or above normal: shave costs — raise.
    expect(reviewDecision('fee', false, true, 100, 100, 100)).toBe('raise');
    expect(reviewDecision('fee', false, true, 100, 150, 100)).toBe('raise');
  });

  it('counts as losing only when net joiners reach the threshold', () => {
    expect(reviewIsLosing(RIVAL_RULES.losingMinPeople, 0)).toBe(true);
    expect(reviewIsLosing(RIVAL_RULES.losingMinPeople - 1, 0)).toBe(false);
    // The account share dominates once the book is big enough.
    const accounts = 1000;
    const shareThreshold = Math.ceil(RIVAL_RULES.losingAccountShare * accounts);
    expect(shareThreshold).toBeGreaterThan(RIVAL_RULES.losingMinPeople);
    expect(reviewIsLosing(shareThreshold, accounts)).toBe(true);
    expect(reviewIsLosing(shareThreshold - 1, accounts)).toBe(false);
  });

  it('reviews on season boundaries: rate moves only ever land on days divisible by 7', () => {
    const world = createWorld({ seed: 11 });
    // Losing every season on price: the player pays well over the society, and
    // the net joiner tally stays topped up so every review is a genuine
    // losing-on-price trigger. Eight seasons is long enough that the sleepy
    // society acts at least once and never twice in one review.
    world.savingsRateBps = 350;
    const moveDays: number[] = [];
    let lastRate = world.town.rivalSavingsRateBps;
    let logLength = 0;
    for (let day = 1; day <= 56; day += 1) {
      world.town.rival.seasonJoiners.savings = 50;
      stepDays(world, 1);
      if (world.town.rivalSavingsRateBps !== lastRate) {
        const moveLines = world.town.log.filter(
          (entry) => entry.kind === 'castlegate' && entry.text.includes('savings rate'),
        );
        const line = moveLines.find((entry) => !moveDays.includes(entry.day));
        moveDays.push(line?.day ?? -1);
        expect(Math.abs(world.town.rivalSavingsRateBps - lastRate)).toBe(
          RIVAL_RULES.savingsStepBps,
        );
        lastRate = world.town.rivalSavingsRateBps;
      }
      logLength = world.town.log.length;
    }
    expect(logLength).toBeGreaterThan(0);
    expect(moveDays.length).toBeGreaterThan(0);
    for (const day of moveDays) expect(day % RIVAL_RULES.reviewPeriodDays).toBe(0);
    // One step per review at most: consecutive move days are at least a season apart.
    for (let index = 1; index < moveDays.length; index += 1) {
      expect(moveDays[index]! - moveDays[index - 1]!).toBeGreaterThanOrEqual(
        RIVAL_RULES.reviewPeriodDays,
      );
    }
    // Every move was a raise, since the society was always losing.
    expect(world.town.rivalSavingsRateBps).toBeGreaterThan(200);
  });

  it('a comfortable society in a weak economy cuts, never raises', () => {
    const world = createWorld({ seed: 13 });
    world.localEconomy.condition = 'soft';
    let sawCut = false;
    for (let day = 1; day <= 56; day += 1) {
      stepDays(world, 1);
    }
    if (world.town.rivalSavingsRateBps < 200) sawCut = true;
    expect(sawCut).toBe(true);
    expect(world.town.rivalSavingsRateBps).toBeLessThan(200);
    expect((200 - world.town.rivalSavingsRateBps) % RIVAL_RULES.savingsStepBps).toBe(0);
  });

  it('never moves outside the rate bounds even under sustained pressure', () => {
    const world = createWorld({ seed: 17 });
    world.savingsRateBps = 1000;
    for (let day = 1; day <= 56; day += 1) {
      world.town.rival.seasonJoiners.savings = 50;
      stepDays(world, 1);
      expect(world.town.rivalSavingsRateBps).toBeGreaterThanOrEqual(RIVAL_RULES.savingsMinBps);
      expect(world.town.rivalSavingsRateBps).toBeLessThanOrEqual(RIVAL_RULES.savingsMaxBps);
    }
  });

  it('never moves the fee outside its bounds either', () => {
    const world = createWorld({ seed: 19 });
    world.localEconomy.condition = 'slump';
    for (let day = 1; day <= 56; day += 1) {
      stepDays(world, 1);
      expect(world.town.rivalCurrentAccountFeePence).toBeGreaterThanOrEqual(
        RIVAL_RULES.feeMinPence,
      );
      expect(world.town.rivalCurrentAccountFeePence).toBeLessThanOrEqual(RIVAL_RULES.feeMaxPence);
    }
  });

  it('losing on service alone never raises: the price condition gates competition', () => {
    const world = createWorld({ seed: 23 });
    // The player pays exactly what Castlegate pays, so the society can never be
    // losing on price however many savers switch for the counter's sake.
    expect(world.savingsRateBps).toBe(world.town.rivalSavingsRateBps);
    for (let day = 1; day <= 56; day += 1) {
      world.town.rival.seasonJoiners.savings = 50;
      stepDays(world, 1);
    }
    expect(world.town.rivalSavingsRateBps).toBe(200);
  });

  it('eases back toward normal when the pressure is off, in any economy', () => {
    const world = createWorld({ seed: 31 });
    // The society is up at 3% after earlier competition; the player pays less,
    // so nothing is losing and the rate should bleed back down a step at a
    // time — with the economy steady, which the old rules never allowed.
    world.town.rivalSavingsRateBps = 300;
    world.savingsRateBps = 150;
    for (let day = 1; day <= 56; day += 1) {
      stepDays(world, 1);
    }
    // The society ends lower than it started but never below normal — the
    // easing acts through the sleepy filter, so the exact number of steps is
    // random but the direction and the floor are not. Every log line confirms
    // the moves were cuts on season boundaries.
    expect(world.town.rivalSavingsRateBps).toBeLessThan(300);
    expect(world.town.rivalSavingsRateBps).toBeGreaterThanOrEqual(200);
    const moveLines = world.town.log.filter(
      (entry) => entry.kind === 'castlegate' && entry.text.includes('savings rate'),
    );
    expect(moveLines.length).toBeGreaterThan(0);
    for (const line of moveLines) {
      expect(line.text).toContain('cut');
      expect(line.day % 7).toBe(0);
    }
  });

  it('resets the season tallies at each review', () => {
    const world = createWorld({ seed: 23 });
    // Nothing organic lands in this world — no branch is open, so nobody
    // joins or leaves — which means the tally can only change where the
    // review resets it.
    world.town.rival.seasonJoiners.savings = 5;
    world.town.rival.seasonLeavers.savings = 3;
    // Step to the last tick before the midnight that opens day 7. The tally
    // is still exactly what was set: ordinary midnights do not touch it.
    while (worldTimeAtTick(world.tick + 1).day < 7) step(world);
    expect(world.town.rival.seasonJoiners.savings).toBe(5);
    expect(world.town.rival.seasonLeavers.savings).toBe(3);
    // One more tick is the review midnight: tonight's (zero) joins and
    // leaves accumulate, the review judges the season just ended, and both
    // tallies start the new season empty — exactly, for both products.
    step(world);
    expect(worldTimeAtTick(world.tick).day).toBe(7);
    expect(world.town.rival.seasonJoiners).toEqual({ savings: 0, current: 0 });
    expect(world.town.rival.seasonLeavers).toEqual({ savings: 0, current: 0 });
  });

  it('the reserve rate never changes, whatever Castlegate does', () => {
    const world = createWorld({ seed: 29 });
    world.savingsRateBps = 400;
    for (let day = 1; day <= 28; day += 1) {
      world.town.rival.seasonJoiners.savings = 50;
      stepDays(world, 1);
    }
    expect(RESERVE_ANNUAL_RATE_BPS).toBe(200);
    // The society really did move, so the independence is exercised.
    expect(world.town.rivalSavingsRateBps).not.toBe(200);
  });
});

describe('offers', () => {
  it('runs for 14 days at the normal rate plus one point', () => {
    const world = createWorld({ seed: 31 });
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    const offer = world.town.rival.offer;
    expect(offer).not.toBeNull();
    expect(offer!.rateBps).toBe(200 + RIVAL_RULES.offerPremiumBps);
    expect(offer!.endDay - offer!.startDay).toBe(14);
  });

  it('prices leavers against the offer rate only while it runs', () => {
    const offer = { startDay: 5, endDay: 19, rateBps: 300 };
    expect(rivalSavingsRateForLeavers(200, offer, 4)).toBe(200);
    expect(rivalSavingsRateForLeavers(200, offer, 5)).toBe(300);
    expect(rivalSavingsRateForLeavers(200, offer, 18)).toBe(300);
    expect(rivalSavingsRateForLeavers(200, offer, 19)).toBe(200);
    expect(rivalSavingsRateForLeavers(200, null, 10)).toBe(200);
  });

  it('does not change the joining comparison while one runs', () => {
    const withOffer = createWorld({ seed: 37 });
    const without = createWorld({ seed: 37 });
    const today = worldTimeAtTick(withOffer.tick).day;
    forceRivalOffer(withOffer.town.rival, today, withOffer.town.rivalSavingsRateBps);
    expect(joinerDriver(withOffer, 'savings')).toBe(joinerDriver(without, 'savings'));
    stepDays(withOffer, 1);
    stepDays(without, 1);
    // The nightly joiner expectation is the same computation in both worlds.
    expect(withOffer.town.lastNightJoiners).toBe(without.town.lastNightJoiners);
  });

  it('produces no card, notice or pause — only a log line', () => {
    // Seed 6 draws a natural offer that starts on day 4.
    const world = createWorld({ seed: 6 });
    for (let day = 1; day <= 4; day += 1) stepDays(world, 1);
    const offer = world.town.rival.offer;
    expect(offer).not.toBeNull();
    expect(offer!.startDay).toBe(4);
    // No sim event of any kind is generated by the offer machinery; the offer
    // is visible only in the log and the town state.
    expect(world.pendingSimEvents).toHaveLength(0);
    const offerLines = world.town.log.filter((entry) => entry.text.includes('offering'));
    expect(offerLines.length).toBe(1);
    expect(offerLines[0]!.kind).toBe('castlegate');
  });

  it('makes existing savers more likely to leave while one runs', () => {
    // Two identical towns, one with a forced offer. Both start with the same
    // book of ordinary savers at rate parity; over a fortnight the offer town
    // must lose strictly more of them, because the only difference in the
    // leaving arithmetic is the price comparison.
    const build = (withOffer: boolean): World => {
      const world = createWorld({ seed: 101 });
      for (let index = 0; index < 40; index += 1) {
        addSavingsAccount(world, { balance: toMoney(10_000) }, 'ordinary');
      }
      world.savingsRateBps = 200;
      if (withOffer) {
        forceRivalOffer(world.town.rival, worldTimeAtTick(world.tick).day, 200);
      }
      return world;
    };
    const countLeaving = (world: World): number =>
      world.savingsAccounts.filter((account) => account.leaving).length;
    const withOffer = build(true);
    const without = build(false);
    for (let day = 1; day <= 10; day += 1) {
      stepDays(withOffer, 1);
      stepDays(without, 1);
    }
    expect(countLeaving(withOffer)).toBeGreaterThan(countLeaving(without));
  });

  it('expires after its fortnight and cannot overlap itself', () => {
    const world = createWorld({ seed: 43 });
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    const forced = { ...world.town.rival.offer! };
    // Every distinct offer seen, in order of first appearance. Two offers
    // can never share a start day — they cannot overlap — so the start day
    // alone identifies one.
    const seen: Array<{ startDay: number; endDay: number }> = [];
    const record = (offer: World['town']['rival']['offer']): void => {
      if (offer === null) return;
      if (!seen.some((candidate) => candidate.startDay === offer.startDay)) {
        seen.push({ startDay: offer.startDay, endDay: offer.endDay });
      }
    };
    for (let day = 1; day <= 30; day += 1) {
      stepDays(world, 1);
      const now = worldTimeAtTick(world.tick).day;
      const offer = world.town.rival.offer;
      if (now < forced.endDay) {
        // While the fortnight runs the offer is the forced one, every day.
        expect(offer).toEqual(forced);
      } else {
        // After endDay the forced offer is gone for good, whatever else is
        // running — no later offer can share its terms, because none can
        // have its start day.
        expect(offer).not.toEqual(forced);
      }
      record(offer);
    }
    // Natural offers are rare: if none started during the scan, start one
    // through the same machinery so the non-overlap check below always has
    // at least one transition to judge. Forcing stands in for a lucky roll,
    // so it is only legitimate while nothing runs — the same condition the
    // nightly roll requires.
    if (seen.length < 2) {
      expect(world.town.rival.offer).toBeNull();
      forceRivalOffer(
        world.town.rival,
        worldTimeAtTick(world.tick).day,
        world.town.rivalSavingsRateBps,
      );
      record(world.town.rival.offer);
    }
    expect(seen.length).toBeGreaterThanOrEqual(2);
    for (let index = 1; index < seen.length; index += 1) {
      expect(seen[index]!.startDay).toBeGreaterThanOrEqual(seen[index - 1]!.endDay);
    }
  });
});

describe('part moves', () => {
  function bargainWorld(seed: number, accountCount: number, playerRateBps = 100): World {
    const world = createWorld({ seed });
    for (let index = 0; index < accountCount; index += 1) {
      addSavingsAccount(world, { balance: toMoney(100_000) }, 'bargain');
    }
    // The player's rate sits under Castlegate's normal 2%: a full point by
    // default, which opens the part-move gap with room to spare.
    world.savingsRateBps = playerRateBps;
    return world;
  }

  it('schedules withdrawal visits for a quarter to a half of the balance', () => {
    const world = bargainWorld(47, 30);
    let sawMove = false;
    for (let day = 1; day <= 10 && !sawMove; day += 1) {
      stepDays(world, 1);
      for (const visit of world.town.pendingVisits) {
        if (visit.kind !== 'part-move') continue;
        sawMove = true;
        const account = world.savingsAccounts.find((candidate) => candidate.id === visit.accountId);
        expect(account).toBeDefined();
        expect(visit.amountPence).toBeGreaterThanOrEqual(Math.floor(account!.balance * 0.25));
        expect(visit.amountPence).toBeLessThanOrEqual(Math.ceil(account!.balance * 0.5) + 1);
        // The account stays open: it is not leaving, and the move is a visit,
        // not a closure.
        expect(account!.leaving).toBe(false);
      }
    }
    expect(sawMove).toBe(true);
  });

  it('never moves ordinary or worrier savers, however large the gap', () => {
    const world = createWorld({ seed: 53 });
    for (let index = 0; index < 20; index += 1) {
      addSavingsAccount(world, {}, 'ordinary');
      addSavingsAccount(world, {}, 'worrier');
    }
    world.savingsRateBps = 100;
    for (let day = 1; day <= 10; day += 1) {
      stepDays(world, 1);
      expect(world.town.pendingVisits.some((visit) => visit.kind === 'part-move')).toBe(false);
    }
  });

  it('never moves when the gap is below half a point', () => {
    const world = createWorld({ seed: 59 });
    for (let index = 0; index < 30; index += 1) {
      addSavingsAccount(world, {}, 'bargain');
    }
    // 25bps short of the threshold: the gap is 25bps, the rule wants 50.
    world.savingsRateBps = 200 - RIVAL_RULES.partMoveGapBps + 25;
    for (let day = 1; day <= 10; day += 1) {
      stepDays(world, 1);
      expect(world.town.pendingVisits.some((visit) => visit.kind === 'part-move')).toBe(false);
    }
  });

  it('respects the cooldown: one move per account per fortnight', () => {
    // The player's rate sits exactly at the gap threshold: wide enough that
    // bargain-hunters keep part-moving, narrow enough that most stay rather
    // than turning into leavers — at a wider gap they leave long before a
    // second move can land, and the repeat-move assertion below would have
    // nothing to judge. Trust is pinned high because it plays no part in the
    // part-move rule — it only keeps the unrelated leave-for-good attrition
    // from quietly removing movers before they can repeat, which is what made
    // this scenario marginal enough to flip on demand-stream noise: at plain
    // trust it passed historically on a single lucky repeat account. Pinned,
    // the month produces repeats on every probed tuning.
    const world = bargainWorld(65, 100, 150);
    world.town.trust = 100;
    const moveDays = new Map<string, number[]>();
    for (let day = 1; day <= 30; day += 1) {
      stepDays(world, 1);
      // Scanned at 08:00: the midnight that opened today reset pendingVisits
      // and scheduled today's moves into it, and no arrival minute (09:00
      // onwards) has consumed them yet — the scan sees exactly tonight's
      // batch, and the midnight that scheduled it opened this same day.
      const today = worldTimeAtTick(world.tick).day;
      for (const visit of world.town.pendingVisits) {
        if (visit.kind !== 'part-move' || visit.accountId === null) continue;
        const days = moveDays.get(visit.accountId) ?? [];
        days.push(today);
        moveDays.set(visit.accountId, days);
      }
    }
    expect(moveDays.size).toBeGreaterThan(0);
    let repeatAccounts = 0;
    for (const days of moveDays.values()) {
      if (days.length >= 2) repeatAccounts += 1;
      for (let index = 1; index < days.length; index += 1) {
        expect(days[index]! - days[index - 1]!).toBeGreaterThanOrEqual(
          RIVAL_RULES.partMoveCooldownDays,
        );
      }
    }
    // The cooldown really was exercised: at least one account moved twice.
    expect(repeatAccounts).toBeGreaterThan(0);
  });

  it('counts the offer rate towards the gap while one runs', () => {
    const world = createWorld({ seed: 67 });
    for (let index = 0; index < 30; index += 1) {
      addSavingsAccount(world, {}, 'bargain');
    }
    // Player at parity with the normal rate: no gap without the offer.
    world.savingsRateBps = 200;
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    let sawMove = false;
    for (let day = 1; day <= 10 && !sawMove; day += 1) {
      stepDays(world, 1);
      sawMove = world.town.pendingVisits.some((visit) => visit.kind === 'part-move');
    }
    expect(sawMove).toBe(true);
  });
});

describe('town log', () => {
  function entry(overrides: Partial<TownLogEntry>): TownLogEntry {
    return {
      day: 1,
      kind: 'joined',
      product: 'savings',
      personName: 'Test Person',
      driver: 'price',
      amountPence: null,
      text: 'Day 1: test line',
      ...overrides,
    };
  }

  it('keeps the newest fifty lines', () => {
    let log: TownLogEntry[] = [];
    for (let index = 0; index < 70; index += 1) {
      log = pushLogLine(log, entry({ day: index + 1, text: `line ${index + 1}` }));
    }
    expect(log).toHaveLength(RIVAL_RULES.logKeepLines);
    expect(RIVAL_RULES.logKeepLines).toBe(50);
    // Newest first: the oldest lines fell off the end.
    expect(log[0]!.text).toBe('line 70');
    expect(log[log.length - 1]!.text).toBe('line 21');
  });

  it('blames price when the rate gap is the largest push', () => {
    const world = createWorld({ seed: 71 });
    const account = addSavingsAccount(world);
    // Player rate far under Castlegate's: price dominates everything.
    world.savingsRateBps = 50;
    expect(leaverDriver(world, account)).toBe('price');
  });

  it('blames service when the counter has been turning people away', () => {
    const world = createWorld({ seed: 77 });
    const account = addSavingsAccount(world);
    // Price at parity, trust high, mood fine — but the service record is bad.
    world.savingsRateBps = 200;
    world.town.trust = 60;
    world.town.serviceHistory = [
      { served: 10, gaveUp: 30, turnedAway: 30, unservedAtClosing: 20, totalWaitMinutes: 900 },
      { served: 10, gaveUp: 30, turnedAway: 30, unservedAtClosing: 20, totalWaitMinutes: 900 },
    ];
    expect(leaverDriver(world, account)).toBe('service');
  });

  it('blames worry when trust has collapsed for a worrier', () => {
    const world = createWorld({ seed: 73 });
    const account = addSavingsAccount(world, {}, 'worrier');
    // Price at parity, service fine, but trust at zero: panic dominates.
    world.savingsRateBps = 200;
    world.town.trust = 0;
    expect(leaverDriver(world, account)).toBe('worry');
  });

  it('blames the account mood when only their own experience is bad', () => {
    const world = createWorld({ seed: 79 });
    const account = addSavingsAccount(world, { mood: 10 });
    world.savingsRateBps = 200;
    world.town.trust = 60;
    expect(leaverDriver(world, account)).toBe('mood');
  });

  it('joiner attribution picks price when the player pays more', () => {
    const world = createWorld({ seed: 83 });
    world.savingsRateBps = 300;
    expect(joinerDriver(world, 'savings')).toBe('price');
  });

  it('gives no reason when nothing pushes a leaver at level terms', () => {
    const world = createWorld({ seed: 71 });
    const account = addSavingsAccount(world);
    // Level rates, spotless service record (empty history is the best it
    // gets), trust exactly at parity 60, mood content: every delta is zero.
    world.savingsRateBps = 200;
    world.town.trust = 60;
    expect(leaverDriver(world, account)).toBeNull();
  });

  it('gives no reason when the player pays more than Castlegate', () => {
    const world = createWorld({ seed: 71 });
    const account = addSavingsAccount(world);
    // The player outbids Castlegate: the price counterfactual changes
    // nothing, so even the price delta is zero — better terms are not a push.
    world.savingsRateBps = 300;
    world.town.trust = 60;
    expect(leaverDriver(world, account)).toBeNull();
  });

  it('still blames price at level normal rates while an offer runs', () => {
    const world = createWorld({ seed: 71 });
    const account = addSavingsAccount(world);
    world.savingsRateBps = 200;
    world.town.trust = 60;
    // The offer rate is what leavers measure against: normal plus a point
    // beats the player's level 2%, so the price push is real.
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    expect(leaverDriver(world, account)).toBe('price');
  });

  it('gives no reason for a joiner when nothing pulls', () => {
    const world = createWorld({ seed: 83 });
    // Level rates; a mediocre service record below parity; trust exactly at
    // the parity of 60. Every pull is zero or negative.
    world.savingsRateBps = 200;
    world.town.trust = 60;
    world.town.serviceHistory = [
      { served: 10, gaveUp: 10, turnedAway: 10, unservedAtClosing: 0, totalWaitMinutes: 600 },
    ];
    expect(joinerDriver(world, 'savings')).toBeNull();
  });

  it('never words a null driver as a price line', () => {
    for (const kind of ['joined', 'left'] as const) {
      const text =
        kind === 'joined'
          ? joinerLogText(5, 'Mary Webb', 'savings', null)
          : leaverLogText(5, 'Mary Webb', 'savings', null);
      expect(text).not.toContain('rate');
      expect(text).not.toContain('price');
      expect(text).not.toContain('Castlegate');
      expect(text).not.toContain('pay');
      expect(text).toMatch(/No particular reason\.|They gave no reason\./);
    }
    // Both wording variants exist and nothing else appears, picked
    // deterministically by day and name.
    const reasons = new Set(
      [1, 2, 3, 4, 5, 6, 7, 8].map(
        (day) => leaverLogText(day, 'Mary Webb', 'savings', null).split('account. ')[1],
      ),
    );
    expect([...reasons].sort()).toEqual(['No particular reason.', 'They gave no reason.']);
  });
});

describe('living-rival saves', () => {
  it('round-trips a log carrying null drivers on joined and left lines', () => {
    const world = createWorld({ seed: 97 });
    world.town.log = pushLogLine(world.town.log, {
      day: 2,
      kind: 'left',
      product: 'savings',
      personName: 'Mary Webb',
      driver: null,
      amountPence: 10000,
      text: 'Day 2: Mary Webb closed a savings account. They gave no reason.',
    });
    world.town.log = pushLogLine(world.town.log, {
      day: 3,
      kind: 'joined',
      product: 'current',
      personName: 'Tom Carr',
      driver: null,
      amountPence: null,
      text: 'Day 3: Tom Carr opened a current account. No particular reason.',
    });
    const restored = deserialise(serialise(world));
    expect(restored.town.log).toEqual(world.town.log);
    expect(restored.town.log[0]!.driver).toBeNull();
    expect(restored.town.log[1]!.driver).toBeNull();
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('round-trips the rival state, offer, log and part-move days byte-identically', () => {
    const world = createWorld({ seed: 89 });
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    addSavingsAccount(world, { lastPartMoveDay: 3 });
    world.town.log = pushLogLine(world.town.log, {
      day: 1,
      kind: 'castlegate',
      product: null,
      personName: null,
      driver: null,
      amountPence: null,
      text: 'Day 1: Castlegate raised its savings rate to 2.25%.',
    });
    stepDays(world, 2);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(restored.town.rival.offer).toEqual(world.town.rival.offer);
    expect(restored.town.log).toEqual(world.town.log);
    expect(restored.savingsAccounts[0]!.lastPartMoveDay).toBe(
      world.savingsAccounts[0]!.lastPartMoveDay,
    );
    expect(restored.town.rival.prng.state).toBe(world.town.rival.prng.state);
  });

  it('rejects saves whose rival rate is outside the new bounds', () => {
    const world = createWorld({ seed: 97 });
    const save = JSON.parse(serialise(world)) as {
      world: { town: Record<string, unknown> };
    };
    save.world.town['rivalSavingsRateBps'] = RIVAL_RULES.savingsMaxBps + 25;
    expect(() => deserialise(JSON.stringify(save))).toThrow('Invalid save');
    save.world.town['rivalSavingsRateBps'] = RIVAL_RULES.savingsMinBps - 25;
    expect(() => deserialise(JSON.stringify(save))).toThrow('Invalid save');
    // The old exact-2% rule is gone: in-bounds non-default rates load fine.
    save.world.town['rivalSavingsRateBps'] = 250;
    expect(() => deserialise(JSON.stringify(save))).not.toThrow();
  });

  it('rejects a contradictory offer whose end is not after its start', () => {
    const world = createWorld({ seed: 101 });
    const today = worldTimeAtTick(world.tick).day;
    forceRivalOffer(world.town.rival, today, world.town.rivalSavingsRateBps);
    const save = JSON.parse(serialise(world)) as {
      world: { town: { rival: { offer: { endDay: number } } } };
    };
    save.world.town.rival.offer.endDay = save.world.town.rival.offer.endDay - 14;
    expect(() => deserialise(JSON.stringify(save))).toThrow('Invalid save');
  });

  it('rejects an account missing its part-move day', () => {
    const world = createWorld({ seed: 103 });
    addSavingsAccount(world);
    const save = JSON.parse(serialise(world)) as {
      world: { savingsAccounts: Array<Record<string, unknown>> };
    };
    delete save.world.savingsAccounts[0]!['lastPartMoveDay'];
    expect(() => deserialise(JSON.stringify(save))).toThrow('Invalid save');
  });

  it('rejects a log line with an impossible kind', () => {
    const world = createWorld({ seed: 107 });
    world.town.log = pushLogLine(world.town.log, {
      day: 1,
      kind: 'joined',
      product: 'savings',
      personName: 'Test Person',
      driver: 'price',
      amountPence: null,
      text: 'Day 1: test',
    });
    const save = JSON.parse(serialise(world)) as {
      world: { town: { log: Array<Record<string, unknown>> } };
    };
    save.world.town.log[0]!['kind'] = 'nonsense';
    expect(() => deserialise(JSON.stringify(save))).toThrow('Invalid save');
  });
});
