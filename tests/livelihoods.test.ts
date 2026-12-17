import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createLivelihoodPrng,
  createWorld,
  decideLoanApplication,
  deserialise,
  drawLivelihood,
  effectiveCreditworthiness,
  hashWorld,
  LIVELIHOOD_SHOCK_RULES,
  loanNightDefaultChance,
  planMoneyVisits,
  processLivelihoodShocksMidnight,
  serialise,
  step,
  toMoney,
  TOWN_LIVELIHOOD_MIXES,
  worsenBand,
  type Command,
  type Livelihood,
  type World,
} from '@reserve/sim';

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

function dayOf(world: World): number {
  return Math.floor(world.tick / 1440) + 1;
}

describe('livelihoods and the town mix', () => {
  it('draws follow the Ashcombe mix over many people', () => {
    const prng = createLivelihoodPrng(11);
    const counts: Record<string, number> = {};
    for (let index = 0; index < 4000; index += 1) {
      const group = drawLivelihood(prng, TOWN_LIVELIHOOD_MIXES.ashcombe);
      counts[group] = (counts[group] ?? 0) + 1;
    }
    const total = 4000;
    expect((counts['trades-and-works'] ?? 0) / total).toBeGreaterThan(0.41);
    expect((counts['trades-and-works'] ?? 0) / total).toBeLessThan(0.49);
    expect((counts['shops-and-market'] ?? 0) / total).toBeGreaterThan(0.21);
    expect((counts['shops-and-market'] ?? 0) / total).toBeLessThan(0.29);
    expect((counts['public-jobs'] ?? 0) / total).toBeGreaterThan(0.11);
    expect((counts['public-jobs'] ?? 0) / total).toBeLessThan(0.19);
    expect((counts['farming'] ?? 0) / total).toBeGreaterThan(0.11);
    expect((counts['farming'] ?? 0) / total).toBeLessThan(0.19);
  });

  it('the borrower pool mix matches the town mix, and livelihoods are fixed for life', () => {
    const world = createWorld({ seed: 3 });
    const counts: Record<string, number> = {};
    for (const borrower of world.town.residents) {
      counts[borrower.person.livelihood] = (counts[borrower.person.livelihood] ?? 0) + 1;
    }
    const total = world.town.residents.length;
    expect((counts['trades-and-works'] ?? 0) / total).toBeGreaterThan(0.38);
    expect((counts['trades-and-works'] ?? 0) / total).toBeLessThan(0.52);
    const before = world.town.residents.map((borrower) => borrower.person.livelihood);
    for (let tick = 0; tick < 2 * 1440; tick += 1) step(world);
    expect(world.town.residents.map((borrower) => borrower.person.livelihood)).toEqual(before);
  });

  it('creation leaves the legacy and credit draw streams in their pinned states', () => {
    // The register rebuilds creation's draw topology from scratch — there is
    // no cross-version neutrality contract with the invented-pool era any
    // more. What remains worth pinning is regression protection: the exact
    // generator states after creation, so any future reordering of the
    // creation draws (a livelihood draw leaking into the legacy stream, say)
    // fails loudly here.
    const world = createWorld({ seed: 1 });
    expect(world.prng.state).toBe(1105395414);
    expect(world.creditPrng.state).toBe(737141674);
  });
});

describe('shock worsening', () => {
  it('worsens the hit group one band for the window, then returns to normal', () => {
    const shock = { group: 'farming' as const, startDay: 10, lineIndex: 0 };
    const duration = LIVELIHOOD_SHOCK_RULES.shockDurationDays;
    expect(effectiveCreditworthiness('low', 'farming', shock, 10, duration)).toBe('medium');
    expect(effectiveCreditworthiness('medium', 'farming', shock, 20, duration)).toBe('high');
    expect(effectiveCreditworthiness('high', 'farming', shock, 20, duration)).toBe('high');
    expect(effectiveCreditworthiness('low', 'farming', shock, 10 + duration - 1, duration)).toBe(
      'medium',
    );
    expect(effectiveCreditworthiness('low', 'farming', shock, 10 + duration, duration)).toBe('low');
    expect(effectiveCreditworthiness('low', 'public-jobs', shock, 15, duration)).toBe('low');
    expect(effectiveCreditworthiness('low', 'farming', null, 15, duration)).toBe('low');
  });

  it('worsenBand steps low to medium and everything else to high', () => {
    expect(worsenBand('low')).toBe('medium');
    expect(worsenBand('medium')).toBe('high');
    expect(worsenBand('high')).toBe('high');
  });
});

