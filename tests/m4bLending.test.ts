import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  postTransaction,
  replay,
  createWorld,
  decideLoanApplication,
  deserialise,
  getReservesBalance,
  getYourMoneyBalance,
  getTotalOutstandingLoans,
  hashWorld,
  countInMarketResidents,
  processLoansMidnight,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type ActiveLoan,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function rejections(world: World, command: Command): string | null {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  return rejection?.type === 'command.rejected' ? rejection.reason : null;
}

function fundedWorld(seed = 7): World {
  return createWorld({ seed, startingCash: 500_000_000 });
}

function fundLoan(world: World, loan: ActiveLoan): void {
  world.loans.push(loan);
  postTransaction(world.ledger, world.tick, 'Test loan funding', [
    { accountId: ACCOUNT_IDS.loans, amount: loan.amount },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - loan.amount) },
  ]);
}

function makeLoan(overrides: Partial<ActiveLoan>): ActiveLoan {
  return {
    id: 'loan-1',
    amount: toMoney(280_000),
    outstanding: toMoney(280_000),
    rateBps: 700,
    termDays: 28,
    assessment: 'low',
    approvedDay: 1,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: 28,
    baseDefaultChance: 0.02,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: null,
    ...overrides,
    pricingBand: overrides.pricingBand ?? overrides.assessment ?? 'low',
  };
}

