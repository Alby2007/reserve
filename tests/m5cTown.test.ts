import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_IDS,
  addTestBranch,
  createWorld,
  deserialise,
  expectedJoiners,
  expectedLeavers,
  getBankOpenStatus,
  getTownAppeal,
  hashWorld,
  postTransaction,
  savingsRateAppeal,
  serialise,
  step,
  toMoney,
  townServiceSummary,
  type PendingTownVisit,
  type Personality,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch } from './helpers/m5Branches.js';
import { allocateResidentOwner } from './helpers/residents.js';

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function openWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function addAccount(world: World, id: string, balance: number, leaving = false): void {
  const result = postTransaction(world.ledger, world.tick, 'Test deposit', [
    { accountId: 'cash-branch-1', amount: toMoney(balance) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-balance) },
  ]);
  expect(result.ok).toBe(true);
  const owner = allocateResidentOwner(world);
  world.savingsAccounts.push({
    id,
    product: 'savings',
    openedDay: 1,
    residentId: owner.id,
    person: { ...owner.person },
    mood: 70,
    balance: toMoney(balance),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving,
  });
}

/** A leaver visit exactly as midnight scheduling writes it for the account:
 *  the account owner's own resident id and person copy. */
function leaverVisitFor(world: World, accountId: string, minute: number): PendingTownVisit {
  const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
  const owner = world.town.residents.find((resident) => resident.id === account?.residentId);
  if (account === undefined || owner === undefined) throw new Error('fixture account missing');
  return {
    kind: 'leaver',
    product: account.product,
    accountId,
    residentId: owner.id,
    person: { ...owner.person },
    minute,
  };
}

