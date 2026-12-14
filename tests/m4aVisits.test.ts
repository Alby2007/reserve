import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';
import { allocateResidentOwner, castlegateResidents, joinerVisitFor } from './helpers/residents.js';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  holderTransaction,
  postTransaction,
  serialise,
  step,
  toMoney,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`unexpected rejection: ${rejection.reason}`);
}

function ticks(world: World, count: number, each?: () => void) {
  for (let index = 0; index < count; index += 1) {
    step(world);
    each?.();
  }
}

function bankWorld(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  return world;
}

function addAccount(world: World, id: string, balance: number, leaving = false): void {
  const result = postTransaction(world.ledger, world.tick, 'Test savings deposit', [
    { accountId: 'cash-branch-1', amount: toMoney(balance) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-balance) },
  ]);
  expect(result.ok).toBe(true);
  // Every account belongs to a real register resident who banks with you;
  // validation compares the account's person copy with the resident's own
  // exactly, so the fixture allocates an owner rather than inventing one.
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

function customer(
  world: World,
  overrides: Partial<World['branches'][number]['customers'][number]>,
): World['branches'][number]['customers'][number] {
  const visiting: World['branches'][number]['customers'][number] = {
    id: 'customer-1',
    x: 3,
    y: 4,
    status: 'queuing',
    counterId: 'item-1',
    arrivedTick: 30,
    queueOrdinal: 1,
    waitedTicks: 0,
    patienceRemainingTicks: 20,
    serviceStartedTick: null,
    serviceDurationTicks: null,
    served: false,
    joinerLossCounted: false,
    visitType: 'holder',
    product: 'savings',
    accountId: 'account-1',
    borrowerId: null,
    residentId: null,
    person: testPerson(),
    transactionType: 'withdraw',
    transactionAmount: toMoney(5_000),
    path: [],
    pathTargetX: null,
    pathTargetY: null,
    pathLayoutRevision: -1,
    routeFailedLayoutRevision: -1,
    routeFailedTargetX: null,
    routeFailedTargetY: null,
    leavingSinceTick: null,
    unstaffedSinceTick: null,
    queueRouteFailedSinceTick: null,
    arrivalEnd: 'south',
    departureEnd: null,
    ...overrides,
  };
  // A customer carrying an account is that account's owner walking in — the
  // same shape the spawner writes — so the fixture derives the resident and
  // person copy from the account rather than inventing them.
  if (visiting.accountId !== null && overrides.residentId === undefined) {
    const account = world.savingsAccounts.find((candidate) => candidate.id === visiting.accountId);
    const owner = world.town.residents.find((resident) => resident.id === account?.residentId);
    if (account === undefined || owner === undefined) throw new Error('fixture account missing');
    visiting.residentId = owner.id;
    visiting.person = { ...owner.person };
  }
  return visiting;
}

function staffedAtCounter(world: World): void {
  world.tick = 30;
  const teller = world.branches[0].staff[0];
  if (teller !== undefined) {
    Object.assign(teller, {
      x: 5,
      y: 4,
      status: 'at-counter',
      counterId: 'item-1',
      paidDay: 1,
    });
  }
}

function serve(world: World, visiting: World['branches'][number]['customers'][number]): void {
  staffedAtCounter(world);
  world.branches[0].customers.push(visiting);
  world.nextCustomerNumber = 2;
  world.nextCustomerQueueNumber = 2;
  for (let index = 0; index < 12 && !visiting.served; index += 1) step(world);
}

