import { describe, expect, it } from 'vitest';

import {
  applyLoanReviewMove,
  chooseLender,
  chooseLenderForDemand,
  createWorld,
  decideRivalLoanApplication,
  deserialise,
  hashWorld,
  hasDefaultedWith,
  lenderChoiceProbability,
  lenderScoreDifference,
  loanReviewDecision,
  createPrngState,
  recentHighRiskAssessmentDay,
  serialise,
  step,
  TOWN_RIVALS,
  getInMarketResidents,
  noteLoanRepaid,
  worldTimeAtTick,
  type LenderChoiceView,
  type Resident,
  type World,
} from '@reserve/sim';

import { buildPaceBank, send } from '../scripts/paceBank.ts';

/** A resident freshly drawn high-risk at creation is convenient but not
 *  controlled; these helpers shape the register resident the test needs
 *  directly — the fixture is the memory record, exactly what the sim writes. */
function firstBorrower(world: World): Resident {
  const resident = world.town.residents.find((candidate) => candidate.wouldEverBorrow);
  if (resident === undefined) throw new Error('register has no flagged borrowers');
  return resident;
}

function choiceView(overrides: Partial<LenderChoiceView> = {}): LenderChoiceView {
  return {
    yourAdvertisedBps: 700,
    rivalAdvertisedBps: 650,
    homeBank: 'castlegate',
    personality: 'ordinary',
    trust: 40,
    yourService: 1.0,
    ...overrides,
  };
}

/** Shares of choosing the player over many independent draws, each with a
 *  fresh stream so no single sequence dominates the estimate. */
function choiceShare(view: LenderChoiceView, draws: number): number {
  let yours = 0;
  const prng = createPrngState(7);
  for (let index = 0; index < draws; index += 1) {
    if (chooseLender(prng, view) === 'you') yours += 1;
  }
  return yours / draws;
}

