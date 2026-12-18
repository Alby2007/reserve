import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  BORROWER_RATE_THRESHOLD_MIN_BPS,
  BORROWER_RATE_THRESHOLD_SPAN_BPS,
  createWorld,
  decideLoanApplication,
  deserialise,
  hashWorld,
  nextPrng,
  processLoansMidnight,
  replay,
  SAVE_VERSION,
  serialise,
  step,
  toleranceDefaultFactorBps,
  type ActiveLoan,
  type Command,
  type LoanRisk,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from '../scripts/paceBank.ts';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
}

function lendableWorld(seed = 8): World {
  const world = createWorld({ seed, startingCash: 500_000_000 });
  send(world, { type: 'loans.set-rate', rateBps: 100 });
  send(world, { type: 'loans.set-strictness', strictness: 'loose' });
  send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
  return world;
}

function approvePopulationLoan(
  drawnThresholdBps: number,
  truth: LoanRisk,
): { world: World; loan: ActiveLoan } {
  const world = lendableWorld();
  const borrower = world.town.residents[0];
  if (borrower === undefined) throw new Error('pool empty');
  borrower.rateThresholdBps = drawnThresholdBps;
  borrower.creditworthiness = truth;
  const application = decideLoanApplication(world, borrower.id, 100);
  expect(application.result).toBe('approved');
  const loan = world.loans[world.loans.length - 1];
  if (loan === undefined) throw new Error('approved application created no loan');
  return { world, loan };
}

describe('adverse-selection tolerance factor', () => {
  it.each([
    [BORROWER_RATE_THRESHOLD_MIN_BPS, 6_700, 0.67],
    [BORROWER_RATE_THRESHOLD_MIN_BPS + BORROWER_RATE_THRESHOLD_SPAN_BPS / 2, 10_000, 1.0],
    [BORROWER_RATE_THRESHOLD_MIN_BPS + BORROWER_RATE_THRESHOLD_SPAN_BPS, 13_300, 1.33],
  ] as const)('threshold %i gives factor %i bps', (threshold, factorBps, factor) => {
    expect(toleranceDefaultFactorBps(threshold)).toBe(factorBps);
    expect(toleranceDefaultFactorBps(threshold) / 10_000).toBe(factor);
  });

  it('pins the integer rounding across the threshold range', () => {
    // The span constant divides exactly by the threshold span, so every valid
    // integer threshold currently produces an exact integer factor. These
    // pins lock the single-rounding fixed-point contract and its endpoints.
    expect(toleranceDefaultFactorBps(551)).toBe(6_722);
    expect(toleranceDefaultFactorBps(699)).toBe(9_978);
    expect(toleranceDefaultFactorBps(700)).toBe(10_000);
    expect(toleranceDefaultFactorBps(701)).toBe(10_022);
    expect(toleranceDefaultFactorBps(849)).toBe(13_278);
    for (let threshold = 550; threshold <= 850; threshold += 1) {
      expect(Number.isInteger(toleranceDefaultFactorBps(threshold))).toBe(true);
    }
  });

  it('averages within 2% of 1.0 in each creditworthiness class of a fresh register', () => {
    const world = createWorld({ seed: 42 });
    expect(world.town.residents).toHaveLength(2_000);
    for (const risk of ['low', 'medium', 'high'] as const) {
      const factors = world.town.residents
        .filter((resident) => resident.creditworthiness === risk)
        .map((resident) => toleranceDefaultFactorBps(resident.rateThresholdBps) / 10_000);
      expect(factors.length).toBeGreaterThan(0);
      const mean = factors.reduce((sum, factor) => sum + factor, 0) / factors.length;
      expect(mean).toBeGreaterThan(0.98);
      expect(mean).toBeLessThan(1.02);
    }
  });
});

