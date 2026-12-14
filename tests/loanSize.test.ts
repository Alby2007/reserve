import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  decideLoanApplication,
  deserialise,
  hashWorld,
  getReservesBalance,
  localEconomyLoanAskFactor,
  LOAN_AMOUNT_STEP_PENCE,
  LOAN_ASK_BASE_MAX_PENCE,
  LOAN_ASK_MEANS_SPAN_PENCE,
  LOAN_MAX_AMOUNT_PENCE,
  LOAN_MIN_AMOUNT_PENCE,
  nextPrng,
  replay,
  serialise,
  step,
  toMoney,
  type Command,
  type CommandLogEntry,
  type LoanRisk,
  type LocalEconomyCondition,
  type World,
} from '@reserve/sim';

import { GameController } from '../packages/game/src/gameController';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function rejectionReason(world: World, command: Command): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection === undefined || rejection.type !== 'command.rejected') {
    throw new Error(`expected rejection for ${command.type}`);
  }
  return rejection.reason;
}

const LEGACY_AMOUNT_STEPS = 141;

/** The theoretical mean ask for one borrower under the population formula. */
function theoreticalMeanAsk(means: number, condition: LocalEconomyCondition): number {
  const raw = Math.round(
    (LOAN_ASK_BASE_MAX_PENCE + LOAN_ASK_MEANS_SPAN_PENCE * means) *
      localEconomyLoanAskFactor(condition),
  );
  const maxPence = Math.min(LOAN_MAX_AMOUNT_PENCE, Math.max(LOAN_MIN_AMOUNT_PENCE, raw));
  const maxStep =
    Math.floor((maxPence - LOAN_MIN_AMOUNT_PENCE) / LOAN_AMOUNT_STEP_PENCE) *
      LOAN_AMOUNT_STEP_PENCE +
    LOAN_MIN_AMOUNT_PENCE;
  return (LOAN_MIN_AMOUNT_PENCE + maxStep) / 2;
}

describe('population loan ask calibration', () => {
  it('averages near the per-band targets at steady across seeds 1-5', () => {
    const targets: Record<LoanRisk, number> = { low: 1_000_000, medium: 800_000, high: 550_000 };
    const totals: Record<LoanRisk, { sum: number; count: number }> = {
      low: { sum: 0, count: 0 },
      medium: { sum: 0, count: 0 },
      high: { sum: 0, count: 0 },
    };
    for (let seed = 1; seed <= 5; seed += 1) {
      const world = createWorld({ seed });
      expect(world.localEconomy.condition).toBe('steady');
      for (const borrower of world.town.residents) {
        totals[borrower.creditworthiness].sum += theoreticalMeanAsk(borrower.means, 'steady');
        totals[borrower.creditworthiness].count += 1;
      }
    }
    for (const band of ['low', 'medium', 'high'] as const) {
      const mean = totals[band].sum / totals[band].count;
      const deviation = Math.abs(mean - targets[band]) / targets[band];
      expect(deviation).toBeLessThan(0.05);
    }
  });

  it('orders the economy factor and the per-band mean ask strong > steady > soft > slump', () => {
    expect(localEconomyLoanAskFactor('strong')).toBe(1.15);
    expect(localEconomyLoanAskFactor('steady')).toBe(1);
    expect(localEconomyLoanAskFactor('soft')).toBe(0.85);
    expect(localEconomyLoanAskFactor('slump')).toBe(0.7);

    const conditions: LocalEconomyCondition[] = ['strong', 'steady', 'soft', 'slump'];
    const totals: Record<LoanRisk, Record<LocalEconomyCondition, number>> = {
      low: { strong: 0, steady: 0, soft: 0, slump: 0 },
      medium: { strong: 0, steady: 0, soft: 0, slump: 0 },
      high: { strong: 0, steady: 0, soft: 0, slump: 0 },
    };
    const counts: Record<LoanRisk, number> = { low: 0, medium: 0, high: 0 };
    for (let seed = 1; seed <= 5; seed += 1) {
      const world = createWorld({ seed });
      for (const borrower of world.town.residents) {
        counts[borrower.creditworthiness] += 1;
        for (const condition of conditions) {
          totals[borrower.creditworthiness][condition] += theoreticalMeanAsk(
            borrower.means,
            condition,
          );
        }
      }
    }
    for (const band of ['low', 'medium', 'high'] as const) {
      const means = conditions.map((condition) => totals[band][condition] / counts[band]);
      for (let index = 0; index < means.length - 1; index += 1) {
        expect(means[index]).toBeGreaterThan(means[index + 1] ?? 0);
      }
    }
  });
});