describe('castlegate lending — per-bank credit memory', () => {
  it('a high read at your bank is invisible to Castlegate, and the reverse', () => {
    const world = createWorld({ seed: 5 });
    const resident = firstBorrower(world);
    const day = worldTimeAtTick(world.tick).day;

    // No memory yet: neither bank sees anything.
    expect(recentHighRiskAssessmentDay(resident, day, 'you')).toBeNull();
    expect(recentHighRiskAssessmentDay(resident, day, 'castlegate')).toBeNull();

    // Your bank reads them high. Your memory knows; Castlegate's does not.
    resident.assessments.push({ day, risk: 'high', lender: 'you' });
    expect(recentHighRiskAssessmentDay(resident, day, 'you')).toBe(day);
    expect(recentHighRiskAssessmentDay(resident, day, 'castlegate')).toBeNull();

    // Castlegate reads them high too. Now each bank sees exactly its own.
    resident.assessments.push({ day, risk: 'high', lender: 'castlegate' });
    expect(recentHighRiskAssessmentDay(resident, day, 'you')).toBe(day);
    expect(recentHighRiskAssessmentDay(resident, day, 'castlegate')).toBe(day);

    // Default outcomes separate the same way.
    expect(hasDefaultedWith(resident, 'you')).toBe(false);
    expect(hasDefaultedWith(resident, 'castlegate')).toBe(false);
    resident.creditOutcomes.push({ day, outcome: 'defaulted', lender: 'you' });
    expect(hasDefaultedWith(resident, 'you')).toBe(true);
    expect(hasDefaultedWith(resident, 'castlegate')).toBe(false);
  });

  it('a high read remembered only at your bank does not make Castlegate turn the borrower away', () => {
    const world = createWorld({ seed: 5 });
    const resident = firstBorrower(world);
    const day = worldTimeAtTick(world.tick).day;
    // The riskiest possible borrower — the truth itself is high-risk, so the
    // fresh draw can never read them low — with your bank's high read already
    // in memory. If the society's memory check leaked across banks, every
    // application would be a memory rejection.
    resident.creditworthiness = 'high';
    resident.assessments.push({ day, risk: 'high', lender: 'you' });
    const outcomes = new Set<string>();
    for (let index = 0; index < 40; index += 1) {
      const application = decideRivalLoanApplication(world, resident);
      outcomes.add(`${application.result}:${application.reason ?? 'none'}`);
      // Clear the society's own memory each time so every iteration is the
      // same experiment: the only high memory present is yours.
      resident.assessments = resident.assessments.filter((entry) => entry.lender === 'you');
      resident.creditOutcomes = [];
      resident.lastLoanSetback = null;
      resident.coolingUntilDay = null;
    }
    // A 'bad' truth is sometimes read medium at accuracy 50, and remembered-
    // high rejections would all carry risk declines. The proof of separation:
    // at least one approval or rate-refusal exists — outcomes only possible
    // when the society's memory stayed blind to your file.
    const memoryFree = [...outcomes].some((outcome) => outcome.startsWith('approved'));
    expect(memoryFree).toBe(true);
  });

  it('Castlegate turns away reads it remembers as high within its own ninety days', () => {
    const world = createWorld({ seed: 5 });
    const resident = firstBorrower(world);
    const day = worldTimeAtTick(world.tick).day;
    // A genuinely reliable borrower — the truth itself is low-risk, so the
    // fresh read can never be high — with a high read in the society's own
    // memory. Every application must be a risk decline: the memory decides.
    resident.creditworthiness = 'low';
    // Terms never decide here — the test is about memory, not price — so the
    // borrower tolerates any quote.
    resident.rateThresholdBps = 2_000;
    resident.assessments.push({ day, risk: 'high', lender: 'castlegate' });
    let declines = 0;
    for (let index = 0; index < 20; index += 1) {
      const application = decideRivalLoanApplication(world, resident);
      if (application.result === 'declined' && application.reason === 'risk') declines += 1;
      expect(application.result).toBe('declined');
      expect(application.reason).toBe('risk');
      // No loan is created, whatever the draw.
      expect(world.town.rival.loans.length).toBe(0);
    }
    expect(declines).toBe(20);
    // The window is ninety days: a memory older than that no longer decides.
    resident.assessments = [{ day: day - 91, risk: 'high', lender: 'castlegate' }];
    resident.creditOutcomes = [];
    resident.lastLoanSetback = null;
    const outcomes = new Set<string>();
    for (let index = 0; index < 40; index += 1) {
      outcomes.add(decideRivalLoanApplication(world, resident).result);
      resident.creditOutcomes = [];
      resident.lastLoanSetback = null;
      resident.coolingUntilDay = null;
    }
    expect(outcomes.has('approved')).toBe(true);
  });
});