describe('adverse selection at approval', () => {
  it.each([
    ['low', 0.02],
    ['medium', 0.06],
    ['high', 0.18],
  ] as const)('scales the %s class base chance at approval', (truth, base) => {
    for (const [threshold, factorBps] of [
      [550, 6_700],
      [700, 10_000],
      [850, 13_300],
    ] as const) {
      const { loan } = approvePopulationLoan(threshold, truth);
      expect(loan.baseDefaultChance).toBeCloseTo((base * factorBps) / 10_000, 12);
    }
  });

  it('matches the mandated high-risk example: about 12% at the bottom and 24% at the top', () => {
    expect(approvePopulationLoan(550, 'high').loan.baseDefaultChance).toBeCloseTo(0.1206, 12);
    expect(approvePopulationLoan(850, 'high').loan.baseDefaultChance).toBeCloseTo(0.2394, 12);
  });

  it('the trouble-day decision uses the factored stored base with the economy factor', () => {
    for (const [stressOffset, shouldDefault] of [
      [-0.0001, true],
      [0.0001, false],
    ] as const) {
      const { world, loan } = approvePopulationLoan(550, 'high');
      world.localEconomy.condition = 'slump';
      loan.troubleDayOfTerm = 1;
      loan.stressValue = loan.baseDefaultChance * 1.8 + stressOffset;
      processLoansMidnight(world);
      expect(world.lendingFiguresToday.defaults).toBe(shouldDefault ? 1 : 0);
      expect(world.loans).toHaveLength(shouldDefault ? 0 : 1);
    }
  });

  it('keeps the legacy walk-in seam at factor 1.0', () => {
    const world = lendableWorld();
    const application = decideLoanApplication(world, null, 100);
    expect(application.result).toBe('approved');
    const loan = world.loans[world.loans.length - 1];
    expect(loan).toBeDefined();
    expect([0.02, 0.06, 0.18]).toContain(loan?.baseDefaultChance);
  });

  it('treats a missing borrower id as the same no-record walk-in fallback', () => {
    const world = lendableWorld();
    const application = decideLoanApplication(world, 'borrower-not-in-pool', 100);
    expect(application.result).toBe('approved');
    const loan = world.loans[world.loans.length - 1];
    expect(loan?.borrowerId).toBe('borrower-not-in-pool');
    expect([0.02, 0.06, 0.18]).toContain(loan?.baseDefaultChance);
  });

  it('consumes no extra PRNG draws for a population approval', () => {
    const world = lendableWorld();
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    const expectedPrng = { state: world.prng.state };
    const expectedCreditPrng = { state: world.creditPrng.state };
    // Established population-approval sequence: ask, term, assessment, stress
    // value and trouble day on the world stream; recovery noise and delay on
    // the independent credit stream. The adverse-selection factor is pure.
    for (let index = 0; index < 5; index += 1) nextPrng(expectedPrng);
    for (let index = 0; index < 2; index += 1) nextPrng(expectedCreditPrng);

    const application = decideLoanApplication(world, borrower.id, 100);
    expect(application.result).toBe('approved');
    expect(world.prng.state).toBe(expectedPrng.state);
    expect(world.creditPrng.state).toBe(expectedCreditPrng.state);
  });
});

describe('adverse-selection determinism and replay', () => {
  it('bumps the save version and rejects the prior version without migration', () => {
    expect(SAVE_VERSION).toBe(51);
    const save = serialise(createWorld({ seed: 42 }));
    expect(JSON.parse(save)).toMatchObject({ version: 51 });
    const prior = save.replace('"version":51', '"version":50');
    expect(() => deserialise(prior)).toThrow('unsupported save version: 50');
  });

  it('same seed, same hash with population loans, including a save round-trip', () => {
    const run = (roundTrip: boolean): string => {
      let world = lendableWorld(19);
      for (let tick = 0; tick < 2 * 1440; tick += 1) {
        if (tick % 240 === 0) {
          const borrower = world.town.residents[(tick / 240) % world.town.residents.length];
          if (borrower !== undefined) decideLoanApplication(world, borrower.id, 85);
        }
        if (roundTrip && tick === 700) world = deserialise(serialise(world));
        step(world);
      }
      return hashWorld(world);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });

  it('a replay with organic population loans verifies to the same hash', () => {
    const config = { seed: 2, plotId: 'edge-of-town' } as const;
    const setup: Command[] = [
      ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
      { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'service.set', service: 'personal-loans', enabled: true },
      { type: 'loans.set-rate', rateBps: 100 },
      { type: 'loans.set-strictness', strictness: 'loose' },
    ];
    const world = createWorld(config);
    const commandLog: { tick: number; command: Command }[] = [];
    for (const command of setup) {
      send(world, command);
      commandLog.push({ tick: 0, command });
    }

    while (world.tick < 1440 * 5 && !world.loans.some((loan) => loan.borrowerId !== null)) {
      step(world);
    }
    expect(world.loans.some((loan) => loan.borrowerId !== null)).toBe(true);

    const result = replay(config, commandLog, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  }, 60_000);
});
