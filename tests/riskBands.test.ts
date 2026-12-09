import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  createWorld,
  decideLoanApplication,
  deserialise,
  effectiveRateThresholdBps,
  hashWorld,
  localEconomyDefaultFactor,
  postTransaction,
  processLoansMidnight,
  serialise,
  step,
  toMoney,
  type ActiveLoan,
  type World,
} from '@reserve/sim';

function fundedWorld(seed = 7): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  world.loanStrictness = 'loose';
  return world;
}

function makeLoan(overrides: Partial<ActiveLoan>): ActiveLoan {
  return {
    id: 'loan-1',
    amount: toMoney(280_000),
    outstanding: toMoney(280_000),
    rateBps: 700,
    termDays: 28,
    assessment: 'medium',
    pricingBand: 'medium',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0.5,
    troubleDayOfTerm: 1,
    baseDefaultChance: 0.06,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    ...overrides,
  };
}

function fundLoan(world: World, loan: ActiveLoan): void {
  world.loans.push(loan);
  postTransaction(world.ledger, world.tick, `Loan approved ${loan.id}`, [
    { accountId: ACCOUNT_IDS.loans, amount: loan.amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - loan.amount) },
  ]);
}

describe('localEconomyDefaultFactor', () => {
  it('matches the mandated table', () => {
    expect(localEconomyDefaultFactor('strong')).toBe(0.75);
    expect(localEconomyDefaultFactor('steady')).toBe(1);
    expect(localEconomyDefaultFactor('soft')).toBe(1.3);
    expect(localEconomyDefaultFactor('slump')).toBe(1.8);
  });
});

describe('trouble-day default decision', () => {
  it.each([
    ['low', 0.02],
    ['medium', 0.06],
    ['high', 0.18],
  ] as const)('%s base: boundary at u = base x factor on day d', (risk, base) => {
    for (const [condition, factor] of [
      ['strong', 0.75],
      ['steady', 1],
      ['soft', 1.3],
      ['slump', 1.8],
    ] as const) {
      const threshold = base * factor;
      for (const [stress, shouldDefault] of [
        [threshold - 0.001, true],
        [threshold + 0.001, false],
      ] as const) {
        const world = fundedWorld();
        world.localEconomy.condition = condition;
        const loan = makeLoan({
          baseDefaultChance: base,
          stressValue: stress,
          troubleDayOfTerm: 1,
          pricingBand: risk,
          assessment: risk,
        });
        fundLoan(world, loan);
        processLoansMidnight(world);
        if (shouldDefault) {
          expect(world.loans).toHaveLength(0);
          expect(world.lendingFiguresToday.defaults).toBe(1);
        } else {
          expect(world.loans).toHaveLength(1);
          expect(world.lendingFiguresToday.defaults).toBe(0);
        }
      }
    }
  });

  it('never re-tests a loan that survives its trouble day', () => {
    const world = fundedWorld();
    world.localEconomy.condition = 'steady';
    // u = 0.2 survives steady (0.2 >= 0.18) but would default in a slump
    // (0.2 < 0.18 x 1.8 = 0.324) if the test ever fired again.
    const loan = makeLoan({
      baseDefaultChance: 0.18,
      stressValue: 0.2,
      troubleDayOfTerm: 2,
      termDays: 28,
    });
    fundLoan(world, loan);
    processLoansMidnight(world); // day 1
    processLoansMidnight(world); // day 2: trouble day, survives
    expect(world.loans).toHaveLength(1);
    world.localEconomy.condition = 'slump';
    for (let day = 3; day <= 28; day += 1) processLoansMidnight(world);
    expect(world.lendingFiguresToday.defaults).toBe(0);
  });

  it('reads the economy on the trouble day, not at approval', () => {
    const world = fundedWorld();
    world.localEconomy.condition = 'steady';
    // u = 0.1 survives steady (0.1 >= 0.06) but defaults in slump (0.1 < 0.108).
    const loan = makeLoan({ baseDefaultChance: 0.06, stressValue: 0.1, troubleDayOfTerm: 3 });
    fundLoan(world, loan);
    processLoansMidnight(world);
    processLoansMidnight(world);
    expect(world.loans).toHaveLength(1);
    world.localEconomy.condition = 'slump';
    processLoansMidnight(world); // day 3: trouble day in slump
    expect(world.loans).toHaveLength(0);
    expect(world.lendingFiguresToday.defaults).toBe(1);
  });

  it('a loan whose trouble day falls in a strong economy is spared', () => {
    const world = fundedWorld();
    world.localEconomy.condition = 'slump';
    // u = 0.1 would default in slump (0.1 < 0.108) but the day lands strong.
    const loan = makeLoan({ baseDefaultChance: 0.06, stressValue: 0.1, troubleDayOfTerm: 2 });
    fundLoan(world, loan);
    processLoansMidnight(world);
    world.localEconomy.condition = 'strong';
    processLoansMidnight(world); // day 2: strong threshold 0.045, survives
    expect(world.loans).toHaveLength(1);
    expect(world.lendingFiguresToday.defaults).toBe(0);
  });
});

