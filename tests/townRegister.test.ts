import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  countByBank,
  createWorld,
  decideLoanApplication,
  deserialise,
  getActiveLoans,
  hashWorld,
  residentNamesAreUnique,
  serialise,
  step,
  TOWN_DEMOGRAPHY,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';
import { countCastlegateLending } from '../packages/game/src/lendingPanel';
import { buildOperatingBranch } from './helpers/m5Branches';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function operatingWorld(seed: number): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function stepDays(world: World, days: number): void {
  const target = worldTimeAtTick(world.tick).day + days;
  while (worldTimeAtTick(world.tick).day < target) step(world);
}

/** Acquire at least one real customer through the organic joiner flow. */
function firstRealAccount(world: World, maxDays = 10) {
  let guard = 0;
  while (world.savingsAccounts.length === 0 && guard < maxDays) {
    stepDays(world, 1);
    guard += 1;
  }
  return world.savingsAccounts[0];
}

/** Close one account end-to-end: flag it leaving, inject tomorrow morning's
 *  leaver visit, and run the counter until the closure is served. */
function closeAccountThroughCounter(world: World, accountId: string): void {
  const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
  if (account === undefined) throw new Error(`no account ${accountId}`);
  account.leaving = true;
  account.balance = 1_000 as typeof account.balance;
  world.town.pendingVisits.push({
    kind: 'leaver',
    product: account.product,
    accountId: account.id,
    residentId: account.residentId,
    person: account.person,
    minute: 9 * 60,
  });
  stepDays(world, 2);
}