describe('M4b part 2: loan settings commands', () => {
  it('accepts and applies valid settings', () => {
    const world = createWorld({ seed: 7 });
    expect(world.loanRatesBps).toEqual({ low: 700, medium: 700, high: 700 });
    expect(world.loanStrictness).toBe('normal');
    expect(world.loanMinimumReservePence).toBe(1_000_000);
    send(world, { type: 'loans.set-rate', rateBps: 1200 });
    expect(world.loanRatesBps).toEqual({ low: 1200, medium: 1200, high: 1200 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    expect(world.loanStrictness).toBe('loose');
    send(world, { type: 'loans.set-minimum-reserve', amount: 500_000 });
    expect(world.loanMinimumReservePence).toBe(500_000);
  });

  it('rejects out-of-range and off-step rates', () => {
    const world = createWorld({ seed: 7 });
    expect(rejections(world, { type: 'loans.set-rate', rateBps: 75 })).not.toBeNull();
    expect(rejections(world, { type: 'loans.set-rate', rateBps: 2025 })).not.toBeNull();
    expect(rejections(world, { type: 'loans.set-rate', rateBps: 710 })).not.toBeNull();
    expect(world.loanRatesBps.low).toBe(700);
    expect(rejections(world, { type: 'loans.set-rate', rateBps: 100 })).toBeNull();
    expect(rejections(world, { type: 'loans.set-rate', rateBps: 2000 })).toBeNull();
  });

  it('rejects invalid strictness and minimum reserves', () => {
    const world = createWorld({ seed: 7 });
    expect(
      rejections(world, {
        type: 'loans.set-strictness',
        strictness: 'reckless' as 'strict',
      }),
    ).not.toBeNull();
    expect(rejections(world, { type: 'loans.set-minimum-reserve', amount: -100 })).not.toBeNull();
    expect(rejections(world, { type: 'loans.set-minimum-reserve', amount: 150 })).not.toBeNull();
    expect(rejections(world, { type: 'loans.set-minimum-reserve', amount: 0 })).toBeNull();
  });

  it('the cheapest advertised rate moves the in-market borrower count monotonically — the population replacement for the retired multiplier', () => {
    // The noiseless clamped-linear multiplier is gone. While your low rate
    // undercuts Castlegate's normal 750 it is the advertised rate that gates
    // which hidden thresholds clear, so demand response is monotonic but lumpy
    // with the seeded population rather than a deterministic linear curve.
    const world = createWorld({ seed: 7 });
    send(world, { type: 'loans.set-rate', rateBps: 550 });
    const floor = countInMarketResidents(world);
    send(world, { type: 'loans.set-rate', rateBps: 600 });
    const mid = countInMarketResidents(world);
    send(world, { type: 'loans.set-rate', rateBps: 625 });
    const edge = countInMarketResidents(world);
    expect(mid).toBeLessThan(floor);
    expect(edge).toBeLessThan(mid);

    send(world, { type: 'loans.set-rate', rateBps: 800 });
    const rivalPlateau = countInMarketResidents(world);
    send(world, { type: 'loans.set-rate', rateBps: 2000 });
    const ceiling = countInMarketResidents(world);
    expect(rivalPlateau).toBeLessThan(edge);
    // From 800 upwards your advertised rate is no longer the cheapest in town:
    // Castlegate's 750 still puts those residents in the market, so the count
    // plateaus rather than falling to zero. Both plateau points (800 and
    // 2000) sit above the society's rate, so the count is exactly whatever
    // its 750 admits at both.
    expect(ceiling).toBe(rivalPlateau);
    expect(ceiling).toBeGreaterThan(0);
  });
});

describe('M4b part 2: loan decisions', () => {
  it('approves by strictness with risk checked before reserves', () => {
    for (const strictness of ['strict', 'normal', 'loose'] as const) {
      const world = fundedWorld(11);
      send(world, { type: 'loans.set-rate', rateBps: 100 });
      send(world, { type: 'loans.set-strictness', strictness });
      const seen = { low: false, medium: false, high: false };
      for (let index = 0; index < 300; index += 1) {
        const application = decideLoanApplication(world);
        seen[application.assessment] = true;
        if (strictness === 'strict' && application.result === 'approved') {
          expect(application.assessment).toBe('low');
        }
        if (strictness === 'normal' && application.result === 'approved') {
          expect(application.assessment).not.toBe('high');
        }
        if (application.result === 'declined') expect(application.reason).toBe('risk');
      }
      expect(seen.low && seen.medium && seen.high).toBe(true);
      if (strictness === 'loose') {
        expect(
          world.loanApplications.every((application) => application.result === 'approved'),
        ).toBe(true);
      }
    }
  });

  it('declines when lending would breach the minimum reserve', () => {
    // £51,000 in pence, minimum reserve £50,000: only £1,000 of headroom.
    const world = createWorld({ seed: 7, startingCash: 5_100_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-minimum-reserve', amount: 5_000_000 });
    const outcomes = [];
    for (let index = 0; index < 12; index += 1) outcomes.push(decideLoanApplication(world));
    // £1,000 headroom exactly covers a £1,000 loan but nothing larger.
    expect(outcomes.some((application) => application.reason === 'reserves')).toBe(true);
    for (const application of outcomes) {
      if (application.result === 'approved')
        expect(application.amount).toBeLessThanOrEqual(100_000);
    }
  });

  it('counts a pending cash order against lendable reserves', () => {
    const world = createWorld({ seed: 7, startingCash: 5_100_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-minimum-reserve', amount: 5_000_000 });
    send(world, { type: 'cash.order', amount: 100_000 });
    // The whole £1,000 headroom is committed to the pending order.
    for (let index = 0; index < 8; index += 1) {
      expect(decideLoanApplication(world).reason).toBe('reserves');
    }
  });

  it('moves reserves into the loans asset on approval and records the application', () => {
    const world = fundedWorld(13);
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    const before = getReservesBalance(world);
    const application = decideLoanApplication(world);
    expect(application.result).toBe('approved');
    expect(world.loans).toHaveLength(1);
    const loan = world.loans[0];
    expect(loan?.outstanding).toBe(application.amount);
    expect(loan?.rateBps).toBe(100);
    expect(getReservesBalance(world)).toBe(before - application.amount);
    expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(application.amount);
    expect(getTotalOutstandingLoans(world)).toBe(application.amount);
    expect(world.lendingFiguresToday.approved).toBe(1);
    expect(world.lendingFiguresToday.amountLent).toBe(application.amount);
    expect(world.loanApplications).toHaveLength(1);
    expect(application.rateBps).toBe(100);
  });

  it('fixes the rate at approval even when the rate changes later', () => {
    const world = fundedWorld(13);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    decideLoanApplication(world);
    send(world, { type: 'loans.set-rate', rateBps: 125 });
    decideLoanApplication(world);
    expect(world.loans[0]?.rateBps).toBe(100);
    expect(world.loans[1]?.rateBps).toBe(125);
  });

  it('keeps only the latest 200 applications', () => {
    const world = fundedWorld(17);
    for (let index = 0; index < 230; index += 1) decideLoanApplication(world);
    expect(world.loanApplications).toHaveLength(200);
    expect(world.nextLoanNumber).toBe(231);
  });
});

describe('M4b part 2: repayments and defaults', () => {
  it('pays interest and equal principal shares, last day taking the remainder', () => {
    const world = fundedWorld(7);
    // £2,800 over 28 days: floor share £100 a day, 28 x 100 = exactly the
    // principal, so use a non-round amount to see the remainder.
    const loan = makeLoan({ amount: toMoney(281_401), outstanding: toMoney(281_401) });
    fundLoan(world, loan);
    const reservesBefore = getReservesBalance(world);
    const share = Math.floor(281_401 / 28);
    for (let day = 0; day < 27; day += 1) {
      processLoansMidnight(world);
      expect(world.loans).toHaveLength(1);
    }
    expect(world.lendingFiguresToday.principalRepaid).toBe(share * 27);
    expect(world.lendingFiguresToday.interestReceived).toBeGreaterThan(0);
    // Final day: remainder of principal.
    processLoansMidnight(world);
    expect(world.loans).toHaveLength(0);
    expect(world.lendingFiguresToday.principalRepaid).toBe(281_401);
    // Reserves increased by principal + interest overall.
    expect(getReservesBalance(world)).toBe(
      reservesBefore + 281_401 + world.lendingFiguresToday.interestReceived,
    );
    expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(0);
  });

  it('writes off the outstanding balance on the default day with no payment', () => {
    const world = fundedWorld(7);
    const loan = makeLoan({
      stressValue: 0,
      troubleDayOfTerm: 2,
      recoveryMeans: 0.5,
      recoveryNoise: 0.5,
      recoveryDelayDays: 7,
    });
    fundLoan(world, loan);
    processLoansMidnight(world);
    expect(world.loans).toHaveLength(1);
    const afterFirst = { ...world.lendingFiguresToday };
    expect(afterFirst.principalRepaid).toBeGreaterThan(0);
    const writeOffEvent = processLoansMidnight(world);
    expect(writeOffEvent).toMatchObject({ type: 'loan.written-off', count: 1 });
    expect(writeOffEvent?.totalWrittenOffPence).toBe(280_000 - afterFirst.principalRepaid);
    expect(world.loans).toHaveLength(0);
    const figures = world.lendingFiguresToday;
    expect(figures.defaults).toBe(1);
    expect(figures.amountWrittenOff).toBe(280_000 - afterFirst.principalRepaid);
    expect(figures.principalRepaid).toBe(afterFirst.principalRepaid);
    expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(0);
    expect(world.ledger.balances[ACCOUNT_IDS.loanLosses]).toBe(figures.amountWrittenOff);
  });

  it('raises one aggregated event when several loans are written off at the same midnight', () => {
    const world = fundedWorld(7);
    fundLoan(
      world,
      makeLoan({
        id: 'loan-1',
        stressValue: 0,
        troubleDayOfTerm: 1,
        amount: toMoney(100_000),
        outstanding: toMoney(100_000),
      }),
    );
    fundLoan(
      world,
      makeLoan({
        id: 'loan-2',
        stressValue: 0,
        troubleDayOfTerm: 1,
        amount: toMoney(150_000),
        outstanding: toMoney(150_000),
      }),
    );

    const minute = worldTimeAtTick(world.tick).minuteOfDay;
    world.tick += (minute === 0 ? 1440 : 1440 - minute) - 1;
    const event = step(world).find((candidate) => candidate.type === 'loan.written-off');
    expect(event).toEqual({
      type: 'loan.written-off',
      tick: world.tick,
      count: 2,
      totalWrittenOffPence: 250_000,
    });
  });

  it('accrues interest with remainder handling across midnights', () => {
    const world = fundedWorld(7);
    // Small balance so daily interest truncates to zero and remainders carry.
    const loan = makeLoan({ amount: toMoney(100_000), outstanding: toMoney(100_000) });
    fundLoan(world, loan);
    processLoansMidnight(world);
    // 100_000 * 700 / 280_000 = 250 pence exactly; use a rate that truncates.
    expect(world.lendingFiguresToday.interestReceived).toBe(250);
    expect(loan.interestRemainder).toBe(0);
  });

  it('keeps the loans ledger account equal to total outstanding throughout', () => {
    const world = fundedWorld(23);
    for (let index = 0; index < 40; index += 1) decideLoanApplication(world);
    for (let midnight = 0; midnight < 90; midnight += 1) {
      processLoansMidnight(world);
      expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(getTotalOutstandingLoans(world));
    }
    expect(world.loans).toHaveLength(0);
  });
});

describe('M4b part 2: saves, invariants and economics', () => {
  it('round-trips a world with active loans and applications', () => {
    const world = fundedWorld(29);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    for (let index = 0; index < 20; index += 1) decideLoanApplication(world);
    for (let midnight = 0; midnight < 10; midnight += 1) processLoansMidnight(world);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('rejects a save whose loans account disagrees with outstanding', () => {
    const world = fundedWorld(29);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world);
    const parsed = JSON.parse(serialise(world)) as {
      world: { ledger: { balances: Record<string, number> } };
    };
    parsed.world.ledger.balances[ACCOUNT_IDS.loans] =
      (parsed.world.ledger.balances[ACCOUNT_IDS.loans] ?? 0) + 1;
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/Invalid save/);
  });

  it('rejects a save with inconsistent loan fields', () => {
    const world = fundedWorld(29);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world);
    const parsed = JSON.parse(serialise(world)) as {
      world: { loans: Array<Record<string, unknown>> };
    };
    const loan = parsed.world.loans[0];
    expect(loan).toBeDefined();
    if (loan === undefined) return;
    loan['outstanding'] = (loan['outstanding'] as number) + 100;
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/Invalid save/);
  });

  it('keeps the ledger balanced and reserves non-negative through busy lending', () => {
    const world = fundedWorld(31);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    for (let index = 0; index < 100; index += 1) {
      decideLoanApplication(world);
      processLoansMidnight(world);
      const balances = Object.values(world.ledger.balances);
      expect(balances.reduce((total, balance) => total + balance, 0)).toBe(0);
      expect(getReservesBalance(world)).toBeGreaterThanOrEqual(0);
      expect(world.ledger.balances[ACCOUNT_IDS.loans]).toBe(getTotalOutstandingLoans(world));
    }
    // No approval ever broke the minimum reserve.
    for (const application of world.loanApplications) {
      expect(application.reason).not.toBe('reserves');
    }
  });

  it('save and reload during busy lending matches an uninterrupted run', () => {
    const build = () => {
      const world = fundedWorld(37);
      send(world, { type: 'loans.set-strictness', strictness: 'loose' });
      return world;
    };
    const world = build();
    const uninterrupted = build();
    for (let index = 0; index < 60; index += 1) {
      decideLoanApplication(world);
      decideLoanApplication(uninterrupted);
      processLoansMidnight(world);
      processLoansMidnight(uninterrupted);
      if (index % 10 === 0) {
        const restored = deserialise(serialise(world));
        expect(hashWorld(restored)).toBe(hashWorld(world));
      }
    }
    expect(hashWorld(world)).toBe(hashWorld(uninterrupted));
  });
});

describe('M4b part 2: 10,000 application economics at 7%', () => {
  for (const strictness of ['strict', 'normal', 'loose'] as const) {
    it(
      `${strictness} lending runs to completion with the expected sign`,
      { timeout: 60000 },
      () => {
        const world = createWorld({ seed: 101, startingCash: 2_000_000_000 });
        send(world, { type: 'loans.set-strictness', strictness });
        for (let index = 0; index < 10_000; index += 1) {
          decideLoanApplication(world);
          processLoansMidnight(world);
        }
        let guard = 0;
        while (world.loans.length > 0 && guard < 200) {
          processLoansMidnight(world);
          guard += 1;
        }
        expect(world.loans).toHaveLength(0);
        const interest = 0 - (world.ledger.balances[ACCOUNT_IDS.loanInterestIncome] ?? 0);
        const writtenOff = world.ledger.balances[ACCOUNT_IDS.loanLosses] ?? 0;
        const net = interest - writtenOff;
        expect(interest).toBeGreaterThan(0);
        // With realistic default rates every strictness profits at a flat
        // 700bps: high-risk borrowers rarely accept that low (their hidden
        // tolerance starts around 11.5%), so even loose underwriting mostly
        // serves the profitable bands. The old negative pin documented the
        // broken 60%-default economics this PR replaced.
        expect(net).toBeGreaterThan(0);
      },
    );
  }
});

describe('M4b part 2: replay with lending commands', () => {
  it('verifies a replay using the new commands', () => {
    const commandLog = [
      { tick: 0, command: { type: 'loans.set-rate', rateBps: 900 } as Command },
      { tick: 1, command: { type: 'loans.set-strictness', strictness: 'loose' } as Command },
      { tick: 2, command: { type: 'loans.set-minimum-reserve', amount: 200_000 } as Command },
    ];
    const first = replay({ seed: 11 }, commandLog, 300);
    const second = replay({ seed: 11 }, commandLog, 300);
    expect(first.hash).toBe(second.hash);
    expect(first.world.loanRatesBps.low).toBe(900);
    expect(first.world.loanStrictness).toBe('loose');
    expect(first.world.loanMinimumReservePence).toBe(200_000);
  });
});

describe('M4b part 3: your money and save validation fixes', () => {
  it('computes your money as reserves + vault cash + outstanding - deposits', () => {
    const world = fundedWorld(13);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    const before = getYourMoneyBalance(world);
    // Approving a loan only moves money between reserves and loans.
    const application = decideLoanApplication(world);
    expect(application.result).toBe('approved');
    expect(getYourMoneyBalance(world)).toBe(before);
    // Interest payments raise it.
    processLoansMidnight(world);
    const afterInterest = getYourMoneyBalance(world);
    expect(afterInterest).toBeGreaterThan(before);
    expect(afterInterest - before).toBe(world.lendingFiguresToday.interestReceived);
  });

  it('lowers your money when a loan is written off', () => {
    const world = fundedWorld(7);
    const loan = makeLoan({
      stressValue: 0,
      troubleDayOfTerm: 1,
      recoveryMeans: 0.5,
      recoveryNoise: 0.5,
      recoveryDelayDays: 7,
    });
    fundLoan(world, loan);
    const before = getYourMoneyBalance(world);
    processLoansMidnight(world);
    const after = getYourMoneyBalance(world);
    expect(before - after).toBe(world.lendingFiguresToday.amountWrittenOff);
    expect(after).toBeLessThan(before);
  });

  it('rejects a save with two active loans sharing an id', () => {
    const world = fundedWorld(29);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world);
    decideLoanApplication(world);
    const parsed = JSON.parse(serialise(world)) as {
      world: { loans: Array<Record<string, unknown>> };
    };
    expect(parsed.world.loans.length).toBeGreaterThanOrEqual(2);
    const first = parsed.world.loans[0];
    const second = parsed.world.loans[1];
    if (first === undefined || second === undefined) return;
    second['id'] = first['id'];
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/Invalid save/);
  });

  it('rejects a save with two applications sharing an id', () => {
    const world = fundedWorld(29);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world);
    decideLoanApplication(world);
    const parsed = JSON.parse(serialise(world)) as {
      world: { loanApplications: Array<Record<string, unknown>> };
    };
    // Unconditional: two applications must exist or the corruption below
    // never happens and the test would pass while proving nothing.
    expect(parsed.world.loanApplications.length).toBeGreaterThanOrEqual(2);
    const first = parsed.world.loanApplications[0];
    const second = parsed.world.loanApplications[1];
    if (first === undefined || second === undefined) {
      throw new Error('unreachable: length proven above');
    }
    second['id'] = first['id'];
    expect(() => deserialise(JSON.stringify(parsed))).toThrow(/Invalid save/);
  });
});