describe('legacy walk-in seam', () => {
  it('produces exactly the pre-change flat-formula amounts for null borrowers', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const world = createWorld({ seed });
      for (let index = 0; index < 3; index += 1) {
        const scratch = { state: world.prng.state };
        const unit = nextPrng(scratch);
        const expected =
          LOAN_MIN_AMOUNT_PENCE + LOAN_AMOUNT_STEP_PENCE * Math.floor(unit * LEGACY_AMOUNT_STEPS);
        const application = decideLoanApplication(world, null);
        expect(application.requestedAmount).toBe(expected);
        // The default cap (£25,000) never binds on the legacy £1,000–£15,000 range.
        expect(application.amount).toBe(expected);
        expect(application.amount).toBeGreaterThanOrEqual(LOAN_MIN_AMOUNT_PENCE);
        expect(application.amount).toBeLessThanOrEqual(1_500_000);
      }
    }
  });

  // Pure regression pins: the register migration reseated every draw in the
  // walk-in stream (applicants are register residents now, not pool draws), so
  // these values are simply what the seeded stream produces today. Any future
  // change that moves them must explain which draw moved and why.
  it('pins the exact first seed-1 walk-in applications as regression values', () => {
    const world = createWorld({ seed: 1 });
    const pins = [
      {
        requestedAmount: 1_290_000,
        amount: 1_290_000,
        termDays: 28,
        assessment: 'low',
        rateBps: 700,
        result: 'approved',
        reason: null,
      },
      {
        requestedAmount: 970_000,
        amount: 970_000,
        termDays: 56,
        assessment: 'low',
        rateBps: 700,
        result: 'approved',
        reason: null,
      },
      {
        requestedAmount: 830_000,
        amount: 830_000,
        termDays: 84,
        assessment: 'low',
        rateBps: 700,
        result: 'approved',
        reason: null,
      },
    ] as const;
    for (const pin of pins) {
      const application = decideLoanApplication(world, null);
      expect({
        requestedAmount: application.requestedAmount,
        amount: application.amount,
        termDays: application.termDays,
        assessment: application.assessment,
        rateBps: application.rateBps,
        result: application.result,
        reason: application.reason,
      }).toEqual(pin);
    }
  });

  it('treats an unknown borrower id exactly like a null borrower, draws included', () => {
    for (const seed of [1, 7, 42]) {
      const base = createWorld({ seed });
      const nullWorld = structuredClone(base);
      const missingWorld = structuredClone(base);
      const nullApplication = decideLoanApplication(nullWorld, null);
      const missingApplication = decideLoanApplication(missingWorld, 'borrower-not-in-pool');
      expect(missingApplication.requestedAmount).toBe(nullApplication.requestedAmount);
      expect(missingApplication.amount).toBe(nullApplication.amount);
      expect(missingApplication.termDays).toBe(nullApplication.termDays);
      expect(missingApplication.assessment).toBe(nullApplication.assessment);
      expect(missingApplication.rateBps).toBe(nullApplication.rateBps);
      expect(missingApplication.result).toBe(nullApplication.result);
      expect(missingApplication.reason).toBe(nullApplication.reason);
      expect(missingWorld.prng.state).toBe(nullWorld.prng.state);
      expect(missingWorld.creditPrng.state).toBe(nullWorld.creditPrng.state);
    }
  });
});

