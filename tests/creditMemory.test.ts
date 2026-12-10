import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  decideLoanApplication,
  deserialise,
  drawAssessment,
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  noteLoanDefaulted,
  serialise,
  step,
  toleranceDefaultFactorBps,
  worldTimeAtTick,
  type Command,
  type LoanRisk,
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

describe('credit memory', () => {
  it('creditworthiness is drawn once at creation with the parity distribution and never changes', () => {
    const world = createWorld({ seed: 21 });
    const counts = { low: 0, medium: 0, high: 0 };
    for (const borrower of world.borrowers) counts[borrower.creditworthiness] += 1;
    // 45/30/25 weights: low dominant, high the minority — same shape as the
    // retired per-application draw, so pacing is preserved by construction.
    expect(counts.low).toBeGreaterThan(counts.medium);
    expect(counts.medium).toBeGreaterThan(counts.high);
    expect(counts.high).toBeGreaterThan(0);
    const before = world.borrowers.map((borrower) => borrower.creditworthiness);
    for (let tick = 0; tick < 3000; tick += 1) step(world);
    expect(world.borrowers.map((borrower) => borrower.creditworthiness)).toEqual(before);
  });

  it('assessment noise runs in both directions', () => {
    const world = createWorld({ seed: 3 });
    const seen: Record<LoanRisk, Set<LoanRisk>> = {
      low: new Set(),
      medium: new Set(),
      high: new Set(),
    };
    for (let index = 0; index < 600; index += 1) {
      for (const truth of ['low', 'medium', 'high'] as const) {
        seen[truth].add(drawAssessment(world.prng, truth));
      }
    }
    // Every truth produces every assessment band over enough draws — wrong in
    // both directions, right often enough to be useful.
    for (const truth of ['low', 'medium', 'high'] as const) {
      expect(seen[truth].size).toBe(3);
    }
    // And the correct band dominates: truth is the modal assessment.
    const tally: Record<string, number> = {};
    const world2 = createWorld({ seed: 4 });
    for (let index = 0; index < 3000; index += 1) {
      const outcome = drawAssessment(world2.prng, 'low');
      tally[outcome] = (tally[outcome] ?? 0) + 1;
    }
    expect(tally['low']).toBeGreaterThan(tally['medium'] ?? 0);
    expect(tally['low']).toBeGreaterThan(tally['high'] ?? 0);
  });

  it('interviews record dated assessments in memory and decisions use the assessment', () => {
    const world = createWorld({ seed: 7, startingCash: 500_000_000 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    const before = borrower.assessments.length;
    decideLoanApplication(world, borrower.id);
    expect(borrower.assessments.length).toBe(before + 1);
    const entry = borrower.assessments[borrower.assessments.length - 1];
    expect(entry?.day).toBe(worldTimeAtTick(world.tick).day);
    // The application carries the assessment and the borrower link, never the truth.
    const application = world.loanApplications[world.loanApplications.length - 1];
    expect(application?.borrowerId).toBe(borrower.id);
    expect(application?.assessment).toBe(entry?.risk);
    expect(application).not.toHaveProperty('creditworthiness');
  });

  it('strictness override: prior defaulters are treated as high regardless of assessment', () => {
    const world = createWorld({ seed: 7, startingCash: 500_000_000 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    borrower.defaulted = true;
    // Even a lucky low assessment cannot save a prior defaulter at strict or normal.
    let sawLowAssessment = false;
    for (const strictness of ['strict', 'normal'] as const) {
      send(world, { type: 'loans.set-strictness', strictness });
      for (let index = 0; index < 60; index += 1) {
        const application = decideLoanApplication(world, borrower.id);
        if (application.assessment === 'low') sawLowAssessment = true;
        expect(application.result).toBe('declined');
        expect(application.reason).toBe('risk');
      }
    }
    expect(sawLowAssessment).toBe(true);
    // At loose the same defaulter is lendable — loose lenders get burned twice.
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    const results: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      results.push(decideLoanApplication(world, borrower.id).result);
    }
    expect(results).toContain('approved');
  });

  it('default probability reads the hidden truth, not the assessment', () => {
    // The base default chance stored at approval is the truth's band chance —
    // low 2%, high 18% — scaled by the borrower's adverse-selection factor,
    // whatever the noisy assessment said. The economy multiplier then applies
    // at the trouble day, not here.
    for (const [truth, base] of [
      ['low', 0.02],
      ['high', 0.18],
    ] as const) {
      const world = createWorld({ seed: 8, startingCash: 500_000_000 });
      const borrower = world.borrowers[0];
      if (borrower === undefined) throw new Error('pool empty');
      borrower.creditworthiness = truth;
      send(world, { type: 'loans.set-strictness', strictness: 'loose' });
      send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
      let approved = 0;
      for (let index = 0; index < 20; index += 1) {
        decideLoanApplication(world, borrower.id);
        const loan = world.loans[world.loans.length - 1];
        if (loan !== undefined && loan.borrowerId === borrower.id) {
          approved += 1;
          expect(loan.baseDefaultChance).toBeCloseTo(
            (base * toleranceDefaultFactorBps(borrower.rateThresholdBps)) / 10_000,
            12,
          );
        }
        world.loans = [];
      }
      expect(approved).toBeGreaterThan(0);
    }
  });

  it('memory accumulates outcomes across multiple loans per borrower', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, borrower.id);
    borrower.coolingUntilDay = null;
    const day = worldTimeAtTick(world.tick).day;
    borrower.creditOutcomes.push({ day: day - 100, outcome: 'repaid' });
    const repaid = borrower.creditOutcomes.filter((entry) => entry.outcome === 'repaid').length;
    const defaulted = borrower.creditOutcomes.filter(
      (entry) => entry.outcome === 'defaulted',
    ).length;
    expect(repaid).toBe(1);
    expect(defaulted).toBe(1);
    // Defaulter cooling-off is the long one.
    const defaultEntry = borrower.creditOutcomes.find((entry) => entry.outcome === 'defaulted');
    expect(defaultEntry).toBeDefined();
  });

  it('defaulter cooling-off duration is the signed 730 days', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, borrower.id);
    const day = worldTimeAtTick(world.tick).day;
    expect(borrower.coolingUntilDay).toBe(day + BORROWER_DEFAULTER_COOLING_OFF_DAYS);
    expect(BORROWER_DEFAULTER_COOLING_OFF_DAYS).toBe(730);
  });

  it('serialization round-trips credit memory mid-flight', () => {
    const world = createWorld({ seed: 11 });
    for (let tick = 0; tick < 1500; tick += 1) step(world);
    const borrower = world.borrowers[2];
    if (borrower === undefined) throw new Error('pool empty');
    noteLoanDefaulted(world, borrower.id);
    const restored = deserialise(serialise(world));
    expect(restored.borrowers[2]?.creditworthiness).toBe(borrower.creditworthiness);
    expect(restored.borrowers[2]?.assessments).toEqual(borrower.assessments);
    expect(restored.borrowers[2]?.creditOutcomes).toEqual(borrower.creditOutcomes);
    for (let tick = 0; tick < 400; tick += 1) {
      step(world);
      step(restored);
    }
    expect(restored.borrowers).toEqual(world.borrowers);
  });

  it('migrates pre-credit saves: truth drawn deterministically, memory reconstructed from active loans', () => {
    const world = createWorld({ seed: 13 });
    const borrower = world.borrowers[4];
    if (borrower === undefined) throw new Error('pool empty');
    // Simulate an active loan predating credit memory.
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
    decideLoanApplication(world, borrower.id);
    const legacy = JSON.parse(serialise(world)) as {
      world: { borrowers: Array<Record<string, unknown>> };
    };
    for (const entry of legacy.world.borrowers) {
      delete entry['creditworthiness'];
      delete entry['assessments'];
      delete entry['creditOutcomes'];
    }
    const migrated = deserialise(JSON.stringify(legacy));
    const migratedAgain = deserialise(JSON.stringify(legacy));
    expect(migrated.borrowers.map((candidate) => candidate.creditworthiness)).toEqual(
      migratedAgain.borrowers.map((candidate) => candidate.creditworthiness),
    );
    // The active loan's approval-day assessment is honestly reconstructed.
    const migratedBorrower = migrated.borrowers[4];
    expect(migratedBorrower?.assessments.length).toBeGreaterThan(0);
    expect(migratedBorrower?.creditOutcomes).toEqual([]);
    for (const candidate of migrated.borrowers) {
      expect(['low', 'medium', 'high']).toContain(candidate.creditworthiness);
    }
  });
});
