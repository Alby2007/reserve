import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createPrngState,
  createWorld,
  decideLoanApplication,
  deserialise,
  drawRateThresholdBps,
  effectiveRateThresholdBps,
  hashWorld,
  isResidentInMarket,
  nextPrng,
  processLoanRecoveriesMidnight,
  processLoansMidnight,
  replay,
  serialise,
  worldTimeAtTick,
  type Command,
  type LoanRisk,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function setRates(world: World, low: number, medium: number, high: number): void {
  send(world, { type: 'loans.set-rate', rateBps: low });
  send(world, { type: 'loans.set-band-rate', band: 'high', rateBps: high });
  send(world, { type: 'loans.set-band-rate', band: 'medium', rateBps: medium });
}

describe('risk-based loan pricing commands', () => {
  it('set-rate sets all three bands and band commands enforce low <= medium <= high', () => {
    const world = createWorld({ seed: 20 });
    expect(world.loanRatesBps).toEqual({ low: 700, medium: 700, high: 700 });
    send(world, { type: 'loans.set-rate', rateBps: 600 });
    expect(world.loanRatesBps).toEqual({ low: 600, medium: 600, high: 600 });

    send(world, { type: 'loans.set-band-rate', band: 'high', rateBps: 900 });
    expect(world.loanRatesBps.high).toBe(900);
    send(world, { type: 'loans.set-band-rate', band: 'medium', rateBps: 750 });
    expect(world.loanRatesBps).toEqual({ low: 600, medium: 750, high: 900 });

    const events = applyCommand(world, {
      type: 'loans.set-band-rate',
      band: 'low',
      rateBps: 800,
    });
    const rejected = events.find((event) => event.type === 'command.rejected');
    expect(rejected?.type).toBe('command.rejected');
    if (rejected?.type === 'command.rejected') {
      expect(rejected.reason).toContain('low <= medium <= high');
    }
    expect(world.loanRatesBps).toEqual({ low: 600, medium: 750, high: 900 });

    const badMedium = applyCommand(world, {
      type: 'loans.set-band-rate',
      band: 'medium',
      rateBps: 950,
    });
    expect(badMedium.some((event) => event.type === 'command.rejected')).toBe(true);
    expect(world.loanRatesBps.medium).toBe(750);
  });
});

describe('risk-based borrower thresholds and quotes', () => {
  it('transforms the same drawn threshold by hidden credit band without consuming draws', () => {
    const first = createPrngState(99);
    const second = createPrngState(99);
    const drawn = drawRateThresholdBps(first);
    expect(drawRateThresholdBps(second)).toBe(drawn);

    const before = first.state;
    expect(effectiveRateThresholdBps('low', drawn)).toBe(drawn);
    expect(effectiveRateThresholdBps('medium', drawn)).toBe(drawn + 150);
    expect(effectiveRateThresholdBps('high', drawn)).toBe(drawn + 600);
    expect(effectiveRateThresholdBps('high', 1950)).toBe(2000);
    expect(first.state).toBe(before);
    expect(nextPrng(first)).toBe(nextPrng(second));
  });

  it('quotes low, medium and high band rates by assessment, and prior defaulters high', () => {
    const world = createWorld({ seed: 21, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    setRates(world, 500, 700, 900);
    for (const borrower of world.town.residents) borrower.rateThresholdBps = 2000;

    const quoted = new Map<LoanRisk, number>();
    for (const borrower of world.town.residents) {
      const application = decideLoanApplication(world, borrower.id);
      if (application.result === 'approved' && !quoted.has(application.assessment)) {
        quoted.set(application.assessment, application.rateBps);
      }
      if (quoted.size === 3) break;
    }
    expect(quoted).toEqual(
      new Map<LoanRisk, number>([
        ['low', 500],
        ['medium', 700],
        ['high', 900],
      ]),
    );

    const defaulter = world.town.residents.find((borrower) => borrower.creditworthiness === 'low');
    expect(defaulter).toBeDefined();
    if (defaulter === undefined) return;
    defaulter.creditOutcomes.push({
      day: worldTimeAtTick(world.tick).day,
      outcome: 'defaulted',
      lender: 'you',
    });
    const application = decideLoanApplication(world, defaulter.id);
    // The interview itself reads low: the high-band quote must come from the
    // defaulter override, not from noisy interview evidence.
    expect(application.assessment).toBe('low');
    expect(application.result).toBe('approved');
    expect(application.rateBps).toBe(900);
  });

  it('an applicant below the quote declines terms, cools off, and is not a bank decline', () => {
    const world = createWorld({ seed: 22, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    setRates(world, 700, 700, 700);
    const borrower = world.town.residents.find((candidate) => candidate.creditworthiness === 'low');
    expect(borrower).toBeDefined();
    if (borrower === undefined) return;
    borrower.rateThresholdBps = 550;

    const loansBefore = world.loans.length;
    const application = decideLoanApplication(world, borrower.id);
    expect(application.result).toBe('declined-terms');
    expect(application.reason).toBe('rate');
    expect(world.loans).toHaveLength(loansBefore);
    expect(world.lendingFiguresToday.declinedTerms).toBe(1);
    expect(world.lendingFiguresToday.declinedRisk).toBe(0);
    expect(world.lendingFiguresToday.declinedReserves).toBe(0);
    expect(world.loanBandStats[application.assessment].declinedTerms).toBe(1);
    expect(borrower.coolingUntilDay).toBe(15);
    expect(isResidentInMarket(world, borrower, new Set())).toBe(false);
  });
});

describe('risk-band statistics and persistence', () => {
  it('per-band money totals reconcile to the ledger and outcomes reconcile to volume', () => {
    const world = createWorld({ seed: 23, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    for (let index = 0; index < 30; index += 1) decideLoanApplication(world);
    for (let index = 0; index < 100 && world.loans.length > 0; index += 1) {
      processLoansMidnight(world);
    }
    expect(world.loans).toHaveLength(0);
    for (const recovery of world.pendingRecoveries) recovery.dueDay = 1;
    processLoanRecoveriesMidnight(world);
    expect(world.pendingRecoveries).toHaveLength(0);

    const bands = Object.values(world.loanBandStats);
    const sum = (field: 'interestReceived' | 'amountWrittenOff' | 'recovered') =>
      bands.reduce((total, stats) => total + stats[field], 0);
    expect(sum('interestReceived')).toBe(
      0 - (world.ledger.balances[ACCOUNT_IDS.loanInterestIncome] ?? 0),
    );
    expect(sum('amountWrittenOff')).toBe(world.ledger.balances[ACCOUNT_IDS.loanLosses] ?? 0);
    expect(sum('recovered')).toBe(0 - (world.ledger.balances[ACCOUNT_IDS.recoveries] ?? 0));
    for (const stats of bands) {
      expect(stats.repaid + stats.defaulted).toBe(stats.loansMade);
    }
  });

  it('save/load round-trips band rates and statistics, and replay is deterministic', () => {
    const world = createWorld({ seed: 24, startingCash: 500_000_000 });
    setRates(world, 500, 700, 900);
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(restored.loanRatesBps).toEqual({ low: 500, medium: 700, high: 900 });

    const commands = [
      { tick: 0, command: { type: 'loans.set-band-rate', band: 'high', rateBps: 900 } as Command },
      { tick: 1, command: { type: 'loans.set-rate', rateBps: 600 } as Command },
    ];
    expect(replay({ seed: 24 }, commands, 100).hash).toBe(replay({ seed: 24 }, commands, 100).hash);
  });
});