describe('population asks follow means and economy', () => {
  it('asks stay inside the per-borrower envelope and land on whole steps', () => {
    const world = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    for (const borrower of world.town.residents.slice(0, 60)) {
      const scratch = { state: world.prng.state };
      const unit = nextPrng(scratch);
      const maxPence = Math.min(
        LOAN_MAX_AMOUNT_PENCE,
        Math.max(
          LOAN_MIN_AMOUNT_PENCE,
          Math.round(LOAN_ASK_BASE_MAX_PENCE + LOAN_ASK_MEANS_SPAN_PENCE * borrower.means),
        ),
      );
      const numSteps = Math.floor((maxPence - LOAN_MIN_AMOUNT_PENCE) / LOAN_AMOUNT_STEP_PENCE) + 1;
      const expected = LOAN_MIN_AMOUNT_PENCE + LOAN_AMOUNT_STEP_PENCE * Math.floor(unit * numSteps);
      const application = decideLoanApplication(world, borrower.id);
      expect(application.requestedAmount).toBe(expected);
      expect((application.requestedAmount - LOAN_MIN_AMOUNT_PENCE) % LOAN_AMOUNT_STEP_PENCE).toBe(
        0,
      );
    }
  });

  it('wealthier borrowers ask for more: low-creditworthiness mean ask exceeds high', () => {
    // Creditworthiness correlates with means in the population, so band mean
    // asks separate — the calibration test pins the exact figures; this pins
    // the design ordering.
    const sums: Record<LoanRisk, { ask: number; count: number }> = {
      low: { ask: 0, count: 0 },
      medium: { ask: 0, count: 0 },
      high: { ask: 0, count: 0 },
    };
    for (let seed = 1; seed <= 5; seed += 1) {
      const world = createWorld({ seed });
      for (const borrower of world.town.residents) {
        sums[borrower.creditworthiness].ask += theoreticalMeanAsk(borrower.means, 'steady');
        sums[borrower.creditworthiness].count += 1;
      }
    }
    const lowMean = sums.low.ask / sums.low.count;
    const mediumMean = sums.medium.ask / sums.medium.count;
    const highMean = sums.high.ask / sums.high.count;
    expect(lowMean).toBeGreaterThan(mediumMean);
    expect(mediumMean).toBeGreaterThan(highMean);
  });
});

describe('loan band caps', () => {
  it('starts every band at the £25,000 maximum', () => {
    const world = createWorld({ seed: 1 });
    expect(world.loanBandCapsPence).toEqual({
      low: LOAN_MAX_AMOUNT_PENCE,
      medium: LOAN_MAX_AMOUNT_PENCE,
      high: LOAN_MAX_AMOUNT_PENCE,
    });
  });

  it('offers the smaller of ask and cap without consuming draws', () => {
    const base = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(base, { type: 'loans.set-strictness', strictness: 'loose' });
    const uncapped = structuredClone(base);
    const capped = structuredClone(base);
    send(capped, { type: 'loans.set-band-cap', band: 'low', capPence: 300_000 });
    send(capped, { type: 'loans.set-band-cap', band: 'medium', capPence: 300_000 });
    send(capped, { type: 'loans.set-band-cap', band: 'high', capPence: 300_000 });

    let sawCapped = 0;
    for (const borrower of base.town.residents.slice(0, 80)) {
      const freeApplication = decideLoanApplication(uncapped, borrower.id);
      const cappedApplication = decideLoanApplication(capped, borrower.id);
      // The ask is cap-independent: the cap consumes no draws.
      expect(cappedApplication.requestedAmount).toBe(freeApplication.requestedAmount);
      expect(cappedApplication.termDays).toBe(freeApplication.termDays);
      expect(cappedApplication.assessment).toBe(freeApplication.assessment);
      const expectedOffer = Math.min(freeApplication.requestedAmount, 300_000);
      expect(cappedApplication.amount).toBe(expectedOffer);
      expect(freeApplication.amount).toBe(freeApplication.requestedAmount);
      if (freeApplication.requestedAmount > 300_000) sawCapped += 1;
    }
    expect(sawCapped).toBeGreaterThan(0);
    expect(capped.prng.state).toBe(uncapped.prng.state);
    expect(capped.creditPrng.state).toBe(uncapped.creditPrng.state);
  });

  it('checks reserves against the offered amount, not the ask', () => {
    const base = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(base, { type: 'loans.set-strictness', strictness: 'loose' });

    // Probe the same draw sequence on a throwaway clone to find a borrower
    // whose ask comfortably exceeds one step.
    let borrowerId: string | null = null;
    let ask = 0;
    for (const borrower of base.town.residents) {
      const probe = structuredClone(base);
      const application = decideLoanApplication(probe, borrower.id);
      if (application.requestedAmount >= LOAN_MIN_AMOUNT_PENCE + LOAN_AMOUNT_STEP_PENCE * 5) {
        borrowerId = borrower.id;
        ask = application.requestedAmount;
        break;
      }
    }
    expect(borrowerId).not.toBeNull();
    if (borrowerId === null) return;
    const cap = ask - LOAN_AMOUNT_STEP_PENCE;

    const makeWorld = (withCap: boolean): World => {
      const world = structuredClone(base);
      if (withCap) {
        send(world, { type: 'loans.set-band-cap', band: 'low', capPence: cap });
        send(world, { type: 'loans.set-band-cap', band: 'medium', capPence: cap });
        send(world, { type: 'loans.set-band-cap', band: 'high', capPence: cap });
      }
      // The boundary is exact: an offer of precisely `cap` leaves reserves at
      // the minimum (passes, strict less-than), while the larger ask fails.
      world.loanMinimumReservePence = toMoney(getReservesBalance(world) - cap);
      return world;
    };

    const uncapped = makeWorld(false);
    const uncappedApplication = decideLoanApplication(uncapped, borrowerId);
    expect(uncappedApplication.requestedAmount).toBe(ask);
    expect(uncappedApplication.result).toBe('declined');
    expect(uncappedApplication.reason).toBe('reserves');

    const capped = makeWorld(true);
    const cappedApplication = decideLoanApplication(capped, borrowerId);
    expect(cappedApplication.requestedAmount).toBe(ask);
    expect(cappedApplication.amount).toBe(cap);
    expect(cappedApplication.reason).not.toBe('reserves');
  });

  it('caps the principal that reaches the ledger', () => {
    const world = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    send(world, { type: 'loans.set-band-cap', band: 'low', capPence: 200_000 });
    send(world, { type: 'loans.set-band-cap', band: 'medium', capPence: 200_000 });
    send(world, { type: 'loans.set-band-cap', band: 'high', capPence: 200_000 });
    let approvedCapped = 0;
    for (const borrower of world.town.residents.slice(0, 40)) {
      const application = decideLoanApplication(world, borrower.id);
      if (application.result === 'approved') {
        const loan = world.loans.find((candidate) => candidate.id === application.id);
        expect(loan?.amount).toBe(application.amount);
        expect(application.amount).toBeLessThanOrEqual(200_000);
        if (application.requestedAmount > 200_000) {
          expect(application.amount).toBe(200_000);
          approvedCapped += 1;
        }
      }
    }
    expect(approvedCapped).toBeGreaterThan(0);
  });
});

