import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  calculateNetRecovery,
  createPrngState,
  createWorld,
  deserialise,
  drawMeans,
  hashWorld,
  postTransaction,
  processLoanRecoveriesMidnight,
  processLoansMidnight,
  processLocalEconomyMidnight,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type ActiveLoan,
  type LocalEconomyCondition,
  type World,
} from '@reserve/sim';

function makeDefaultingLoan(overrides: Partial<ActiveLoan> = {}): ActiveLoan {
  return {
    id: 'loan-1',
    amount: toMoney(200_000),
    outstanding: toMoney(200_000),
    rateBps: 700,
    termDays: 28,
    assessment: 'medium',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0,
    troubleDayOfTerm: 1,
    baseDefaultChance: 0.06,
    recoveryMeans: 0.8,
    recoveryNoise: 0.8,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    ...overrides,
    pricingBand: overrides.pricingBand ?? overrides.assessment ?? 'medium',
  };
}

function fundLoan(world: World, loan: ActiveLoan): void {
  world.loans.push(loan);
  postTransaction(world.ledger, world.tick, `Loan approved ${loan.id}`, [
    { accountId: ACCOUNT_IDS.loans, amount: loan.amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - loan.amount) },
  ]);
}

function midnightTickForDay(day: number): number {
  return (day - 1) * 1440 - 480;
}

function ledgerZeroSum(world: World): number {
  return Object.values(world.ledger.balances).reduce((total, balance) => total + balance, 0);
}

describe('loan recoveries', () => {
  it('posts the full write-off immediately and the capped recovery after its delay', () => {
    const world = createWorld({ seed: 101 });
    world.tick = midnightTickForDay(2);
    const loan = makeDefaultingLoan();
    fundLoan(world, loan);

    processLoansMidnight(world);

    expect(world.loans).toHaveLength(0);
    expect(world.pendingRecoveries).toHaveLength(1);
    expect(world.lendingFiguresToday.amountWrittenOff).toBe(200_000);
    expect(world.ledger.balances[ACCOUNT_IDS.loanLosses]).toBe(200_000);
    expect(world.ledger.balances[ACCOUNT_IDS.recoveries] ?? 0).toBe(0);
    expect(ledgerZeroSum(world)).toBe(0);

    const pending = world.pendingRecoveries[0];
    if (pending === undefined) throw new Error('missing pending recovery');
    expect(pending.dueDay).toBe(9);
    expect(pending.outstandingAtDefault).toBe(200_000);

    world.tick = midnightTickForDay(9);
    const reservesBefore = world.ledger.balances[ACCOUNT_IDS.reserves] ?? 0;
    processLoanRecoveriesMidnight(world);

    const recovered = world.lendingFiguresToday.recovered;
    expect(world.pendingRecoveries).toHaveLength(0);
    expect(recovered).toBeGreaterThan(0);
    expect(recovered).toBeLessThanOrEqual(200_000);
    expect(world.ledger.balances[ACCOUNT_IDS.recoveries]).toBe(0 - recovered);
    expect(world.ledger.balances[ACCOUNT_IDS.reserves]).toBe(reservesBefore + recovered);
    expect(ledgerZeroSum(world)).toBe(0);
  });

  it('recovers less in a slump than a strong economy for identical inputs', () => {
    const outstanding = toMoney(200_000);
    const strong = calculateNetRecovery(outstanding, 0.55, 0.65, 'strong');
    const steady = calculateNetRecovery(outstanding, 0.55, 0.65, 'steady');
    const soft = calculateNetRecovery(outstanding, 0.55, 0.65, 'soft');
    const slump = calculateNetRecovery(outstanding, 0.55, 0.65, 'slump');
    expect(strong).toBeGreaterThan(steady);
    expect(steady).toBeGreaterThan(soft);
    expect(soft).toBeGreaterThan(slump);
    expect(slump).toBeLessThan(strong);
  });

  it('has exact zero mass and never lets a recovery exceed the write-off', () => {
    expect(calculateNetRecovery(toMoney(100_000), 1, 0.149, 'strong')).toBe(0);
    expect(calculateNetRecovery(toMoney(100_000), 1, 0, 'strong')).toBe(0);
    for (const noise of [0.2, 0.5, 0.8, 0.999999]) {
      for (const condition of ['strong', 'steady', 'soft', 'slump'] as const) {
        const recovery = calculateNetRecovery(toMoney(100_000), 1, noise, condition);
        expect(recovery).toBeLessThanOrEqual(100_000);
      }
    }
  });

  it('higher-means credit bands recover more on average, with noisy overlap', () => {
    const lowPrng = createPrngState(991);
    const highPrng = createPrngState(992);
    const lowMeans: number[] = [];
    const highMeans: number[] = [];
    for (let index = 0; index < 4_000; index += 1) {
      lowMeans.push(drawMeans(lowPrng, 'low'));
      highMeans.push(drawMeans(highPrng, 'high'));
    }
    const average = (values: readonly number[]): number =>
      values.reduce((total, value) => total + value, 0) / values.length;
    expect(average(lowMeans)).toBeGreaterThan(average(highMeans) + 0.3);
    // The traits are noisy rather than a deterministic ranking: some genuinely
    // high-risk borrowers are richer than some genuinely low-risk borrowers.
    const inversions = lowMeans.filter((low, index) => low < (highMeans[index] ?? 0)).length;
    expect(inversions).toBeGreaterThan(100);
  });

  it('round-trips pending recoveries and locksteps to the same hash as an uninterrupted world', () => {
    const world = createWorld({ seed: 113 });
    world.tick = midnightTickForDay(2);
    fundLoan(world, makeDefaultingLoan());
    processLoansMidnight(world);
    expect(world.pendingRecoveries).toHaveLength(1);

    const restored = deserialise(serialise(world));
    expect(restored.pendingRecoveries).toEqual(world.pendingRecoveries);
    expect(restored.creditPrng).toEqual(world.creditPrng);
    expect(restored.localEconomy).toEqual(world.localEconomy);

    const stopTick = midnightTickForDay(10) + 20;
    while (world.tick < stopTick) step(world);
    while (restored.tick < stopTick) step(restored);
    expect(restored.pendingRecoveries).toEqual(world.pendingRecoveries);
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(world.pendingRecoveries).toHaveLength(0);
    expect(world.ledger.balances[ACCOUNT_IDS.recoveries]).toBeLessThanOrEqual(0);
  });
});