describe('castlegate lending — lender choice', () => {
  it('home-bank residents lean toward their own bank at equal rates', () => {
    const draws = 5000;
    // Identical advertised rates in both arms, so price is neutral and the
    // only difference is which bank the resident calls home. The home pull
    // is deliberately modest — measurement put it where application
    // retention is least bad — so this pins the direction and presence of
    // the lean, not a dominating preference. Theoretical gap at ordinary
    // weights: about 0.07, so 5000 draws keep the sampling noise well below
    // the asserted margin.
    const rates = { yourAdvertisedBps: 700, rivalAdvertisedBps: 700 };
    const homeYou = choiceShare(choiceView({ homeBank: 'you', ...rates }), draws);
    const homeCastlegate = choiceShare(choiceView({ homeBank: 'castlegate', ...rates }), draws);
    expect(homeYou).toBeGreaterThan(homeCastlegate + 0.04);
    expect(homeYou).toBeGreaterThan(0.5);
    expect(homeCastlegate).toBeLessThan(0.5);
  });

  it('bargain hunters follow price more strongly than ordinary residents', () => {
    const draws = 2000;
    // Price sensitivity is the swing in each personality's share when your
    // rate flips from cheaper to dearer with everything else unchanged:
    // home and trust terms cancel in the subtraction, so the difference
    // isolates how much each personality weighs price. The bargain hunter's
    // swing must dwarf the ordinary resident's.
    const swing = (personality: 'bargain' | 'ordinary'): number => {
      const cheap = choiceShare(
        choiceView({ personality, homeBank: 'you', yourAdvertisedBps: 600 }),
        draws,
      );
      const dear = choiceShare(
        choiceView({ personality, homeBank: 'you', yourAdvertisedBps: 800 }),
        draws,
      );
      return cheap - dear;
    };
    const bargainSwing = swing('bargain');
    const ordinarySwing = swing('ordinary');
    expect(bargainSwing).toBeGreaterThan(ordinarySwing + 0.1);
    // Both swings are real: price matters to everyone, just far less.
    expect(ordinarySwing).toBeGreaterThan(0.05);
  });

  it('the share choosing the dearer bank is a minority', () => {
    const draws = 2000;
    // You are the dearer bank by 100 points, and even with every soft force
    // pointing your way — the resident's home bank, and trust at the neutral
    // point so it cancels — the share choosing you stays a minority.
    const dearerShare = choiceShare(
      choiceView({
        yourAdvertisedBps: 750,
        rivalAdvertisedBps: 650,
        homeBank: 'you',
        trust: 40,
      }),
      draws,
    );
    expect(dearerShare).toBeLessThan(0.5);
    // Without the home pull toward you the margin widens further: a
    // home-Castlegate resident at the same prices is already pulled away,
    // so the dearer choice is only the noise term. Theory at the final
    // weights: rate −0.6 and home −0.15 give σ(−0.75) ≈ 0.32.
    const noHomeShare = choiceShare(
      choiceView({
        yourAdvertisedBps: 750,
        rivalAdvertisedBps: 650,
        homeBank: 'castlegate',
        trust: 40,
      }),
      draws,
    );
    expect(noHomeShare).toBeLessThan(dearerShare);
    expect(noHomeShare).toBeLessThan(0.4);
  });

  it('the logit probability responds monotonically to the score difference', () => {
    const low = lenderChoiceProbability(-2);
    const even = lenderChoiceProbability(0);
    const high = lenderChoiceProbability(2);
    expect(low).toBeLessThan(even);
    expect(even).toBe(0.5);
    expect(high).toBeGreaterThan(even);
    // The scoring itself: cheaper advertised rate raises your score.
    const cheap = lenderScoreDifference(choiceView({ yourAdvertisedBps: 600 }));
    const dear = lenderScoreDifference(choiceView({ yourAdvertisedBps: 800 }));
    expect(cheap).toBeGreaterThan(dear);
  });

  it('a borrower turned down at Castlegate sometimes retries across at your bank', () => {
    // Stack the logit entirely against you — your rate absurdly dear, no
    // trust, home at Castlegate — then measure a resident carrying a fresh
    // Castlegate setback through the demand resolution. The retry draw fires
    // first: the impatient personality's chance sends half of them straight
    // to you however hopeless the logit, and the rest fall back to it.
    const view = choiceView({
      yourAdvertisedBps: 1100,
      rivalAdvertisedBps: 450,
      homeBank: 'castlegate',
      trust: 0,
      personality: 'impatient',
    });
    // Without a setback the logit alone almost never picks you here.
    const plainPrng = createPrngState(7);
    let plainYours = 0;
    const draws = 4000;
    for (let index = 0; index < draws; index += 1) {
      if (chooseLenderForDemand(plainPrng, view, null, 0.5) === 'you') plainYours += 1;
    }
    expect(plainYours / draws).toBeLessThan(0.1);
    // With the setback, the share jumping straight across is the retry
    // chance itself — the logit contributes nothing measurable on top.
    const prng = createPrngState(7);
    let yours = 0;
    for (let index = 0; index < draws; index += 1) {
      if (chooseLenderForDemand(prng, view, 'castlegate', 0.5) === 'you') yours += 1;
    }
    const share = yours / draws;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
    // And the memory is one moment, not a lean: a 'you' setback sends the
    // retry the other way, to Castlegate.
    const reversePrng = createPrngState(7);
    let reverseYours = 0;
    for (let index = 0; index < draws; index += 1) {
      if (chooseLenderForDemand(reversePrng, view, 'you', 0.5) === 'you') reverseYours += 1;
    }
    expect(reverseYours / draws).toBeLessThan(0.1);
  });
});