describe('loans.set-band-cap validation', () => {
  it('rejects invalid caps in order without mutating the world', () => {
    const world = createWorld({ seed: 1 });
    const hashBefore = hashWorld(world);

    expect(
      rejectionReason(world, {
        type: 'loans.set-band-cap',
        band: 'extreme',
        capPence: 500_000,
      } as unknown as Command),
    ).toBe('loan cap band must be low, medium or high');
    expect(
      rejectionReason(world, { type: 'loans.set-band-cap', band: 'low', capPence: 500_000.5 }),
    ).toBe('loan band cap must be an integer number of pence');
    expect(
      rejectionReason(world, { type: 'loans.set-band-cap', band: 'low', capPence: Number.NaN }),
    ).toBe('loan band cap must be an integer number of pence');
    expect(
      rejectionReason(world, { type: 'loans.set-band-cap', band: 'low', capPence: 500_050 }),
    ).toBe('loan band cap must be a multiple of £100');
    expect(
      rejectionReason(world, { type: 'loans.set-band-cap', band: 'low', capPence: 50_000 }),
    ).toBe('loan band cap must be between £1,000.00 and £25,000.00');
    expect(
      rejectionReason(world, { type: 'loans.set-band-cap', band: 'low', capPence: 3_000_000 }),
    ).toBe('loan band cap must be between £1,000.00 and £25,000.00');

    expect(hashWorld(world)).toBe(hashBefore);
    expect(world.loanBandCapsPence).toEqual({
      low: LOAN_MAX_AMOUNT_PENCE,
      medium: LOAN_MAX_AMOUNT_PENCE,
      high: LOAN_MAX_AMOUNT_PENCE,
    });
  });

  it('accepts boundary caps and imposes no ordering rule between bands', () => {
    const world = createWorld({ seed: 1 });
    send(world, { type: 'loans.set-band-cap', band: 'low', capPence: LOAN_MIN_AMOUNT_PENCE });
    expect(world.loanBandCapsPence.low).toBe(LOAN_MIN_AMOUNT_PENCE);
    send(world, { type: 'loans.set-band-cap', band: 'medium', capPence: LOAN_MAX_AMOUNT_PENCE });
    expect(world.loanBandCapsPence.medium).toBe(LOAN_MAX_AMOUNT_PENCE);
    // Low cap above the medium cap is allowed: bands are independent ceilings.
    send(world, { type: 'loans.set-band-cap', band: 'low', capPence: LOAN_MAX_AMOUNT_PENCE });
    send(world, { type: 'loans.set-band-cap', band: 'high', capPence: LOAN_MIN_AMOUNT_PENCE });
    expect(world.loanBandCapsPence.low).toBe(LOAN_MAX_AMOUNT_PENCE);
    expect(world.loanBandCapsPence.high).toBe(LOAN_MIN_AMOUNT_PENCE);
  });

  it('is bank-wide rather than per-branch', () => {
    const world = createWorld({ seed: 1 });
    send(world, { type: 'loans.set-band-cap', band: 'high', capPence: 150_000 });
    expect(world.loanBandCapsPence.high).toBe(150_000);
    expect(world.branches[0]).not.toHaveProperty('loanBandCapsPence');
  });
});