interface SchedulerView {
  livelihoodShocks: World['livelihoodShocks'];
  localEconomy: { condition: 'strong' | 'steady' | 'soft' | 'slump' };
  loans: { id: string; borrowerId: string | null }[];
  town: {
    id: 'ashcombe';
    residents: { id: string; person: { livelihood: Livelihood } }[];
    rival: { loans: { id: string; borrowerId: string }[] };
  };
}

function schedulerView(seed: number): SchedulerView {
  const world = createWorld({ seed });
  return {
    livelihoodShocks: world.livelihoodShocks,
    localEconomy: world.localEconomy,
    loans: [],
    town: { id: 'ashcombe', residents: [], rival: { loans: [] } },
  };
}

describe('rumour and shock scheduling', () => {
  it('a true rumour becomes a shock on its resolve day and the mood tips', () => {
    const view = schedulerView(5);
    view.localEconomy.condition = 'steady';
    view.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 10,
      resolveDay: 15,
      falseAlarm: false,
      lineIndex: 1,
    };
    const events = processLivelihoodShocksMidnight(view, 15);
    expect(view.livelihoodShocks.rumour).toBeNull();
    expect(view.livelihoodShocks.shock).toEqual({ group: 'farming', startDay: 15, lineIndex: 1 });
    expect(events.some((event) => event.type === 'livelihood.shock')).toBe(true);
    expect(view.localEconomy.condition).toBe('soft');
  });

  it('a false rumour comes to nothing and nothing else changes', () => {
    const view = schedulerView(5);
    view.localEconomy.condition = 'strong';
    view.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 10,
      resolveDay: 15,
      falseAlarm: true,
      lineIndex: 1,
    };
    const events = processLivelihoodShocksMidnight(view, 15);
    expect(view.livelihoodShocks.shock).toBeNull();
    expect(events).toEqual([{ type: 'livelihood.rumour-faded', group: 'farming', lineIndex: 1 }]);
    expect(view.localEconomy.condition).toBe('strong');
    expect(view.livelihoodShocks.extraChecks).toHaveLength(0);
  });

  it('tips strong or steady to soft, soft to slump, and leaves slump in slump', () => {
    for (const [before, after] of [
      ['strong', 'soft'],
      ['steady', 'soft'],
      ['soft', 'slump'],
      ['slump', 'slump'],
    ] as const) {
      const view = schedulerView(5);
      view.localEconomy.condition = before;
      view.livelihoodShocks.rumour = {
        group: 'farming',
        startDay: 1,
        resolveDay: 4,
        falseAlarm: false,
        lineIndex: 0,
      };
      processLivelihoodShocksMidnight(view, 4);
      expect(view.localEconomy.condition).toBe(after);
    }
  });

  it('the shock record clears when the window ends', () => {
    const view = schedulerView(5);
    view.livelihoodShocks.shock = { group: 'farming', startDay: 10, lineIndex: 0 };
    processLivelihoodShocksMidnight(view, 10 + LIVELIHOOD_SHOCK_RULES.shockDurationDays - 1);
    expect(view.livelihoodShocks.shock).not.toBeNull();
    processLivelihoodShocksMidnight(view, 10 + LIVELIHOOD_SHOCK_RULES.shockDurationDays);
    expect(view.livelihoodShocks.shock).toBeNull();
  });

  it('schedules one extra check per active group loan inside the window, none outside', () => {
    const view = schedulerView(5);
    view.town.residents = [
      { id: 'borrower-in', person: { livelihood: 'farming' } },
      { id: 'borrower-out', person: { livelihood: 'public-jobs' } },
    ];
    view.loans = [
      { id: 'loan-in', borrowerId: 'borrower-in' },
      { id: 'loan-out', borrowerId: 'borrower-out' },
      { id: 'loan-walkin', borrowerId: null },
    ];
    // The shock hits people, not lenders: a Castlegate borrower in the hit
    // group is exactly as troubled as the bank's own, so the society's book
    // is scheduled by the same per-loan rule.
    view.town.rival.loans = [
      { id: 'rival-loan-in', borrowerId: 'borrower-in' },
      { id: 'rival-loan-out', borrowerId: 'borrower-out' },
    ];
    view.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 10,
      resolveDay: 15,
      falseAlarm: false,
      lineIndex: 0,
    };
    processLivelihoodShocksMidnight(view, 15);
    const checks = view.livelihoodShocks.extraChecks;
    expect(checks).toHaveLength(2);
    for (const loanId of ['loan-in', 'rival-loan-in']) {
      const check = checks.find((candidate) => candidate.loanId === loanId);
      expect(check).toBeDefined();
      expect(check?.day).toBeGreaterThan(15);
      expect(check?.day).toBeLessThanOrEqual(15 + LIVELIHOOD_SHOCK_RULES.extraCheckWindowDays);
      expect(check?.stressValue).toBeGreaterThanOrEqual(0);
      expect(check?.stressValue).toBeLessThan(1);
    }
  });

  it('produces shocks and rumours at the designed rates over many games', () => {
    // One midnight-processing measurement over 400 seeds x 120 days: mean
    // shocks per 120 days about 1, roughly a third of games with none, and
    // about a third of rumours false.
    let gamesWithNoShock = 0;
    let totalShocks = 0;
    let rumours = 0;
    let falseRumours = 0;
    const games = 400;
    for (let seed = 1; seed <= games; seed += 1) {
      const view = schedulerView(seed * 7 + 1);
      let shocks = 0;
      for (let day = 1; day <= 120; day += 1) {
        for (const event of processLivelihoodShocksMidnight(view, day)) {
          if (event.type === 'livelihood.shock') shocks += 1;
          if (event.type === 'livelihood.rumour') rumours += 1;
          if (event.type === 'livelihood.rumour-faded') falseRumours += 1;
        }
      }
      totalShocks += shocks;
      if (shocks === 0) gamesWithNoShock += 1;
    }
    expect(totalShocks / games).toBeGreaterThan(0.7);
    expect(totalShocks / games).toBeLessThan(1.3);
    expect(gamesWithNoShock / games).toBeGreaterThan(0.2);
    expect(gamesWithNoShock / games).toBeLessThan(0.5);
    expect(falseRumours / rumours).toBeGreaterThan(0.24);
    expect(falseRumours / rumours).toBeLessThan(0.44);
  });
});