describe('castlegate lending — market exclusion', () => {
  it('a loan at either bank takes the resident out of the market entirely', () => {
    const world = createWorld({ seed: 5 });
    const resident = firstBorrower(world);
    const day = worldTimeAtTick(world.tick).day;
    const inMarket = (): boolean =>
      getInMarketResidents(world).some((candidate) => candidate.id === resident.id);
    expect(inMarket()).toBe(true);

    // A loan at Castlegate: out of the market everywhere, exactly as a loan
    // at your bank would exclude them.
    world.town.rival.loans.push({
      id: 'castlegate-loan-test',
      borrowerId: resident.id,
      amount: 100_000 as never,
      outstanding: 100_000 as never,
      rateBps: 650,
      termDays: 28,
      band: 'low',
      approvedDay: day,
      stressValue: 0.5,
      troubleDayOfTerm: 5,
      baseDefaultChance: 0.01,
      daysElapsed: 0,
      principalRepaid: 0 as never,
    });
    expect(inMarket()).toBe(false);
    world.town.rival.loans.length = 0;
    expect(inMarket()).toBe(true);

    // A repayment cooling-off recorded through the real path — the society's
    // loan repaid — keeps them out the same way yours would.
    noteLoanRepaid(world, resident.id, 'castlegate');
    expect(resident.coolingUntilDay).not.toBeNull();
    expect(inMarket()).toBe(false);
    // Once the cooling-off day has passed they return to the market.
    resident.coolingUntilDay = day - 1;
    expect(inMarket()).toBe(true);
  });
});

describe('castlegate lending — seasonal loan-rate reviews', () => {
  it('losing borrowers on price with a lower player rate cuts the low band one step', () => {
    expect(loanReviewDecision(true, false, 600, 650, 650)).toBe('cut');
    // At normal in a steady economy there is nothing to do.
    expect(loanReviewDecision(false, false, 600, 650, 650)).toBe('hold');
    // Below normal the society eases back up towards it, exactly as the
    // savings review relaxes from the competitive side of normal.
    expect(loanReviewDecision(false, false, 600, 625, 650)).toBe('raise');
    // A weak economy protects the margin with a rise.
    expect(loanReviewDecision(false, true, 600, 650, 650)).toBe('raise');
    // Losing but the player is not cheaper: no competitive cut.
    expect(loanReviewDecision(true, false, 700, 650, 650)).toBe('hold');
  });

  it('review moves respect the town-data band bounds in single steps', () => {
    const terms = TOWN_RIVALS.ashcombe;
    // One step at a time in either direction.
    expect(applyLoanReviewMove(650, 'cut', terms.loanLowMinBps, terms.loanLowMaxBps)).toBe(625);
    expect(applyLoanReviewMove(650, 'raise', terms.loanLowMinBps, terms.loanLowMaxBps)).toBe(675);
    expect(applyLoanReviewMove(650, 'hold', terms.loanLowMinBps, terms.loanLowMaxBps)).toBe(650);
    // The bounds clamp: no cut at the floor, no raise at the ceiling.
    expect(
      applyLoanReviewMove(terms.loanLowMinBps, 'cut', terms.loanLowMinBps, terms.loanLowMaxBps),
    ).toBe(terms.loanLowMinBps);
    expect(
      applyLoanReviewMove(terms.loanLowMaxBps, 'raise', terms.loanLowMinBps, terms.loanLowMaxBps),
    ).toBe(terms.loanLowMaxBps);
    // The bands themselves are justified by the ordering: low under medium,
    // normal inside the bounds, and the floor above the player's minimum.
    expect(terms.loanLowRateBps).toBeLessThan(terms.loanMediumRateBps);
    expect(terms.loanLowRateBps).toBeGreaterThanOrEqual(terms.loanLowMinBps);
    expect(terms.loanLowRateBps).toBeLessThanOrEqual(terms.loanLowMaxBps);
    expect(terms.loanMediumRateBps).toBeGreaterThanOrEqual(terms.loanMediumMinBps);
    expect(terms.loanMediumRateBps).toBeLessThanOrEqual(terms.loanMediumMaxBps);
  });

  it('a real review writes the town-log line naming the new rate', () => {
    const world = createWorld({ seed: 5 });
    // Engineer the season's evidence: the society is haemorrhaging its own
    // customers to you while none of yours borrow there, and your advertised
    // rate undercuts theirs — the competitive cut must fire.
    world.town.rival.seasonLending.castlegateCustomersBorrowedFromYou = 40;
    world.town.rival.seasonLending.yourCustomersBorrowedFromCastlegate = 0;
    world.loanRatesBps.low = 500;
    // The losing margin alone settles it: the review's threshold is a few
    // borrowers at most, and forty is beyond any version of it.
    // Step to the day-7 review boundary.
    while (worldTimeAtTick(world.tick).day < 7) step(world);
    while (world.tick < 7 * 1440) step(world);
    const lines = world.town.log.filter((line) => line.text.includes('loan rate'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]?.text).toMatch(/07\/01\/26: Castlegate cut its loan rate to \d/);
    // The rate really moved one step.
    expect(world.town.rivalLoanRatesBps.low).toBe(TOWN_RIVALS.ashcombe.loanLowRateBps - 25);
  }, 120_000);
});