describe('hidden means never leak to the player', () => {
  it('exposes no means field anywhere in the HUD snapshot', () => {
    const controller = new GameController(11);
    controller.setSpeed(0);
    const json = JSON.stringify(controller.getSnapshot());
    expect(json).not.toContain('"means"');
  });
});

describe('determinism, replay and persistence', () => {
  it('replays a command log containing loans.set-band-cap to the same hash', () => {
    const run = (): { world: World; commandLog: CommandLogEntry[] } => {
      const world = createWorld({ seed: 5 });
      const commandLog: CommandLogEntry[] = [];
      const logged = (command: Command): void => {
        commandLog.push({ tick: world.tick, command });
        send(world, command);
      };
      logged({ type: 'loans.set-band-cap', band: 'high', capPence: 200_000 });
      logged({ type: 'loans.set-band-cap', band: 'medium', capPence: 600_000 });
      logged({ type: 'loans.set-strictness', strictness: 'loose' });
      while (world.tick < 300) step(world);
      logged({ type: 'loans.set-band-cap', band: 'low', capPence: 1_000_000 });
      while (world.tick < 600) step(world);
      return { world, commandLog };
    };

    const first = run();
    const second = run();
    const hash = hashWorld(first.world);
    expect(hashWorld(second.world)).toBe(hash);
    const result = replay({ seed: 5 }, first.commandLog, first.world.tick);
    expect(result.hash).toBe(hash);
  });

  it('preserves caps and requested amounts across a save round trip', () => {
    const world = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-band-cap', band: 'high', capPence: 170_000 });
    for (const borrower of world.town.residents.slice(0, 10)) {
      decideLoanApplication(world, borrower.id);
    }
    decideLoanApplication(world, null);

    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(restored.loanBandCapsPence).toEqual(world.loanBandCapsPence);
    expect(restored.loanApplications.length).toBe(world.loanApplications.length);
    for (let index = 0; index < world.loanApplications.length; index += 1) {
      expect(restored.loanApplications[index]?.requestedAmount).toBe(
        world.loanApplications[index]?.requestedAmount,
      );
      expect(restored.loanApplications[index]?.amount).toBe(world.loanApplications[index]?.amount);
    }
  });

  it('rejects saves with missing or out-of-range caps or requested amounts', () => {
    const world = createWorld({ seed: 1, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    decideLoanApplication(world, world.town.residents[0]?.id ?? null);

    const missingCaps = JSON.parse(serialise(world)) as {
      world: Record<string, unknown>;
    };
    delete missingCaps.world['loanBandCapsPence'];
    expect(() => deserialise(JSON.stringify(missingCaps))).toThrow('Invalid save');

    for (const badCap of [0, 90_000, 2_600_000, 150_050, 1.5]) {
      const tampered = JSON.parse(serialise(world)) as {
        world: { loanBandCapsPence: { low: number } };
      };
      tampered.world.loanBandCapsPence.low = badCap;
      expect(() => deserialise(JSON.stringify(tampered))).toThrow('Invalid save');
    }

    const missingRequested = JSON.parse(serialise(world)) as {
      world: { loanApplications: Array<Record<string, unknown>> };
    };
    delete missingRequested.world.loanApplications[0]?.['requestedAmount'];
    expect(() => deserialise(JSON.stringify(missingRequested))).toThrow('Invalid save');

    const badRequested = JSON.parse(serialise(world)) as {
      world: { loanApplications: Array<{ requestedAmount: number }> };
    };
    badRequested.world.loanApplications[0]!.requestedAmount = 12.5;
    expect(() => deserialise(JSON.stringify(badRequested))).toThrow('Invalid save');
  });
});
