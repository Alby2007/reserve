import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  worldTimeAtTick,
  countInMarketResidents,
  createWorld,
  deserialise,
  getInMarketResidents,
  hashWorld,
  isResidentInMarket,
  noteLoanDefaulted,
  noteLoanRepaid,
  repaymentCoolingOffDays,
  serialise,
  step,
  TOWN_DEMOGRAPHY,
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

function flagged(world: World) {
  return world.town.residents.filter((resident) => resident.wouldEverBorrow);
}

describe('borrower population in the register', () => {
  it('seeds a deterministic register at world creation', () => {
    const first = createWorld({ seed: 42 });
    const second = createWorld({ seed: 42 });
    const third = createWorld({ seed: 43 });
    expect(first.town.residents).toHaveLength(TOWN_DEMOGRAPHY.ashcombe.startResidents);
    expect(first.town.residents).toEqual(second.town.residents);
    expect(first.town.residents).not.toEqual(third.town.residents);
    expect(first.nextResidentNumber).toBe(TOWN_DEMOGRAPHY.ashcombe.startResidents + 1);
    for (const resident of first.town.residents) {
      expect(resident.coolingUntilDay).toBeNull();
      // A fresh register entry carries no lending history at all: no outcomes
      // in credit memory and no setback steering the next application.
      expect(resident.creditOutcomes).toEqual([]);
      expect(resident.lastLoanSetback).toBeNull();
      expect(resident.person.name.length).toBeGreaterThan(0);
      expect(resident.bank).toBe('castlegate');
    }
  });

  it('the would-ever-borrow flag lands at roughly the retired pool share', () => {
    // 15% of 2,000 is 300 in expectation — the retired pool size. Across a
    // handful of seeds the mean should sit close; no seed should be empty or
    // remotely near the whole town.
    let total = 0;
    const seeds = [1, 2, 3, 4, 5];
    for (const seed of seeds) {
      total += flagged(createWorld({ seed })).length;
    }
    const mean = total / seeds.length;
    expect(mean).toBeGreaterThan(240);
    expect(mean).toBeLessThan(360);
  });

  it('threshold distribution is triangular-centred on the rival rate with spread to the tails', () => {
    const world = createWorld({ seed: 1 });
    const thresholds = world.town.residents.map((resident) => resident.rateThresholdBps);
    const below = thresholds.filter((threshold) => threshold < 700).length;
    const above = thresholds.filter((threshold) => threshold >= 700).length;
    // Symmetric triangular: roughly half each side of 700, all within [550, 850].
    expect(Math.abs(below - above)).toBeLessThan(world.town.residents.length / 5);
    for (const threshold of thresholds) {
      expect(threshold).toBeGreaterThanOrEqual(550);
      expect(threshold).toBeLessThanOrEqual(850);
    }
    // Density falls toward the tails: the middle 100bps band holds more of the
    // register than either outer 100bps band.
    const middle = thresholds.filter((threshold) => threshold >= 650 && threshold < 750).length;
    const lowerTail = thresholds.filter((threshold) => threshold >= 550 && threshold < 650).length;
    const upperTail = thresholds.filter((threshold) => threshold >= 750 && threshold <= 850).length;
    expect(middle).toBeGreaterThan(lowerTail);
    expect(middle).toBeGreaterThan(upperTail);
  });

  it('threshold semantics: in-market iff flagged and rate at or below threshold, with lifecycle exclusions', () => {
    const world = createWorld({ seed: 5 });
    const resident = world.town.residents.find(
      (candidate) =>
        candidate.wouldEverBorrow &&
        candidate.creditworthiness === 'low' &&
        candidate.rateThresholdBps >= 700,
    );
    expect(resident).toBeDefined();
    if (resident === undefined) return;
    const ids = loanedIds(world);

    // Activation reads the cheapest advertised lowest-band rate in town, so
    // price both banks level: either could be the binding one, exactly as the
    // single rate decided it when there was one lender.
    world.loanRatesBps.low = resident.rateThresholdBps;
    world.town.rivalLoanRatesBps.low = resident.rateThresholdBps;
    expect(isResidentInMarket(world, resident, ids)).toBe(true);
    world.loanRatesBps.low = resident.rateThresholdBps + 25;
    world.town.rivalLoanRatesBps.low = resident.rateThresholdBps + 25;
    expect(isResidentInMarket(world, resident, ids)).toBe(false);
    // With two lenders the player's price alone does not decide: a cheaper
    // Castlegate keeps the resident in the market even when the player's own
    // rate is beyond their threshold.
    world.town.rivalLoanRatesBps.low = resident.rateThresholdBps;
    expect(isResidentInMarket(world, resident, ids)).toBe(true);
    world.loanRatesBps.low = resident.rateThresholdBps;

    // The would-ever-borrow flag is the market's front gate: without it the
    // resident never borrows, however attractive the rate.
    resident.wouldEverBorrow = false;
    expect(isResidentInMarket(world, resident, ids)).toBe(false);
    resident.wouldEverBorrow = true;

    // A past default in credit memory does not itself exclude — market
    // re-entry is governed purely by the (long) cooling-off, not the record.
    resident.creditOutcomes.push({ day: 1, outcome: 'defaulted', lender: 'you' });
    expect(isResidentInMarket(world, resident, ids)).toBe(true);
    resident.creditOutcomes.pop();

    resident.coolingUntilDay = 10;
    expect(isResidentInMarket(world, resident, ids)).toBe(false);
    resident.coolingUntilDay = null;

    ids.add(resident.id);
    expect(isResidentInMarket(world, resident, ids)).toBe(false);
  });

  it('repayment cools the borrower off for the signed duration, then they return', () => {
    const world = createWorld({ seed: 5 });
    const resident = flagged(world)[0];
    if (resident === undefined) throw new Error('nobody flagged');
    // Midnight of day 1: step until the first midnight processing passes.
    while (world.tick <= 960) step(world);
    noteLoanRepaid(world, resident.id);
    const day = worldTimeAtTick(world.tick).day;
    expect(resident.coolingUntilDay).toBe(
      day + repaymentCoolingOffDays(resident.person.personality, 1, world.localEconomy.condition),
    );
    const ids = loanedIds(world);
    world.loanRatesBps.low = 100;
    expect(isResidentInMarket(world, resident, ids)).toBe(false);
    resident.coolingUntilDay = day;
    expect(isResidentInMarket(world, resident, ids)).toBe(true);
  });

  it('default is a long absence, not an exit: cooling-off governs re-entry', () => {
    const world = createWorld({ seed: 5 });
    const resident = flagged(world)[0];
    if (resident === undefined) throw new Error('nobody flagged');
    while (world.tick <= 960) step(world);
    noteLoanDefaulted(world, resident.id);
    world.loanRatesBps.low = 100;
    // Inside the long cooling-off: out of the market, the default recorded in
    // credit memory under the bank it happened at.
    expect(isResidentInMarket(world, resident, loanedIds(world))).toBe(false);
    expect(
      resident.creditOutcomes.some(
        (entry) => entry.outcome === 'defaulted' && entry.lender === 'you',
      ),
    ).toBe(true);
    // Once the cooling-off elapses the defaulter returns — the record is memory, not exile.
    resident.coolingUntilDay = null;
    expect(isResidentInMarket(world, resident, loanedIds(world))).toBe(true);
  });

  it('serialization round-trips the register mid-flight', () => {
    const world = createWorld({ seed: 11 });
    for (let tick = 0; tick < 2000; tick += 1) step(world);
    const resident = world.town.residents[3];
    if (resident === undefined) throw new Error('register empty');
    noteLoanRepaid(world, resident.id);
    noteLoanDefaulted(world, world.town.residents[4]?.id ?? '');
    const restored = deserialise(serialise(world));
    expect(restored.town.residents).toEqual(world.town.residents);
    expect(restored.nextResidentNumber).toBe(world.nextResidentNumber);
    expect(restored.arrivalPrng).toEqual(world.arrivalPrng);
    // Continuing from the restored world is bit-identical to the original.
    for (let tick = 0; tick < 500; tick += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('null-borrower bookkeeping is a no-op', () => {
    const world = createWorld({ seed: 13 });
    const before = world.town.residents.map((resident) => ({ ...resident }));
    noteLoanRepaid(world, null);
    noteLoanDefaulted(world, null);
    expect(world.town.residents.map((resident) => ({ ...resident }))).toEqual(before);
  });

  it('activation is population-driven: in-market residents spawn loan visits', () => {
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

    // Cutting the rate to the floor puts nearly every flagged resident in-market.
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    const inMarketBefore = countInMarketResidents(world);
    expect(inMarketBefore).toBeGreaterThan(flagged(world).length * 0.8);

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
    // Many distinct residents visit — demand is the population, not noiseless volume.
    expect(arrivals.size).toBeGreaterThan(5);
    // Every arrival is a real resident of the town.
    const residentIds = new Set(world.town.residents.map((resident) => resident.id));
    for (const id of arrivals) expect(residentIds.has(id)).toBe(true);
    // Demand is finite: some borrowers now hold active loans and have left the market.
    expect(countInMarketResidents(world)).toBeLessThan(inMarketBefore);
    expect(world.loans.some((loan) => loan.borrowerId !== null)).toBe(true);
  });

  it('raising the rate above thresholds shrinks the in-market count monotonically', () => {
    const world = createWorld({ seed: 5 });
    const flagCount = flagged(world).length;
    // Activation reads the cheapest advertised lowest-band rate in town, so
    // price both banks level at each step: the count then responds to the
    // rate itself, exactly as it did when one lender set the only price.
    const priceBothLowBanks = (rateBps: number): void => {
      world.loanRatesBps = { low: rateBps, medium: rateBps, high: rateBps };
      world.town.rivalLoanRatesBps.low = rateBps;
    };
    priceBothLowBanks(550);
    const low = countInMarketResidents(world);
    priceBothLowBanks(700);
    const mid = countInMarketResidents(world);
    priceBothLowBanks(850);
    const high = countInMarketResidents(world);
    expect(mid).toBeLessThan(low);
    expect(high).toBeLessThan(mid);
    // At the floor every flagged resident is in the market: the lowest possible
    // threshold is 550, so nothing is priced out.
    expect(low).toBe(flagCount);
    // At 700 parity, risk tolerance shifts mean more than half the flagged
    // residents tolerate the rate: low-risk borrowers are unchanged, while
    // medium/high tolerate +150/+600bps.
    expect(mid).toBeGreaterThan(flagCount / 2);
    // Not zero even at the top of the range: high-risk tolerance shifts of
    // +600bps price the riskiest borrowers in at any advertised rate — the
    // adverse-selection pressure the pricing game is built on.
    expect(high).toBeGreaterThan(0);
  });

  it('getInMarketResidents matches the count helper', () => {
    const world = createWorld({ seed: 5 });
    expect(getInMarketResidents(world)).toHaveLength(countInMarketResidents(world));
  });
});