function moveCash(world: World, amount: number): void {
  // Counter service settles against the serving desk's drawer now: the cash
  // the customer can be paid out of is desk cash, not the vault directly.
  const desk = 'cash-desk-item-1';
  if (world.ledger.accounts[desk] === undefined) {
    world.ledger.accounts[desk] = { type: 'asset' };
    world.ledger.balances[desk] = toMoney(0);
  }
  const result = postTransaction(world.ledger, world.tick, 'Test cash transfer', [
    { accountId: desk, amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

describe('M4a rate-driven visits', () => {
  it('uses first deposits in range for scheduled joiner visits', () => {
    const world = bankWorld(9);
    const joiner = castlegateResidents(world, 1)[0];
    if (joiner === undefined) throw new Error('no eligible Castlegate resident');
    world.town.pendingVisits.push(joinerVisitFor(joiner, 10 * 60));
    ticks(world, 10 * 60 - 8 * 60);

    const joining = world.branches[0].customers.find((visiting) => visiting.visitType === 'joiner');
    expect(joining).toBeDefined();
    expect(joining?.transactionAmount).toBeGreaterThanOrEqual(10_000);
    expect(joining?.transactionAmount).toBeLessThanOrEqual(200_000);
    expect(world.customerFiguresToday.arrived).toBe(1);
  });

  it.each([
    ['office', 16, 3],
    ['vault', 9, 3],
  ] as const)('counts applicants as lost without a valid %s', (_label, x, y) => {
    const world = bankWorld(12);
    send(world, { type: 'room.clear', x, y });
    const joiner = castlegateResidents(world, 1)[0];
    if (joiner === undefined) throw new Error('no eligible Castlegate resident');
    world.town.pendingVisits.push(joinerVisitFor(joiner, 10 * 60));
    ticks(world, 570);

    expect(world.customerFiguresToday.arrived).toBe(0);
    expect(world.branches[0].customers).toHaveLength(0);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
  });

  it('counts unserved applicants inside towards the account maximum', () => {
    const world = bankWorld(13);
    send(world, { type: 'savings.set-account-limit', limit: 1 });
    // The applicant already inside and the applicant due at 10:00 are two
    // different people: one person never carries two joiner visits.
    const residents = castlegateResidents(world, 2);
    const insideResident = residents[0];
    const scheduledResident = residents[1];
    if (insideResident === undefined || scheduledResident === undefined) {
      throw new Error('register has fewer than two eligible Castlegate residents');
    }
    world.town.pendingVisits.push(joinerVisitFor(scheduledResident, 10 * 60));
    world.branches[0].staff = [];
    world.branches[0].customers.push(
      customer(world, {
        visitType: 'joiner',
        product: 'savings',
        accountId: null,
        borrowerId: null,
        residentId: insideResident.id,
        person: { ...insideResident.person },
        transactionType: 'open',
        transactionAmount: toMoney(10_000),
      }),
    );
    ticks(world, 570, () => {
      const insideApplicant = world.branches[0].customers.find(
        (visiting) => visiting.visitType === 'joiner',
      );
      if (insideApplicant !== undefined) {
        insideApplicant.status = 'queuing';
        insideApplicant.patienceRemainingTicks = 20;
        insideApplicant.served = false;
      }
    });

    expect(world.customerFiguresToday.arrived).toBe(0);
    expect(world.customerFiguresToday.accountsLost).toBe(2);
  });

  it('visits holders without putting two customers on one account', () => {
    const world = bankWorld(14);
    for (let index = 1; index <= 30; index += 1) addAccount(world, `account-${index}`, 1_000);
    world.nextSavingsAccountNumber = 31;
    let sawHolder = false;
    ticks(world, 570, () => {
      const inside = new Set<string>();
      for (const visiting of world.branches[0].customers) {
        if (visiting.visitType === 'holder') sawHolder = true;
        if (visiting.accountId !== null) {
          expect(inside.has(visiting.accountId)).toBe(false);
          inside.add(visiting.accountId);
        }
      }
    });
    expect(sawHolder).toBe(true);
  });
});

describe('M4a holder transaction choices', () => {
  function sample(rateBps: number, balance: number, count: number) {
    const world = createWorld({ seed: 77 });
    world.savingsRateBps = rateBps;
    return Array.from({ length: count }, () =>
      holderTransaction(world, toMoney(balance), 'savings'),
    );
  }

  it('uses the rival-rate deposit probability and transaction ranges', () => {
    const results = sample(200, 10_000, 1_000);
    const deposits = results.filter((result) => result.type === 'deposit').length;
    expect(deposits).toBeGreaterThan(480);
    expect(deposits).toBeLessThan(620);
    for (const result of results) {
      expect(result.amount).toBeGreaterThanOrEqual(2_000);
      expect(result.amount).toBeLessThanOrEqual(50_000);
      if (result.type === 'withdraw') expect(result.amount).toBeLessThanOrEqual(10_000);
    }
  });

  it('does not close below the rival rate and increases deposits above it', () => {
    const below = sample(0, 10_000, 1_000);
    const belowDeposits = below.filter((result) => result.type === 'deposit').length;
    expect(belowDeposits).toBeGreaterThan(280);
    expect(belowDeposits).toBeLessThan(420);

    const above = sample(500, 10_000, 1_000);
    const deposits = above.filter((result) => result.type === 'deposit').length;
    expect(deposits).toBeGreaterThan(720);
  });

  it('makes zero balances pay in and small withdrawers take everything', () => {
    expect(sample(200, 0, 100).every((result) => result.type === 'deposit')).toBe(true);
    expect(
      sample(200, 1_000, 100)
        .filter((result) => result.type === 'withdraw')
        .every((result) => result.amount === 1_000),
    ).toBe(true);
  });
});

describe('M4a transaction completion visits', () => {
  it('refuses all of a withdrawal the desk cannot cover', () => {
    const world = bankWorld(21);
    addAccount(world, 'account-1', 10_000);
    // Neither the desk nor the vault holds anything: the fetch has nothing to
    // draw on and the withdrawal is refused honestly.
    const emptyVault = postTransaction(world.ledger, world.tick, 'Test reserve transfer', [
      { accountId: 'cash-branch-1', amount: toMoney(-10_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(10_000) },
    ]);
    expect(emptyVault.ok).toBe(true);
    const visiting = customer(world, {});
    serve(world, visiting);

    expect(visiting.served).toBe(true);
    expect(world.savingsAccounts[0]?.balance).toBe(10_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.customerFiguresToday.withdrawn).toBe(0);
  });

  it('moves withdrawal money only when service completes', () => {
    const world = bankWorld(22);
    addAccount(world, 'account-1', 10_000);
    moveCash(world, 10_000);
    const visiting = customer(world, {});
    serve(world, visiting);

    expect(visiting.served).toBe(true);
    expect(world.savingsAccounts[0]?.balance).toBe(5_000);
    expect(world.ledger.balances['cash-desk-item-1']).toBe(5_000);
    expect(world.customerFiguresToday.withdrawn).toBe(5_000);
  });

  it('closes an account and pays out its fixed arrival balance', () => {
    const world = bankWorld(23);
    addAccount(world, 'account-1', 10_000, true);
    moveCash(world, 10_000);
    const visiting = customer(world, {
      visitType: 'leaver',
      borrowerId: null,
      product: 'savings',
      transactionType: 'close',
      transactionAmount: toMoney(10_000),
    });
    serve(world, visiting);

    expect(visiting.served).toBe(true);
    expect(world.savingsAccounts).toHaveLength(0);
    expect(world.customerFiguresToday.accountsClosed).toBe(1);
    expect(world.customerFiguresToday.withdrawn).toBe(10_000);
  });

  it('saves on every tick while a closing customer is served and leaves', () => {
    const world = bankWorld(25);
    addAccount(world, 'account-1', 10_000, true);
    world.nextSavingsAccountNumber = 2;
    moveCash(world, 10_000);
    const visiting = customer(world, {
      visitType: 'leaver',
      borrowerId: null,
      product: 'savings',
      transactionType: 'close',
      transactionAmount: toMoney(10_000),
    });
    staffedAtCounter(world);
    world.branches[0].customers.push(visiting);
    world.nextCustomerNumber = 2;
    world.nextCustomerQueueNumber = 2;

    let closed = false;
    for (let index = 0; index < 80 && visiting.x >= 0; index += 1) {
      expect(() => serialise(world)).not.toThrow();
      step(world);
      if (world.savingsAccounts.length === 0) {
        closed = true;
        expect(visiting.accountId).toBeNull();
      }
    }

    expect(visiting.served).toBe(true);
    expect(closed).toBe(true);
    expect(visiting.x).toBe(-1);
  });

  it('changes no money when a customer gives up before service', () => {
    const world = bankWorld(24);
    addAccount(world, 'account-1', 10_000);
    moveCash(world, 10_000);
    const visiting = customer(world, { x: 6, patienceRemainingTicks: 1 });
    staffedAtCounter(world);
    world.branches[0].customers.push(visiting);
    step(world);

    expect(visiting.served).toBe(false);
    expect(visiting.status).toBe('leaving');
    expect(world.savingsAccounts[0]?.balance).toBe(10_000);
    // Nothing moved: the funding sits split across vault and drawer, untouch ed.
    expect(world.ledger.balances['cash-branch-1']).toBe(10_000);
    expect(world.ledger.balances['cash-desk-item-1']).toBe(10_000);
    expect(world.customerFiguresToday.withdrawn).toBe(0);
  });
});