describe('M5 part 3 town formulas', () => {
  it('gives an open edge-of-town bank appeal 1.00 and eight expected joiners', () => {
    const world = openWorld(1);
    expect(getTownAppeal(world).appeal).toBeCloseTo(1, 8);
    expect(expectedJoiners(world)).toBeCloseTo(8, 8);
  });

  it.each([
    [300, 1.4],
    [0, 0.2],
    [700, 2.5],
  ])('gives rate factor %s => %s', (rate, expected) => {
    expect(savingsRateAppeal(rate, 200)).toBeCloseTo(expected, 8);
  });

  it('gives service 1.01 for 5% unhappy and an average wait of 4', () => {
    const summary = townServiceSummary([
      { served: 19, gaveUp: 1, turnedAway: 0, unservedAtClosing: 0, totalWaitMinutes: 76 },
    ]);
    expect(summary.unhappyShare).toBeCloseTo(0.05, 8);
    expect(summary.averageWaitMinutes).toBeCloseTo(4, 8);
    expect(summary.service).toBeCloseTo(1.01, 8);
  });

  it('calculates expected leavers and applies the trust-scaled cap', () => {
    const world = createWorld({ seed: 2 });
    world.town.trust = 0;
    for (let index = 1; index <= 200; index += 1) {
      const owner = allocateResidentOwner(world, 'ordinary');
      world.savingsAccounts.push({
        id: `account-${index}`,
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: { ...owner.person },
        mood: 70,
        balance: toMoney(1),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    }
    // appeal = 1.0 x service 1.2 x trust factor 0.5 = 0.6; panic = 0.004 x 30 = 0.12
    // per-account chance = 0.004/0.36 + 0.12 ~ 0.1311, total 26.22 stays under 30
    expect(expectedLeavers(world, 'savings')).toBeCloseTo(26.2222222222, 8);
    // The formula reads the account's person copy, and validation requires the
    // copy to match the owning resident exactly — so the personality phases
    // re-label owner and copy together, keeping every account a valid snapshot
    // of a real resident rather than an invented person.
    const relabelPersonality = (personality: Personality): void => {
      for (const account of world.savingsAccounts) {
        account.person.personality = personality;
        const owner = world.town.residents.find((resident) => resident.id === account.residentId);
        if (owner !== undefined) owner.person.personality = personality;
      }
    };
    relabelPersonality('worrier');
    // worrier panic = 0.008 x 35 = 0.28; chance ~0.2911 each, total 58.2.
    // The bank-runs milestone raises the cap with fear: at trust 0 it is 30%
    // of staying (60), not the flat 15% it was before, so the total is uncapped.
    expect(expectedLeavers(world, 'savings')).toBeCloseTo(58.2222222222, 8);
    relabelPersonality('ordinary');
    world.town.trust = 40;
    // trust factor = 0.5 + 40/120 = 5/6, appeal = 1.0; no panic; chance = 0.004 each
    expect(expectedLeavers(world, 'savings')).toBeCloseTo(0.8, 8);
  });
});

describe('M5 part 3 town behaviour', () => {
  it('does not create joiners or raise trust while the bank is not open', () => {
    const world = createWorld({ seed: 3 });
    expect(getBankOpenStatus(world).open).toBe(false);
    stepToTick(world, 960);
    expect(world.town.trust).toBe(40);
    expect(world.town.lastNightJoiners).toBe(0);
    expect(world.town.pendingVisits).toHaveLength(0);
  });

  it('creates joiner visits when open and a successful joiner becomes a customer', () => {
    const world = openWorld(4);
    stepToTick(world, 960);
    expect(world.town.lastNightJoiners).toBeGreaterThan(0);
    // Newcomers who picked you overnight add their own opening visits on top
    // of the organic joiners, so the queue holds at least the organic tally.
    expect(
      world.town.pendingVisits.filter((visit) => visit.kind === 'joiner').length,
    ).toBeGreaterThanOrEqual(world.town.lastNightJoiners);
    const joinerResident = world.town.residents.find((resident) => resident.bank === 'castlegate');
    if (joinerResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'savings',
        accountId: null,
        residentId: joinerResident.id,
        person: joinerResident.person,
        minute: 9 * 60,
      },
    ];
    stepToTick(world, 960 + 12 * 60);
    expect(world.savingsAccounts.length).toBe(1);
    expect(world.customerFiguresToday.accountsOpened).toBe(1);
  });

  it('counts a joiner lost exactly once when no counter is staffed', () => {
    const world = openWorld(6);
    world.branches[0].staff = [];
    const lostResident = world.town.residents.find((resident) => resident.bank === 'castlegate');
    if (lostResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'savings',
        accountId: null,
        residentId: lostResident.id,
        person: lostResident.person,
        minute: 10 * 60,
      },
    ];
    stepToTick(world, 10 * 60 - 8 * 60);
    expect(world.customerFiguresToday.turnedAway).toBe(1);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
    expect(world.savingsAccounts).toHaveLength(0);
  });

  it('keeps a refused leaver leaving, counts one refusal, and retries the next night', () => {
    const world = openWorld(7);
    addAccount(world, 'account-1', 50_000, true);
    const drain = postTransaction(world.ledger, world.tick, 'Test cash drain', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(50_000) },
      { accountId: 'cash-branch-1', amount: toMoney(-50_000) },
    ]);
    expect(drain.ok).toBe(true);
    world.town.pendingVisits = [leaverVisitFor(world, 'account-1', 10 * 60)];
    stepToTick(world, 960);
    expect(world.customerFiguresYesterday.withdrawalsRefused).toBe(1);
    expect(world.savingsAccounts[0]?.leaving).toBe(true);
    expect(
      world.town.pendingVisits.some(
        (visit) => visit.kind === 'leaver' && visit.accountId === 'account-1',
      ),
    ).toBe(true);
  });

  it('counts a withdrawal refused when a leaver is turned away with no teller', () => {
    const world = openWorld(8);
    addAccount(world, 'account-1', 50_000, true);
    world.branches[0].staff = [];
    world.town.pendingVisits = [leaverVisitFor(world, 'account-1', 10 * 60)];
    stepToTick(world, 10 * 60 - 8 * 60);
    expect(world.customerFiguresToday.turnedAway).toBe(1);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
  });

  it('reduces trust by three per refusal and by at most thirty in one night', () => {
    const world = openWorld(9);
    world.tick = 959;
    world.customerFiguresToday.withdrawalsRefused = 12;
    step(world);
    expect(world.town.trust).toBe(10);
  });

  it('does not double routine visits across two branches', () => {
    const world = openWorld(10);
    addTestBranch(world);
    for (let index = 1; index <= 20; index += 1) addAccount(world, `account-${index}`, 10_000);
    stepToTick(world, 570);
    const visits = world.branches.flatMap((branch) => branch.customers).length;
    expect(visits).toBeLessThanOrEqual(20);
  });

  it('saves pending visits mid-day and reloads deterministically', () => {
    const world = openWorld(11);
    stepToTick(world, 960);
    stepToTick(world, 1020);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    for (let index = 0; index < 120; index += 1) {
      step(world);
      step(restored);
    }
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });
});
