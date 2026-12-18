import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  decideLoanApplication,
  deserialise,
  drawAssessment,
  hashWorld,
  BORROWER_DEFAULTER_COOLING_OFF_DAYS,
  BORROWER_HIGH_RISK_MEMORY_DAYS,
  noteLoanDefaulted,
  serialise,
  step,
  toleranceDefaultFactorBps,
  worldTimeAtTick,
  type Command,
  type CreditAssessment,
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

/**
 * One isolated interview: the borrower keeps exactly the assessments the test
 * seeded. The application still records its own assessment during the decision
 * — the memory the decision sees is the seeded records plus today's honest
 * read — but the loop's own noise is rolled back afterwards, so repetition
 * cannot seed memory the test did not mean to create.
 */
function isolatedApplication(
  world: World,
  borrower: { id: string; assessments: CreditAssessment[] },
) {
  const seeded = borrower.assessments.map((entry) => ({ ...entry }));
  const application = decideLoanApplication(world, borrower.id);
  borrower.assessments.splice(0, borrower.assessments.length, ...seeded);
  return application;
}

describe('credit memory', () => {
  it('creditworthiness is drawn once at creation with the parity distribution and never changes', () => {
    const world = createWorld({ seed: 21 });
    const counts = { low: 0, medium: 0, high: 0 };
    for (const borrower of world.town.residents) counts[borrower.creditworthiness] += 1;
    // 45/30/25 weights: low dominant, high the minority — same shape as the
    // retired per-application draw, so pacing is preserved by construction.
    expect(counts.low).toBeGreaterThan(counts.medium);
    expect(counts.medium).toBeGreaterThan(counts.high);
    expect(counts.high).toBeGreaterThan(0);
    const before = new Map(
      world.town.residents.map((borrower) => [borrower.id, borrower.creditworthiness]),
    );
    for (let tick = 0; tick < 3000; tick += 1) step(world);
    // Newcomers arrive over 3,000 ticks, so compare the founding residents by
    // id rather than the array — the invariant is that nobody's truth moves.
    for (const resident of world.town.residents) {
      const original = before.get(resident.id);
      if (original !== undefined) expect(resident.creditworthiness).toBe(original);
    }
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
    const borrower = world.town.residents[0];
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
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    borrower.creditOutcomes.push({
      day: worldTimeAtTick(world.tick).day,
      outcome: 'defaulted',
      lender: 'you',
    });
    // Even a lucky low assessment cannot save a prior defaulter at strict or
    // normal. Keep each interview isolated: otherwise the first high read seeds
    // the separate 90-day memory rule and this test can pass even when the
    // defaulter override is broken.
    let sawLowAssessment = false;
    for (const strictness of ['strict', 'normal'] as const) {
      send(world, { type: 'loans.set-strictness', strictness });
      for (let index = 0; index < 60; index += 1) {
        const application = isolatedApplication(world, borrower);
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
      const borrower = world.town.residents[0];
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
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, borrower.id);
    borrower.coolingUntilDay = null;
    const day = worldTimeAtTick(world.tick).day;
    borrower.creditOutcomes.push({ day: day - 100, outcome: 'repaid', lender: 'you' });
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
    const borrower = world.town.residents[0];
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
    const borrower = world.town.residents[2];
    if (borrower === undefined) throw new Error('pool empty');
    noteLoanDefaulted(world, borrower.id);
    const restored = deserialise(serialise(world));
    expect(restored.town.residents[2]?.creditworthiness).toBe(borrower.creditworthiness);
    expect(restored.town.residents[2]?.assessments).toEqual(borrower.assessments);
    expect(restored.town.residents[2]?.creditOutcomes).toEqual(borrower.creditOutcomes);
    for (let tick = 0; tick < 400; tick += 1) {
      step(world);
      step(restored);
    }
    expect(restored.town.residents).toEqual(world.town.residents);
  });

  it('pre-register saves are rejected at the version check: there is no conversion', () => {
    const world = createWorld({ seed: 13 });
    const saved = JSON.parse(serialise(world)) as { version: number; world: unknown };
    saved.version = 47;
    expect(() => deserialise(JSON.stringify(saved))).toThrow(/unsupported save version/);
  });
});

describe('underwriting memory', () => {
  function lendableWorld(seed: number, strictness: 'strict' | 'normal' | 'loose') {
    const world = createWorld({ seed, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness });
    // Take every other gate off the table: reserves never bind and the floor
    // rate is below every possible rate threshold, so nothing is declined on
    // reserves or terms — only strictness decides.
    send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    return world;
  }

  function firstBorrower(world: World) {
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    return borrower;
  }

  function retireLoans(world: World) {
    // Retire each loan so the same borrower can borrow again immediately;
    // repayment memory is irrelevant to what is being measured here.
    world.loans.splice(0, world.loans.length);
  }

  it('a borrower rated high within 90 days, read as medium today, is declined under normal and strict but approved under loose', () => {
    for (const strictness of ['normal', 'strict'] as const) {
      const world = lendableWorld(7, strictness);
      const borrower = firstBorrower(world);
      const day = worldTimeAtTick(world.tick).day;
      borrower.assessments.push({ day: day - 10, risk: 'high', lender: 'you' });
      let sawMediumToday = false;
      for (let index = 0; index < 80; index += 1) {
        const application = decideLoanApplication(world, borrower.id);
        // The memory binds whatever the interview says — even a low read.
        expect(application.result).toBe('declined');
        expect(application.reason).toBe('risk');
        if (application.assessment === 'medium') sawMediumToday = true;
      }
      // The discriminating case actually happened: a medium read is one the
      // interview alone would not decline under normal.
      expect(sawMediumToday).toBe(true);
    }

    const looseWorld = lendableWorld(7, 'loose');
    const looseBorrower = firstBorrower(looseWorld);
    const looseDay = worldTimeAtTick(looseWorld.tick).day;
    looseBorrower.assessments.push({ day: looseDay - 10, risk: 'high', lender: 'you' });
    let looseSawMediumApproval = false;
    for (let index = 0; index < 40; index += 1) {
      const application = decideLoanApplication(looseWorld, looseBorrower.id);
      // Loose never consults the memory: nothing is declined on risk, and
      // with the other gates lifted everything is approved.
      expect(application.result).toBe('approved');
      if (application.assessment === 'medium') looseSawMediumApproval = true;
      retireLoans(looseWorld);
    }
    expect(looseSawMediumApproval).toBe(true);
  });

  it("91 days after the high rating the borrower is judged on today's interview again", () => {
    const world = lendableWorld(9, 'normal');
    const borrower = firstBorrower(world);
    borrower.assessments.push({ day: 1, risk: 'high', lender: 'you' });
    // Day 1 + 91 = day 92: the rating is 91 days old, one beyond the window.
    world.tick = (92 - 1) * 1440;
    expect(worldTimeAtTick(world.tick).day).toBe(92);
    expect(92 - 1).toBe(BORROWER_HIGH_RISK_MEMORY_DAYS + 1);
    let sawMediumApproval = false;
    let sawHighDecline = false;
    for (let index = 0; index < 120 && !(sawMediumApproval && sawHighDecline); index += 1) {
      const application = isolatedApplication(world, borrower);
      if (application.assessment === 'medium') {
        sawMediumApproval = true;
        expect(application.result).toBe('approved');
      }
      if (application.assessment === 'high') {
        sawHighDecline = true;
        expect(application.result).toBe('declined');
        expect(application.reason).toBe('risk');
      }
      // Retire approvals so one borrower can apply again.
      if (application.result === 'approved') retireLoans(world);
    }
    // Both directions of "judged on today's interview" really happened.
    expect(sawMediumApproval).toBe(true);
    expect(sawHighDecline).toBe(true);
  });

  it('a high rating older than 90 days with a medium since does not hold the borrower back', () => {
    const world = lendableWorld(10, 'normal');
    const borrower = firstBorrower(world);
    borrower.assessments.push({ day: 1, risk: 'high', lender: 'you' });
    borrower.assessments.push({ day: 95, risk: 'medium', lender: 'you' });
    world.tick = (101 - 1) * 1440;
    expect(worldTimeAtTick(world.tick).day).toBe(101);
    // The high is 100 days old — outside the window. Memory is not "ever
    // rated high": a medium read today is approved.
    let sawMediumApproval = false;
    for (let index = 0; index < 80 && !sawMediumApproval; index += 1) {
      const application = isolatedApplication(world, borrower);
      if (application.assessment === 'medium') {
        sawMediumApproval = true;
        expect(application.result).toBe('approved');
      }
    }
    expect(sawMediumApproval).toBe(true);
  });

  it('the memory rule never reads the hidden truth: same records, different truth, same decisions', () => {
    const world = lendableWorld(12, 'normal');
    const lowTruth = world.town.residents[0];
    const highTruth = world.town.residents[1];
    const controlNoMemory = world.town.residents[2];
    if (lowTruth === undefined || highTruth === undefined || controlNoMemory === undefined) {
      throw new Error('pool empty');
    }
    lowTruth.creditworthiness = 'low';
    highTruth.creditworthiness = 'high';
    controlNoMemory.creditworthiness = 'high';
    const day = worldTimeAtTick(world.tick).day;
    for (const borrower of [lowTruth, highTruth]) {
      borrower.assessments.push({ day: day - 30, risk: 'high', lender: 'you' });
      borrower.assessments.push({ day: day - 5, risk: 'medium', lender: 'you' });
    }
    const decisionsOf = (borrower: typeof lowTruth): string[] => {
      const results: string[] = [];
      for (let index = 0; index < 30; index += 1) {
        const application = decideLoanApplication(world, borrower.id);
        results.push(`${application.result}:${application.reason ?? 'none'}`);
        if (application.result === 'approved') retireLoans(world);
      }
      return results;
    };
    const lowDecisions = decisionsOf(lowTruth);
    const highDecisions = decisionsOf(highTruth);
    // Memory binds identically: every application declined on risk, whatever
    // the hidden truth underneath.
    expect(lowDecisions).toEqual(highDecisions);
    expect(lowDecisions.every((decision) => decision === 'declined:risk')).toBe(true);
    // Positive control: the setup really can approve — the same truly
    // high-risk borrower with no memory gets through sometimes, the leakage
    // the rule exists to close.
    let controlApproved = false;
    for (let index = 0; index < 60 && !controlApproved; index += 1) {
      // Isolated: without this the control's own first high read would seed
      // memory and lock it out of approval for the rest of the loop — the
      // rule working as intended, but not what the control measures.
      const application = isolatedApplication(world, controlNoMemory);
      if (application.result === 'approved') {
        controlApproved = true;
        retireLoans(world);
      }
    }
    expect(controlApproved).toBe(true);
  });

  it('loose play reproduces the captured loose-path sequence and world hash', () => {
    // Loose never consults the memory. The embedded reference is a
    // post-register capture of exactly this path: a regression pin for
    // interviews, decisions and world state, not a surviving pre-rule comparison.
    const world = createWorld({ seed: 17, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    const borrower = firstBorrower(world);
    const record: string[] = [];
    for (let index = 0; index < 40; index += 1) {
      const application = decideLoanApplication(world, borrower.id);
      record.push(
        `${application.assessment}:${application.result}:${application.amount}:${application.rateBps}`,
      );
      retireLoans(world);
    }
    // Unconditional occurrence check: high interviews really happened, so a
    // broken gate that applied memory to Loose would genuinely diverge.
    expect(record.some((entry) => entry.startsWith('high:'))).toBe(true);
    expect(record).toEqual(LOOSE_PATH_REFERENCE.record);
    expect(record).toEqual(LOOSE_PATH_REFERENCE.record);
    expect(hashWorld(world)).toBe(LOOSE_PATH_REFERENCE.hash);
  });
});

// Re-captured on the Castlegate-lends code with exactly the scenario above,
// then once more at the feature's final tuning. The record is unchanged both
// times — verified entry-by-entry — because this direct path makes no rival
// draws; the hash moves only because rival state, including the society's
// normal rates in town data, is part of the hashed world. The pin still
// moves if a future change adds a draw here.
// Resident-money milestone: re-captured again with exactly this scenario.
// The record is unchanged once more — the path still makes no draws the
// money machinery could perturb — but the hash moves genuinely this time:
// the world carries the new moneyFlows state, and the midnight money
// movement itself reseats the scenario days around the pinned path.
// Auto-cash milestone: re-captured again with exactly this scenario. The
// record is unchanged once more and the world never steps in it (tick 0 at
// capture), so no behaviour can diverge; stripping the new auto flags and
// restoring the pre-change defaults (rule off at 0/0, notices off at £20)
// reproduces the previous hash exactly — the movement is shape and initial
// values only.
const LOOSE_PATH_REFERENCE = {
  record: [
    'low:approved:1300000:100',
    'low:approved:340000:100',
    'low:approved:1010000:100',
    'low:approved:940000:100',
    'low:approved:1030000:100',
    'low:approved:840000:100',
    'low:approved:910000:100',
    'low:approved:930000:100',
    'low:approved:1640000:100',
    'low:approved:1400000:100',
    'low:approved:1900000:100',
    'low:approved:2060000:100',
    'low:approved:690000:100',
    'low:approved:1290000:100',
    'low:approved:980000:100',
    'high:approved:1710000:100',
    'high:approved:280000:100',
    'medium:approved:590000:100',
    'low:approved:1930000:100',
    'low:approved:1380000:100',
    'medium:approved:2160000:100',
    'medium:approved:930000:100',
    'medium:approved:750000:100',
    'medium:approved:1030000:100',
    'medium:approved:430000:100',
    'medium:approved:1850000:100',
    'low:approved:440000:100',
    'medium:approved:620000:100',
    'medium:approved:2240000:100',
    'low:approved:1410000:100',
    'low:approved:1020000:100',
    'low:approved:630000:100',
    'medium:approved:1300000:100',
    'low:approved:2380000:100',
    'low:approved:850000:100',
    'medium:approved:1580000:100',
    'low:approved:1090000:100',
    'low:approved:1150000:100',
    'low:approved:2290000:100',
    'medium:approved:1910000:100',
  ],
  hash: '6b6c94b7451ee618',
};