describe('the town register', () => {
  it('a new game has 2,000 residents, all with Castlegate, all with different names', () => {
    const world = createWorld({ seed: 42 });
    expect(world.town.residents).toHaveLength(2_000);
    const counts = countByBank(world.town.residents);
    expect(counts.you).toBe(0);
    expect(counts.castlegate).toBe(2_000);
    expect(residentNamesAreUnique(world.town.residents)).toBe(true);
    // The uniqueness check is honest — it really reads every name.
    world.town.residents[1]!.person.name = world.town.residents[0]!.person.name;
    expect(residentNamesAreUnique(world.town.residents)).toBe(false);
  });

  it('a joiner is an existing Castlegate resident and now banks with you — nobody is invented', () => {
    const world = operatingWorld(4);
    const registerSizeAtStart = world.town.residents.length;
    const foundingIds = new Set(world.town.residents.map((resident) => resident.id));
    const account = firstRealAccount(world);
    expect(account).toBeDefined();
    if (account === undefined) return;
    // The account holder is a real register resident who now banks with you.
    const resident = world.town.residents.find((candidate) => candidate.id === account.residentId);
    expect(resident).toBeDefined();
    expect(resident?.bank).toBe('you');
    expect(resident?.person).toEqual(account.person);
    // Nobody was invented: the holder is one of the founding 2,000 (arrivals
    // in the first days are possible in principle, but their ids are sequential
    // after the founders — either way the register never grew a fictional
    // person at the counter).
    expect(foundingIds.has(account.residentId) || account.residentId.startsWith('resident-')).toBe(
      true,
    );
    expect(world.town.residents.length).toBeLessThanOrEqual(registerSizeAtStart + 10);
  });

  it('a resident with both products who closes one still banks with you; closing the last sends them back', () => {
    const world = operatingWorld(11);
    const account = firstRealAccount(world);
    expect(account).toBeDefined();
    if (account === undefined) return;
    const residentId = account.residentId;
    const resident = world.town.residents.find((candidate) => candidate.id === residentId);
    expect(resident?.bank).toBe('you');
    // Give the same resident the second product through a direct fixture —
    // the test is about closure arithmetic, not the acquisition path.
    const otherProduct = account.product === 'savings' ? 'current' : 'savings';
    world.savingsAccounts.push({
      id: 'account-fixture-second',
      product: otherProduct,
      openedDay: worldTimeAtTick(world.tick).day,
      residentId,
      person: account.person,
      mood: 70,
      balance: 10_000 as typeof account.balance,
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      leaving: false,
      lastPartMoveDay: null,
    });
    // Close the first account end-to-end: one product remains, so the bank stays.
    closeAccountThroughCounter(world, account.id);
    expect(world.savingsAccounts.some((candidate) => candidate.id === account.id)).toBe(false);
    expect(resident?.bank).toBe('you');
    // Close the second — the last one — and they go back to Castlegate.
    closeAccountThroughCounter(world, 'account-fixture-second');
    expect(
      world.savingsAccounts.some((candidate) => candidate.id === 'account-fixture-second'),
    ).toBe(false);
    expect(resident?.bank).toBe('castlegate');
  });

  it('a Castlegate customer can apply for and get a loan from you, and counts in the Castlegate-lending figure', () => {
    const world = createWorld({ seed: 17, startingCash: 500_000_000 });
    send(world, { type: 'loans.set-strictness', strictness: 'loose' });
    send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    // A flagged Castlegate resident — they never opened an account with you.
    const borrower = world.town.residents.find(
      (resident) => resident.wouldEverBorrow && resident.bank === 'castlegate',
    );
    expect(borrower).toBeDefined();
    if (borrower === undefined) return;
    const application = decideLoanApplication(world, borrower.id);
    expect(application.result).toBe('approved');
    // The borrower still banks with Castlegate — lending to them is exactly
    // the cross-bank lending the panel counts.
    expect(borrower.bank).toBe('castlegate');
    const activeLoans = getActiveLoans(world);
    expect(activeLoans.some((loan) => loan.borrowerId === borrower.id)).toBe(true);
    const aggregate = countCastlegateLending(
      activeLoans,
      (borrowerId) =>
        world.town.residents.find((resident) => resident.id === borrowerId)?.bank === 'castlegate',
    );
    expect(aggregate.count).toBeGreaterThan(0);
    expect(aggregate.outstandingPence).toBeGreaterThan(0);
    // And the figure really is selective: lending to your own customers does
    // not count — flip the borrower and the aggregate must drop back.
    borrower.bank = 'you';
    const after = countCastlegateLending(
      activeLoans,
      (borrowerId) =>
        world.town.residents.find((resident) => resident.id === borrowerId)?.bank === 'castlegate',
    );
    expect(after.count).toBe(aggregate.count - 1);
  });

  it("a borrower's assessments and outcomes are found on the resident under the same id when they later open a savings account", () => {
    const world = operatingWorld(23);
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    send(world, { type: 'loans.set-minimum-reserve', amount: 0 });
    const borrower = world.town.residents.find(
      (resident) => resident.wouldEverBorrow && resident.bank === 'castlegate',
    );
    if (borrower === undefined) throw new Error('no flagged resident');
    decideLoanApplication(world, borrower.id);
    expect(borrower.assessments.length).toBeGreaterThan(0);
    const memoryBefore = borrower.assessments.map((entry) => ({ ...entry }));
    // The same person walks in as a joiner: their account carries the same id,
    // and the memory the bank built as a lender is still right there.
    world.town.pendingVisits.push({
      kind: 'joiner',
      product: 'savings',
      accountId: null,
      residentId: borrower.id,
      person: borrower.person,
      minute: 9 * 60,
    });
    stepDays(world, 2);
    const account = world.savingsAccounts.find((candidate) => candidate.residentId === borrower.id);
    expect(account).toBeDefined();
    const asCustomer = world.town.residents.find((resident) => resident.id === account?.residentId);
    expect(asCustomer?.id).toBe(borrower.id);
    expect(asCustomer?.assessments.length).toBeGreaterThanOrEqual(memoryBefore.length);
    expect(asCustomer?.assessments.slice(0, memoryBefore.length)).toEqual(memoryBefore);
  });

  it('population grows towards the cap and never passes it in a forced long run', () => {
    const world = createWorld({ seed: 3 });
    // The arrival stream is a nightly one-in-three chance: over 300 days the
    // town should gain roughly a hundred residents, nowhere near the cap.
    stepDays(world, 300);
    expect(world.town.residents.length).toBeGreaterThan(2_000);
    expect(world.town.residents.length).toBeLessThan(TOWN_DEMOGRAPHY.ashcombe.capResidents);
    expect(world.town.population).toBe(world.town.residents.length);
    expect(residentNamesAreUnique(world.town.residents)).toBe(true);
    // Force the ceiling: fill the register to one below the cap with synthetic
    // residents and confirm arrivals stop exactly at it.
    let fillIndex = 0;
    while (world.town.residents.length < TOWN_DEMOGRAPHY.ashcombe.capResidents - 1) {
      fillIndex += 1;
      world.town.residents.push({
        id: `resident-fill-${fillIndex}`,
        person: {
          name: `Fill Person ${fillIndex}`,
          personality: 'ordinary',
          livelihood: 'trades-and-works',
        },
        rateThresholdBps: 700,
        creditworthiness: 'medium',
        means: 0.5,
        wouldEverBorrow: false,
        bank: 'castlegate',
        assessments: [],
        creditOutcomes: [],
        coolingUntilDay: null,
        lastLoanSetback: null,
      });
    }
    stepDays(world, 60);
    expect(world.town.residents.length).toBeLessThanOrEqual(TOWN_DEMOGRAPHY.ashcombe.capResidents);
    // The growth really was exercised: arrivals happened somewhere in the 360 days.
    expect(world.town.residents.length).toBeGreaterThan(2_000);
    // 360 days of midnight machinery, heavier now every resident carries
    // money: the timeout is generous headroom for suite-load contention.
  }, 60_000);

  it('everyone always has exactly one bank in a long random run with real joins, closures, loans and arrivals', () => {
    const world = operatingWorld(5);
    send(world, { type: 'loans.set-rate', rateBps: 100 });
    send(world, { type: 'service.set', service: 'current', enabled: true });
    const startResidents = world.town.residents.length;
    for (let day = 0; day < 60; day += 1) {
      stepDays(world, 1);
      // THE INVARIANT — after every single day: exactly one bank each, and
      // the register's names still unique.
      for (const resident of world.town.residents) {
        expect(resident.bank === 'you' || resident.bank === 'castlegate').toBe(true);
      }
      expect(residentNamesAreUnique(world.town.residents)).toBe(true);
    }
    // The run really exercised the machinery — unconditional occurrence checks:
    // joins happened (accounts exist), loans were applied for, the town grew,
    // and closures really happened somewhere in the log.
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    expect(world.loanApplications.length).toBeGreaterThan(0);
    expect(world.town.residents.length).toBeGreaterThan(startResidents);
    expect(world.town.log.some((entry) => entry.kind === 'left')).toBe(true);
    // And every account's owner is a resident who banks with you — the same
    // invariant save validation enforces, checked on the live world.
    for (const account of world.savingsAccounts) {
      const owner = world.town.residents.find((resident) => resident.id === account.residentId);
      expect(owner).toBeDefined();
      expect(owner?.bank).toBe('you');
    }
    // Sixty operating-branch days plus a full-register scan a day: inside 30s
    // even with the parallel suite loading the machine.
  }, 30_000);

  it('saves round-trip the register and a save with a missing resident is rejected', () => {
    const world = operatingWorld(13);
    stepDays(world, 3);
    const restored = deserialise(serialise(world));
    expect(restored.town.residents).toEqual(world.town.residents);
    expect(hashWorld(restored)).toBe(hashWorld(world));

    // A contradictory save: an account whose resident does not exist.
    const broken = JSON.parse(serialise(world)) as {
      world: { savingsAccounts: { residentId: string }[] };
    };
    const firstAccount = broken.world.savingsAccounts[0];
    expect(firstAccount).toBeDefined();
    if (firstAccount === undefined) return;
    firstAccount.residentId = 'resident-999999';
    expect(() => deserialise(JSON.stringify(broken))).toThrow();
  });

  it('a save whose account belongs to a Castlegate resident is rejected', () => {
    const world = operatingWorld(14);
    stepDays(world, 3);
    const account = world.savingsAccounts[0];
    expect(account).toBeDefined();
    if (account === undefined) return;
    const broken = JSON.parse(serialise(world)) as {
      world: { town: { residents: { id: string; bank: string }[] } };
    };
    const owner = broken.world.town.residents.find(
      (resident) => resident.id === account.residentId,
    );
    expect(owner).toBeDefined();
    if (owner === undefined) return;
    owner.bank = 'castlegate';
    expect(() => deserialise(JSON.stringify(broken))).toThrow();
  });

  it('a save with a duplicated full name is rejected', () => {
    const world = createWorld({ seed: 15 });
    const broken = JSON.parse(serialise(world)) as {
      world: { town: { residents: { person: { name: string } }[] } };
    };
    const residents = broken.world.town.residents;
    expect(residents.length).toBeGreaterThan(1);
    residents[1]!.person.name = residents[0]!.person.name;
    expect(() => deserialise(JSON.stringify(broken))).toThrow();
  });

  it('a save where someone banks nowhere is rejected by the bank-value validation', () => {
    const world = createWorld({ seed: 16 });
    const broken = JSON.parse(serialise(world)) as {
      world: { town: { residents: { bank: string }[] } };
    };
    const resident = broken.world.town.residents[0];
    expect(resident).toBeDefined();
    if (resident === undefined) return;
    resident.bank = 'nowhere';
    expect(() => deserialise(JSON.stringify(broken))).toThrow();
  });

  it('a newcomer whose opening visit can never happen still banks with Castlegate', () => {
    // The bank is never even built, so it never trades: no account can open
    // for anyone, ever. Its notional appeal is still positive — the rate, the
    // service record and the trust figure do not depend on a trading branch —
    // so newcomers still pick it at the arrival moment, and their opening
    // visits are never scheduled. Sixty nights is about twenty arrivals, each
    // a coin-flip-or-better pick, so a run with nobody ever picking you is a
    // one-in-millions outcome — and the red-verification of this test against
    // the unfixed code proved the pick really happens for this seed.
    const world = createWorld({ seed: 29 });
    stepDays(world, 60);
    // Arrivals really happened — the town grew.
    expect(world.town.residents.length).toBeGreaterThan(2_000);
    // Nobody banks with you: nothing ever opened, and a choice that never
    // reaches the counter is not an affiliation.
    expect(countByBank(world.town.residents).you).toBe(0);
    expect(countByBank(world.town.residents).castlegate).toBe(world.town.residents.length);
  });

  it('the banking-with-you count always equals the distinct account holders in a long organic run', () => {
    const world = operatingWorld(31);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    for (let day = 0; day < 60; day += 1) {
      stepDays(world, 1);
      // THE INVARIANT — after every single day: the panel's banking-with-you
      // figure is exactly the people holding at least one account. One person
      // with both products counts once on each side.
      const holders = new Set(world.savingsAccounts.map((account) => account.residentId));
      expect(countByBank(world.town.residents).you).toBe(holders.size);
    }
    // The run really exercised the machinery: organic joins happened in both
    // products, closures happened, and the town grew by arrival.
    expect(world.savingsAccounts.some((account) => account.product === 'savings')).toBe(true);
    expect(world.savingsAccounts.some((account) => account.product === 'current')).toBe(true);
    expect(world.town.log.some((entry) => entry.kind === 'left')).toBe(true);
    expect(world.town.residents.length).toBeGreaterThan(2_000);
    // Sixty operating-branch days with a per-day register scan: inside 30s
    // even with the parallel suite loading the machine.
  }, 30_000);

  it('a save naming a banking-with-you resident who holds no account is rejected', () => {
    const world = operatingWorld(33);
    stepDays(world, 3);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    // The save round-trips clean before the sabotage — the rejection below is
    // caused by the contradiction, not by the fixture.
    expect(() => deserialise(serialise(world))).not.toThrow();
    const broken = JSON.parse(serialise(world)) as {
      world: {
        savingsAccounts: { residentId: string }[];
        town: { residents: { id: string; bank: string }[] };
      };
    };
    const holderIds = new Set(broken.world.savingsAccounts.map((account) => account.residentId));
    // A Castlegate resident who holds nothing is marked as banking with you:
    // nobody may carry the affiliation without an account.
    const impostor = broken.world.town.residents.find(
      (resident) => !holderIds.has(resident.id) && resident.bank === 'castlegate',
    );
    expect(impostor).toBeDefined();
    if (impostor === undefined) return;
    impostor.bank = 'you';
    expect(() => deserialise(JSON.stringify(broken))).toThrow();
  });
});