describe('shock effects on loans and applicants', () => {
  it('new applicants in the hit group are assessed on the worsened truth', () => {
    // Officer accuracy 100 is 90% correct, never perfect — so this is
    // distributional: low-truth applicants in the hit group mostly read
    // medium, where without the shock they would mostly read low.
    const world = lendableWorld();
    forceShockAssuming(world, 'farming');
    let medium = 0;
    let total = 0;
    for (const borrower of world.town.residents.slice(0, 60)) {
      borrower.creditworthiness = 'low';
      borrower.person.livelihood = 'farming';
      borrower.rateThresholdBps = 9999;
      const application = decideLoanApplication(world, borrower.id, 100);
      total += 1;
      if (application.assessment === 'medium') medium += 1;
    }
    expect(medium / total).toBeGreaterThan(0.7);
  });

  it('applicants outside the hit group are assessed on their true band', () => {
    const world = lendableWorld();
    forceShockAssuming(world, 'farming');
    let low = 0;
    let total = 0;
    for (const borrower of world.town.residents.slice(0, 60)) {
      borrower.creditworthiness = 'low';
      borrower.person.livelihood = 'public-jobs';
      borrower.rateThresholdBps = 9999;
      const application = decideLoanApplication(world, borrower.id, 100);
      total += 1;
      if (application.assessment === 'low') low += 1;
    }
    expect(low / total).toBeGreaterThan(0.7);
  });

  it('during a rumour some group applicants are written up a band worse', () => {
    // Statistical: with a perfect officer and low truth, every assessment
    // would be low without the rumour; caution moves roughly the designed
    // share to medium. Uses many fresh borrowers so each application is a
    // clean draw.
    const world = lendableWorld(21);
    world.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 1,
      resolveDay: 999,
      falseAlarm: false,
      lineIndex: 0,
    };
    let worsened = 0;
    let total = 0;
    for (const borrower of world.town.residents.slice(0, 80)) {
      borrower.creditworthiness = 'low';
      borrower.person.livelihood = 'farming';
      borrower.rateThresholdBps = 9999;
      const application = decideLoanApplication(world, borrower.id, 100);
      total += 1;
      if (application.assessment === 'medium') worsened += 1;
    }
    expect(worsened / total).toBeGreaterThan(0.15);
    expect(worsened / total).toBeLessThan(0.5);
  });

  it('the rumour does not touch applicants from other groups', () => {
    const world = lendableWorld(21);
    world.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 1,
      resolveDay: 999,
      falseAlarm: false,
      lineIndex: 0,
    };
    let low = 0;
    let total = 0;
    for (const borrower of world.town.residents.slice(0, 60)) {
      borrower.creditworthiness = 'low';
      borrower.person.livelihood = 'public-jobs';
      borrower.rateThresholdBps = 9999;
      const application = decideLoanApplication(world, borrower.id, 100);
      total += 1;
      if (application.assessment === 'low') low += 1;
    }
    // Untouched by the rumour: the same distribution as any other day —
    // accuracy 100 reads low truth correctly 90% of the time.
    expect(low / total).toBeGreaterThan(0.7);
  });

  it('an active group loan defaults on its extra check day when the stress hits', () => {
    const world = lendableWorld();
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    borrower.creditworthiness = 'low';
    borrower.person.livelihood = 'farming';
    borrower.rateThresholdBps = 9999;
    const application = decideLoanApplication(world, borrower.id, 100);
    expect(application.result).toBe('approved');
    const loan = world.loans[world.loans.length - 1];
    if (loan === undefined) throw new Error('no loan');
    // Never defaults on its normal trouble day; the extra check is lethal.
    loan.stressValue = 0.999999;
    const day = dayOf(world);
    world.livelihoodShocks.extraChecks = [{ loanId: loan.id, day: day + 1, stressValue: 0 }];
    const outstandingBefore = loan.outstanding;
    // Step two midnights: the check day arrives and the loan is written off.
    for (let tick = 0; tick < 2 * 1440; tick += 1) step(world);
    expect(world.loans.find((candidate) => candidate.id === loan.id)).toBeUndefined();
    expect(world.pendingRecoveries.some((recovery) => recovery.loanId === loan.id)).toBe(true);
    expect(outstandingBefore).toBeGreaterThan(0);
    // The check is one-shot: it leaves the state once processed.
    expect(world.livelihoodShocks.extraChecks.some((check) => check.loanId === loan.id)).toBe(
      false,
    );
  });

  it('a low-risk loan outside the hit group is untouched by the same check machinery', () => {
    const world = lendableWorld();
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    borrower.creditworthiness = 'low';
    borrower.person.livelihood = 'public-jobs';
    borrower.rateThresholdBps = 9999;
    decideLoanApplication(world, borrower.id, 100);
    const loan = world.loans[world.loans.length - 1];
    if (loan === undefined) throw new Error('no loan');
    loan.stressValue = 0.999999;
    // No check is ever scheduled for a loan outside the group.
    expect(world.livelihoodShocks.extraChecks).toHaveLength(0);
    for (let tick = 0; tick < 2 * 1440; tick += 1) step(world);
    expect(world.loans.find((candidate) => candidate.id === loan.id)).toBeDefined();
  });
});