describe('rate thresholds with the new shifts', () => {
  it('low adds nothing, medium +150, high +600', () => {
    expect(effectiveRateThresholdBps('low', 700)).toBe(700);
    expect(effectiveRateThresholdBps('medium', 700)).toBe(850);
    expect(effectiveRateThresholdBps('high', 700)).toBe(1300);
  });

  it('acceptance ranges match the spec at the raw draw extremes', () => {
    // The raw triangular draw spans 550-850bps.
    expect(effectiveRateThresholdBps('medium', 550)).toBe(700);
    expect(effectiveRateThresholdBps('medium', 850)).toBe(1000);
    expect(effectiveRateThresholdBps('high', 550)).toBe(1150);
    expect(effectiveRateThresholdBps('high', 850)).toBe(1450);
  });
});

describe('recovery inputs and behaviour', () => {
  it('every approved loan carries u, d, base chance and recovery inputs', () => {
    const world = fundedWorld();
    world.loanRatesBps.low = 500;
    const application = decideLoanApplication(world, null, 100);
    expect(application.result).toBe('approved');
    const loan = world.loans[world.loans.length - 1]!;
    expect(loan.stressValue).toBeGreaterThanOrEqual(0);
    expect(loan.stressValue).toBeLessThan(1);
    expect(loan.troubleDayOfTerm).toBeGreaterThanOrEqual(1);
    expect(loan.troubleDayOfTerm).toBeLessThanOrEqual(loan.termDays);
    expect(loan.baseDefaultChance).toBeGreaterThan(0);
    expect(typeof loan.recoveryMeans).toBe('number');
    expect(typeof loan.recoveryNoise).toBe('number');
    expect(loan.recoveryDelayDays).toBeGreaterThanOrEqual(7);
  });

  it('a defaulted loan enters the same recovery chain with its stored inputs', () => {
    const world = fundedWorld();
    const loan = makeLoan({
      stressValue: 0,
      troubleDayOfTerm: 1,
      recoveryMeans: 0.8,
      recoveryNoise: 0.8,
      recoveryDelayDays: 7,
    });
    fundLoan(world, loan);
    processLoansMidnight(world);
    expect(world.loans).toHaveLength(0);
    expect(world.pendingRecoveries).toHaveLength(1);
    expect(world.pendingRecoveries[0]!.means).toBe(0.8);
    expect(world.pendingRecoveries[0]!.noise).toBe(0.8);
    expect(world.pendingRecoveries[0]!.outstandingAtDefault).toBeGreaterThan(0);
  });
});

describe('determinism and replay', () => {
  it('same seed same hash with lending active, through a round-trip replay', () => {
    const run = (roundTrip: boolean): string => {
      let world = fundedWorld(11);
      for (let index = 0; index < 3 * 1440; index += 1) {
        if (index % 300 === 0) decideLoanApplication(world, null, 85);
        if (roundTrip && index === 700) world = deserialise(serialise(world));
        step(world);
      }
      return hashWorld(world);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });
});