describe('local economy', () => {
  function sequences(seed: number, days: number): LocalEconomyCondition[] {
    const world = createWorld({ seed });
    const sequence: LocalEconomyCondition[] = [];
    for (let index = 0; index < days; index += 1) {
      processLocalEconomyMidnight(world);
      sequence.push(world.localEconomy.condition);
    }
    return sequence;
  }

  it('visits all four conditions, steady dominates, slumps are rarer and last multiple days', () => {
    const sequence = sequences(71, 20_000);
    const counts: Record<LocalEconomyCondition, number> = {
      strong: 0,
      steady: 0,
      soft: 0,
      slump: 0,
    };
    for (const condition of sequence) counts[condition] += 1;
    for (const condition of ['strong', 'steady', 'soft', 'slump'] as const) {
      expect(counts[condition]).toBeGreaterThan(0);
    }
    expect(counts.steady).toBeGreaterThan(counts.soft);
    expect(counts.steady).toBeGreaterThan(counts.strong);
    expect(counts.slump).toBeLessThan(counts.steady);

    const slumpLengths: number[] = [];
    let current = 0;
    for (const condition of sequence) {
      if (condition === 'slump') current += 1;
      else if (current > 0) {
        slumpLengths.push(current);
        current = 0;
      }
    }
    if (current > 0) slumpLengths.push(current);
    const averageSlumpLength =
      slumpLengths.reduce((total, length) => total + length, 0) / slumpLengths.length;
    expect(averageSlumpLength).toBeGreaterThan(4);
    expect(averageSlumpLength).toBeLessThan(20);
  });

  it('same seed gives the same sequence and different seeds usually differ', () => {
    expect(sequences(72, 500)).toEqual(sequences(72, 500));
    expect(sequences(72, 500)).not.toEqual(sequences(73, 500));
  });

  it('transitions at midnight next to the weather draw without changing the legacy weather stream', () => {
    const world = createWorld({ seed: 74 });
    const beforeWeatherDrawState = world.prng.state;
    processLocalEconomyMidnight(world);
    // The local economy has its own seeded stream: the legacy world PRNG is
    // untouched, preserving no-loan customer/town behaviour from the base model.
    expect(world.prng.state).toBe(beforeWeatherDrawState);
    const second = createWorld({ seed: 74 });
    processLocalEconomyMidnight(second);
    expect(second.localEconomy).toEqual(world.localEconomy);
  });

  it('serializes the condition and independent transition generator', () => {
    const world = createWorld({ seed: 75 });
    for (let index = 0; index < 25; index += 1) processLocalEconomyMidnight(world);
    const restored = deserialise(serialise(world));
    expect(restored.localEconomy).toEqual(world.localEconomy);
    processLocalEconomyMidnight(world);
    processLocalEconomyMidnight(restored);
    expect(restored.localEconomy).toEqual(world.localEconomy);
    expect(worldTimeAtTick(world.tick).day).toBe(1);
  });
});