function forceShockAssuming(world: World, group: Livelihood): void {
  world.livelihoodShocks.shock = { group, startDay: 1, lineIndex: 0 };
}

describe('lifelong-high borrowers under a shock', () => {
  it('stay high but their nightly default chance is raised by the multiplier', () => {
    const world = lendableWorld();
    const borrower = world.town.residents[0];
    if (borrower === undefined) throw new Error('pool empty');
    borrower.creditworthiness = 'high';
    borrower.person.livelihood = 'farming';
    borrower.rateThresholdBps = 9999;
    decideLoanApplication(world, borrower.id, 100);
    const loan = world.loans[world.loans.length - 1];
    if (loan === undefined) throw new Error('no loan');
    const day = dayOf(world);
    const calm = loanNightDefaultChance(loan, world, day);
    expect(calm).toBeCloseTo(loan.baseDefaultChance, 10);
    forceShockAssuming(world, 'farming');
    const pressured = loanNightDefaultChance(loan, world, day);
    expect(pressured).toBeCloseTo(
      loan.baseDefaultChance * LIVELIHOOD_SHOCK_RULES.highBandDefaultMultiplier,
      10,
    );
    // After the window the multiplier lifts even though the shock record is
    // still present — coverage is date-driven.
    const after = loanNightDefaultChance(loan, world, 1 + LIVELIHOOD_SHOCK_RULES.shockDurationDays);
    expect(after).toBeCloseTo(loan.baseDefaultChance, 10);
  });
});