describe('castlegate lending — save format', () => {
  it('a world with Castlegate loans round-trips exactly', () => {
    const world = createWorld({ seed: 5 });
    for (let index = 0; index < 1440 * 4; index += 1) step(world);
    // The probe world has no open branch, so all lending is the society's:
    // exactly the state the format work is about.
    expect(world.town.rival.loans.length).toBeGreaterThan(0);
    expect(world.town.rival.loanApplications.length).toBeGreaterThan(0);
    const before = hashWorld(world);
    const restored = deserialise(serialise(world));
    expect(restored).not.toBeNull();
    if (restored === null) return;
    expect(hashWorld(restored)).toBe(before);
    expect(restored.town.rival.loans).toEqual(world.town.rival.loans);
    expect(restored.town.rivalLoanRatesBps).toEqual(world.town.rivalLoanRatesBps);
    expect(restored.lenderChoicePrng).toEqual(world.lenderChoicePrng);
  }, 120_000);

  it('rejects a save where a resident holds loans at both banks', () => {
    // The ledger reconciles the player loan book, so a valid contradiction
    // cannot be injected by adding a loan; instead an existing player loan
    // is re-pointed at a society borrower — amounts untouched, so only the
    // both-banks cross-check can reject the save.
    const world = createWorld({ seed: 2, plotId: 'edge-of-town' });
    buildPaceBank(world, false, { tellerCount: 2, completeLoanDesk: true });
    send(world, { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    for (let index = 0; index < 1440 * 8; index += 1) step(world);
    expect(world.loans.length).toBeGreaterThan(0);
    expect(world.town.rival.loans.length).toBeGreaterThan(0);
    const data = JSON.parse(serialise(world)) as {
      world: {
        town: { rival: { loans: { borrowerId: string }[] } };
        loans: Record<string, unknown>[];
      };
    };
    const societyBorrower = data.world.town.rival.loans[0]?.borrowerId;
    expect(societyBorrower).toBeDefined();
    (data.world.loans[0] as { borrowerId: unknown }).borrowerId = societyBorrower;
    expect(() => deserialise(JSON.stringify(data))).toThrow();
  }, 120_000);

  it('rejects a save whose Castlegate loan names a resident who does not exist', () => {
    const world = createWorld({ seed: 5 });
    for (let index = 0; index < 1440 * 3; index += 1) step(world);
    expect(world.town.rival.loans.length).toBeGreaterThan(0);
    const data = JSON.parse(serialise(world)) as {
      world: { town: { rival: { loans: { borrowerId: string }[] } } };
    };
    data.world.town.rival.loans[0]!.borrowerId = 'resident-does-not-exist';
    expect(() => deserialise(JSON.stringify(data))).toThrow();
  }, 120_000);
});

describe('castlegate lending — midnight bookkeeping', () => {
  it('society loans default and repay off-screen through the same terms as yours', () => {
    const world = createWorld({ seed: 5 });
    // Forty days: the longest standard term completes within it either way.
    for (let index = 0; index < 1440 * 40; index += 1) step(world);
    const applications = world.town.rival.loanApplications;
    expect(applications.length).toBeGreaterThan(0);
    // Every resolution is recorded in the borrower's memory tagged to the
    // society — the panel never shows it, but the state must carry it.
    const outcomes = world.town.residents.flatMap((resident) =>
      resident.creditOutcomes.filter((entry) => entry.lender === 'castlegate'),
    );
    const finished = applications.filter(
      (application) =>
        application.result === 'approved' &&
        !world.town.rival.loans.some((loan) => loan.id === application.id),
    );
    // Some loans finish within a fortnight (the terms complete or default
    // early); each one left exactly one outcome record.
    expect(finished.length).toBeGreaterThan(0);
    expect(outcomes.length).toBeGreaterThan(0);
    // And the books are consistent: outstanding never exceeds the amount.
    for (const loan of world.town.rival.loans) {
      expect(loan.outstanding).toBeLessThanOrEqual(loan.amount);
      expect(loan.daysElapsed).toBeGreaterThan(0);
    }
  }, 120_000);
});

describe('castlegate lending — lending panel figures', () => {
  it('both cross-lending figures match the loans the worlds actually hold', async () => {
    const { countCastlegateLending } = await import('../packages/game/src/lendingPanel.ts');
    const world = createWorld({ seed: 5 });
    // Some residents bank with you — the figure counts society loans to
    // exactly those borrowers, so the test needs the case to exist. The
    // register's affiliations are the state the panel reads; nothing about
    // the aggregation cares how they arose.
    const flagged = world.town.residents.filter((resident) => resident.wouldEverBorrow);
    for (const resident of flagged.slice(0, Math.floor(flagged.length / 2))) {
      resident.bank = 'you';
    }
    for (let index = 0; index < 1440 * 6; index += 1) step(world);
    expect(world.town.rival.loans.length).toBeGreaterThan(0);

    // The society's book, filtered to your customers — the exact figure the
    // panel shows — counted by hand from the world, not through the helper.
    const yourCustomerIds = new Set(
      world.town.residents.filter((resident) => resident.bank === 'you').map((r) => r.id),
    );
    let handCount = 0;
    let handOutstanding = 0;
    for (const loan of world.town.rival.loans) {
      if (!yourCustomerIds.has(loan.borrowerId)) continue;
      handCount += 1;
      handOutstanding += loan.outstanding;
    }
    const figure = countCastlegateLending(world.town.rival.loans, (borrowerId) =>
      yourCustomerIds.has(borrowerId),
    );
    expect(figure.count).toBe(handCount);
    expect(figure.outstandingPence).toBe(handOutstanding);
    // The case the figure exists for really happened: the society did lend
    // to your customers in this run, and to its own.
    expect(handCount).toBeGreaterThan(0);
    const societyCustomerLoans = world.town.rival.loans.length - handCount;
    expect(societyCustomerLoans).toBeGreaterThan(0);

    // And the reverse direction on your own book: the panel's Castlegate-
    // customers figure matches a hand count over the same loans. A bare
    // world writes no player loans, so the figure is honestly zero — the
    // proof is that the helper reads the same book rather than inventing.
    const reverse = countCastlegateLending(world.loans, () => true);
    expect(reverse.count).toBe(world.loans.length);
    let yourOutstanding = 0;
    for (const loan of world.loans) yourOutstanding += loan.outstanding;
    expect(reverse.outstandingPence).toBe(yourOutstanding);
  }, 120_000);
});
