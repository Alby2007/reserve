import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  worldTimeAtTick,
  BORROWER_POOL_SIZE,
  countInMarketBorrowers,
  createWorld,
  deserialise,
  getInMarketBorrowers,
  hashWorld,
  isBorrowerInMarket,
  noteLoanDefaulted,
  noteLoanRepaid,
  repaymentCoolingOffDays,
  postTransaction,
  serialise,
  toMoney,
  ACCOUNT_IDS,
  step,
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

function loanedIds(world: World): Set<string> {
  const ids = new Set<string>();
  for (const loan of world.loans) {
    if (loan.borrowerId !== null) ids.add(loan.borrowerId);
  }
  return ids;
}

describe('borrower population', () => {
  it('seeds a deterministic pool at world creation', () => {
    const first = createWorld({ seed: 42 });
    const second = createWorld({ seed: 42 });
    const third = createWorld({ seed: 43 });
    expect(first.borrowers).toHaveLength(BORROWER_POOL_SIZE);
    expect(first.borrowers).toEqual(second.borrowers);
    expect(first.borrowers).not.toEqual(third.borrowers);
    expect(first.nextBorrowerNumber).toBe(BORROWER_POOL_SIZE + 1);
    for (const borrower of first.borrowers) {
      expect(borrower.coolingUntilDay).toBeNull();
      expect(borrower.defaulted).toBe(false);
      expect(borrower.person.name.length).toBeGreaterThan(0);
    }
  });

  it('threshold distribution is triangular-centred on the rival rate with spread to the tails', () => {
    const world = createWorld({ seed: 1 });
    const thresholds = world.borrowers.map((borrower) => borrower.rateThresholdBps);
    const below = thresholds.filter((threshold) => threshold < 700).length;
    const above = thresholds.filter((threshold) => threshold >= 700).length;
    // Symmetric triangular: roughly half each side of 700, all within [550, 850].
    expect(Math.abs(below - above)).toBeLessThan(BORROWER_POOL_SIZE / 5);
    for (const threshold of thresholds) {
      expect(threshold).toBeGreaterThanOrEqual(550);
      expect(threshold).toBeLessThanOrEqual(850);
    }
    // Density falls toward the tails: the middle 100bps band holds more of the
    // pool than either outer 100bps band.
    const middle = thresholds.filter((threshold) => threshold >= 650 && threshold < 750).length;
    const lowerTail = thresholds.filter((threshold) => threshold >= 550 && threshold < 650).length;
    const upperTail = thresholds.filter((threshold) => threshold >= 750 && threshold <= 850).length;
    expect(middle).toBeGreaterThan(lowerTail);
    expect(middle).toBeGreaterThan(upperTail);
  });

  it('threshold semantics: in-market iff rate at or below threshold, with lifecycle exclusions', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.borrowers.find(
      (candidate) => candidate.creditworthiness === 'low' && candidate.rateThresholdBps >= 700,
    );
    expect(borrower).toBeDefined();
    if (borrower === undefined) return;
    const ids = loanedIds(world);

    world.loanRatesBps.low = borrower.rateThresholdBps;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(true);
    world.loanRatesBps.low = borrower.rateThresholdBps + 25;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(false);
    world.loanRatesBps.low = borrower.rateThresholdBps;

    // Credit-memory amendment: the defaulted flag itself no longer excludes —
    // market re-entry is governed purely by the (long) cooling-off.
    borrower.defaulted = true;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(true);
    borrower.defaulted = false;

    borrower.coolingUntilDay = 10;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(false);
    borrower.coolingUntilDay = null;

    ids.add(borrower.id);
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(false);
  });

  it('repayment cools the borrower off for the signed duration, then they return', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    // Midnight of day 1: step until the first midnight processing passes.
    while (world.tick <= 960) step(world);
    noteLoanRepaid(world, borrower.id);
    const day = worldTimeAtTick(world.tick).day;
    expect(borrower.coolingUntilDay).toBe(
      day + repaymentCoolingOffDays(borrower.person.personality, 1, world.localEconomy.condition),
    );
    const ids = loanedIds(world);
    world.loanRatesBps.low = 100;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(false);
    borrower.coolingUntilDay = day;
    expect(isBorrowerInMarket(world, borrower, ids)).toBe(true);
  });

  it('default is a long absence, not an exit: cooling-off governs re-entry', () => {
    const world = createWorld({ seed: 5 });
    const borrower = world.borrowers[0];
    if (borrower === undefined) throw new Error('pool empty');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, borrower.id);
    world.loanRatesBps.low = 100;
    // Inside the long cooling-off: out of the market, memory flag set.
    expect(isBorrowerInMarket(world, borrower, loanedIds(world))).toBe(false);
    expect(borrower.defaulted).toBe(true);
    expect(borrower.creditOutcomes.some((entry) => entry.outcome === 'defaulted')).toBe(true);
    // Once the cooling-off elapses the defaulter returns — the flag is memory, not exile.
    borrower.coolingUntilDay = null;
    expect(isBorrowerInMarket(world, borrower, loanedIds(world))).toBe(true);
  });

  it('serialization round-trips the population mid-flight', () => {
    const world = createWorld({ seed: 11 });
    for (let tick = 0; tick < 2000; tick += 1) step(world);
    const borrower = world.borrowers[3];
    if (borrower === undefined) throw new Error('pool empty');
    noteLoanRepaid(world, borrower.id);
    noteLoanDefaulted(world, world.borrowers[4]?.id ?? '');
    const restored = deserialise(serialise(world));
    expect(restored.borrowers).toEqual(world.borrowers);
    expect(restored.nextBorrowerNumber).toBe(world.nextBorrowerNumber);
    // Continuing from the restored world is bit-identical to the original.
    for (let tick = 0; tick < 500; tick += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('migrates pre-population saves by drawing the pool deterministically at load', () => {
    const world = createWorld({ seed: 13 });
    for (let tick = 0; tick < 500; tick += 1) step(world);
    const legacy = JSON.parse(serialise(world)) as { world: Record<string, unknown> };
    delete legacy.world['borrowers'];
    delete legacy.world['nextBorrowerNumber'];
    const migrated = deserialise(JSON.stringify(legacy));
    expect(migrated.borrowers).toHaveLength(BORROWER_POOL_SIZE);
    expect(migrated.nextBorrowerNumber).toBe(BORROWER_POOL_SIZE + 1);
    // The migration really fired: the loaded pool is freshly drawn, not the original's.
    expect(migrated.borrowers).not.toEqual(world.borrowers);
    // Same legacy save migrates identically every time.
    const migratedAgain = deserialise(JSON.stringify(legacy));
    expect(migratedAgain.borrowers).toEqual(migrated.borrowers);
    for (const borrower of migrated.borrowers) {
      expect(borrower.coolingUntilDay).toBeNull();
      expect(borrower.defaulted).toBe(false);
    }
  });

  it('migrates legacy loans and customers to null borrower ids', () => {
    const world = createWorld({ seed: 13 });
    postTransaction(world.ledger, world.tick, 'Loan approved loan-1', [
      { accountId: ACCOUNT_IDS.loans, amount: toMoney(100_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-100_000) },
    ]);
    world.loans.push({
      id: 'loan-1',
      amount: 100_000 as World['loans'][number]['amount'],
      outstanding: 100_000 as World['loans'][number]['amount'],
      rateBps: 700,
      termDays: 28,
      assessment: 'low',
      pricingBand: 'low',
      approvedDay: 1,
      interestRemainder: 0,
      stressValue: 0.99,
      troubleDayOfTerm: 28,
      baseDefaultChance: 0.02,
      recoveryMeans: 0.5,
      recoveryNoise: 0.5,
      recoveryDelayDays: 7,
      daysElapsed: 0,
      principalRepaid: 0 as World['loans'][number]['principalRepaid'],
      borrowerId: 'borrower-1',
    });
    world.nextLoanNumber = 2;
    const legacy = JSON.parse(serialise(world)) as {
      world: { loans: Array<Record<string, unknown>> };
    };
    for (const loan of legacy.world.loans) delete loan['borrowerId'];
    const migrated = deserialise(JSON.stringify(legacy));
    expect(migrated.loans[0]?.borrowerId).toBeNull();
  });

  it('null-borrower legacy loans repay without population bookkeeping', () => {
    const world = createWorld({ seed: 13 });
    const before = world.borrowers.map((borrower) => ({ ...borrower }));
    noteLoanRepaid(world, null);
    noteLoanDefaulted(world, null);
    expect(world.borrowers.map((borrower) => ({ ...borrower }))).toEqual(before);
  });

  it('activation is population-driven: in-market borrowers spawn loan visits', () => {
    const world = createWorld({ seed: 7, startingCash: 30_000_000 });
    send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
    send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
    send(world, { type: 'build.foundation', x: 11, y: 1, width: 8, height: 5 });
    send(world, { type: 'build.door', x: 3, y: 7 });
    send(world, { type: 'build.vault-door', x: 7, y: 3 });
    send(world, { type: 'build.door', x: 12, y: 5 });
    send(world, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'chair', x: 4, y: 3, facing: 'east' });
    send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'desk', x: 13, y: 3, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 2, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'chair', x: 13, y: 4, facing: 'north' });
    send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 3, facing: 'north' });
    send(world, { type: 'room.assign', x: 3, y: 3, roomType: 'banking-hall' });
    send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
    send(world, { type: 'room.assign', x: 13, y: 3, roomType: 'office' });
    send(world, { type: 'staff.hire', role: 'teller' });
    send(world, { type: 'staff.hire', role: 'loan-officer' });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'branch.open' });

    // Cutting the rate to the floor puts nearly the whole pool in-market.
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    const inMarketBefore = countInMarketBorrowers(world);
    expect(inMarketBefore).toBeGreaterThan(BORROWER_POOL_SIZE * 0.8);

    // Run ten trading days and count distinct borrowers who arrived.
    const arrivals = new Set<string>();
    for (let tick = 0; tick < 1440 * 10; tick += 1) {
      step(world);
      for (const branch of world.branches) {
        for (const customer of branch.customers) {
          if (customer.borrowerId !== null) arrivals.add(customer.borrowerId);
        }
      }
    }
    // Many distinct borrowers visit — demand is the population, not noiseless volume.
    expect(arrivals.size).toBeGreaterThan(5);
    // Every arrival is a real pool member.
    const poolIds = new Set(world.borrowers.map((borrower) => borrower.id));
    for (const id of arrivals) expect(poolIds.has(id)).toBe(true);
    // Demand is finite: some borrowers now hold active loans and have left the market.
    expect(countInMarketBorrowers(world)).toBeLessThan(inMarketBefore);
    expect(world.loans.some((loan) => loan.borrowerId !== null)).toBe(true);
  });

  it('raising the rate above thresholds shrinks the in-market count monotonically', () => {
    const world = createWorld({ seed: 5 });
    world.loanRatesBps = { low: 550, medium: 550, high: 550 };
    const low = countInMarketBorrowers(world);
    world.loanRatesBps = { low: 700, medium: 700, high: 700 };
    const mid = countInMarketBorrowers(world);
    world.loanRatesBps = { low: 850, medium: 850, high: 850 };
    const high = countInMarketBorrowers(world);
    expect(mid).toBeLessThan(low);
    expect(high).toBeLessThan(mid);
    // Risk tolerance shifts mean parity now attracts more than the old half-pool:
    // low-risk borrowers are unchanged, while medium/high tolerate +150/+600bps.
    expect(mid).toBeGreaterThan(BORROWER_POOL_SIZE / 2);
    expect(mid).toBeLessThan(BORROWER_POOL_SIZE * 0.9);
    expect(low).toBe(BORROWER_POOL_SIZE);
  });

  it('getInMarketBorrowers matches the count helper', () => {
    const world = createWorld({ seed: 5 });
    expect(getInMarketBorrowers(world)).toHaveLength(countInMarketBorrowers(world));
  });
});