describe('savers under pressure', () => {
  it('hit-group savers make more and larger big withdrawals for the window', () => {
    // Same seeds, same savers: count the big-withdrawal visits the midnight
    // money plan makes with and without the shock in force.
    const run = (pressured: boolean): { visits: number; totalPence: number } => {
      const world = createWorld({ seed: 9, startingCash: 500_000_000 });
      if (pressured) {
        world.livelihoodShocks.shock = { group: 'farming', startDay: 1, lineIndex: 0 };
      }
      let visits = 0;
      let totalPence = 0;
      const savers = world.town.residents
        .filter((resident) => resident.person.livelihood === 'farming')
        .slice(0, 60);
      expect(savers.length).toBe(60);
      for (const resident of savers) {
        world.savingsAccounts.push({
          id: `account-${resident.id}`,
          product: 'savings',
          openedDay: 1,
          residentId: resident.id,
          person: { ...resident.person },
          mood: 70,
          balance: toMoney(100_000),
          interestRemainder: 0,
          cashPaidTodayPence: 0,
          leaving: false,
          lastPartMoveDay: null,
        });
      }
      for (let day = 1; day <= 28; day += 1) {
        world.tick = (day - 1) * 1440;
        for (const visit of planMoneyVisits(world, () => 10 * 60)) {
          if (visit.kind === 'savings-withdrawal') {
            visits += 1;
            totalPence += visit.amountPence ?? 0;
          }
        }
      }
      return { visits, totalPence };
    };
    const calm = run(false);
    const pressured = run(true);
    expect(pressured.visits).toBeGreaterThan(calm.visits * 2);
    expect(pressured.totalPence / pressured.visits).toBeGreaterThan(calm.totalPence / calm.visits);
  });

  it('other-group savers are unaffected by the same shock', () => {
    const plan = (pressured: boolean): string => {
      const world = createWorld({ seed: 9, startingCash: 500_000_000 });
      if (pressured) {
        world.livelihoodShocks.shock = { group: 'farming', startDay: 1, lineIndex: 0 };
      }
      const savers = world.town.residents
        .filter((resident) => resident.person.livelihood === 'public-jobs')
        .slice(0, 30);
      expect(savers.length).toBe(30);
      for (const resident of savers) {
        world.savingsAccounts.push({
          id: `account-${resident.id}`,
          product: 'savings',
          openedDay: 1,
          residentId: resident.id,
          person: { ...resident.person },
          mood: 70,
          balance: toMoney(100_000),
          interestRemainder: 0,
          cashPaidTodayPence: 0,
          leaving: false,
          lastPartMoveDay: null,
        });
      }
      const parts: string[] = [];
      for (let day = 1; day <= 28; day += 1) {
        world.tick = (day - 1) * 1440;
        for (const visit of planMoneyVisits(world, () => 10 * 60)) {
          parts.push(`${visit.kind}:${visit.accountId}:${visit.amountPence}`);
        }
      }
      return parts.join('|');
    };
    // Farming is hit; public jobs are not — their plans are identical.
    expect(plan(true)).toBe(plan(false));
    expect(plan(false).length).toBeGreaterThan(0);
  });
});

describe('livelihood saves', () => {
  it('round-trips the shock state byte-identically', () => {
    const world = createWorld({ seed: 12 });
    world.livelihoodShocks.rumour = {
      group: 'shops-and-market',
      startDay: 3,
      resolveDay: 8,
      falseAlarm: false,
      lineIndex: 1,
    };
    world.livelihoodShocks.extraChecks = [{ loanId: 'loan-4', day: 12, stressValue: 0.25 }];
    for (let tick = 0; tick < 100; tick += 1) step(world);
    const text = serialise(world);
    const loaded = deserialise(text);
    expect(serialise(loaded)).toBe(text);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  });

  it('rejects a save carrying a rumour and a shock at once', () => {
    const world = createWorld({ seed: 12 });
    world.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 3,
      resolveDay: 8,
      falseAlarm: false,
      lineIndex: 0,
    };
    const save = JSON.parse(serialise(world)) as {
      world: { livelihoodShocks: Record<string, unknown> };
    };
    save.world.livelihoodShocks['shock'] = { group: 'farming', startDay: 9, lineIndex: 0 };
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });

  it('rejects a save with a rumour lead outside 3-7 days', () => {
    const world = createWorld({ seed: 12 });
    world.livelihoodShocks.rumour = {
      group: 'farming',
      startDay: 3,
      resolveDay: 8,
      falseAlarm: false,
      lineIndex: 0,
    };
    const save = JSON.parse(serialise(world)) as {
      world: { livelihoodShocks: { rumour: { resolveDay: number } | null } };
    };
    if (save.world.livelihoodShocks.rumour !== null) {
      save.world.livelihoodShocks.rumour.resolveDay = 30;
    }
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });

  it('rejects a save with an unknown livelihood on a person', () => {
    const world = createWorld({ seed: 12 });
    const save = JSON.parse(serialise(world)) as {
      world: { town: { residents: { person: { livelihood: string } }[] } };
    };
    const resident = save.world.town.residents[0];
    if (resident === undefined) throw new Error('register empty');
    resident.person.livelihood = 'astronaut';
    expect(() => deserialise(JSON.stringify(save))).toThrow();
  });
});
