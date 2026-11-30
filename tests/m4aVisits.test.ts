import { describe, expect, it } from 'vitest';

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
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 3, y: 4, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 17, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  return world;
}

function addAccount(world: World, id: string, balance: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test savings deposit', [
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(balance) },
    { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-balance) },
  ]);
  expect(result.ok).toBe(true);
  world.savingsAccounts.push({ id, balance: toMoney(balance), interestRemainder: 0 });
}

function customer(
  overrides: Partial<World['branches'][number]['customers'][number]>,
): World['branches'][number]['customers'][number] {
  return {
    id: 'customer-1',
    x: 5,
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
    visitType: 'holder',
    accountId: 'account-1',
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
    ...overrides,
  };
}

function staffedAtCounter(world: World): void {
  world.tick = 30;
  const teller = world.branches[0].staff[0];
  if (teller !== undefined) {
    Object.assign(teller, {
      x: 3,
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
  const result = postTransaction(world.ledger, world.tick, 'Test cash transfer', [
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

describe('M4a rate-driven visits', () => {
  it('raises applicant arrivals with the savings rate and uses first deposits in range', () => {
    const low = bankWorld(9);
    send(low, { type: 'savings.set-rate', rateBps: 0 });
    ticks(low, 570);

    const high = bankWorld(9);
    send(high, { type: 'savings.set-rate', rateBps: 1_000 });
    let sawFirstDeposit = false;
    ticks(high, 570, () => {
      for (const visiting of high.branches[0].customers) {
        if (visiting.visitType !== 'applicant') continue;
        sawFirstDeposit = true;
        expect(visiting.transactionAmount).toBeGreaterThanOrEqual(10_000);
        expect(visiting.transactionAmount).toBeLessThanOrEqual(200_000);
      }
    });

    expect(high.customerFiguresToday.arrived).toBeGreaterThan(low.customerFiguresToday.arrived);
    expect(sawFirstDeposit).toBe(true);
  });

  it.each([
    ['office', 16, 3],
    ['vault', 9, 3],
  ] as const)('counts applicants as lost without a valid %s', (_label, x, y) => {
    const world = bankWorld(12);
    send(world, { type: 'savings.set-rate', rateBps: 1_000 });
    send(world, { type: 'room.clear', x, y });
    ticks(world, 570);

    expect(world.customerFiguresToday.arrived).toBe(0);
    expect(world.branches[0].customers).toHaveLength(0);
    expect(world.customerFiguresToday.accountsLost).toBeGreaterThan(0);
  });

  it('counts unserved applicants inside towards the account maximum', () => {
    const world = bankWorld(13);
    send(world, { type: 'savings.set-rate', rateBps: 1_000 });
    send(world, { type: 'savings.set-account-limit', limit: 1 });
    world.branches[0].staff = [];
    world.branches[0].customers.push(
      customer({
        visitType: 'applicant',
        accountId: null,
        transactionType: 'open',
        transactionAmount: toMoney(10_000),
      }),
    );
    ticks(world, 570, () => {
      const insideApplicant = world.branches[0].customers.find(
        (visiting) => visiting.visitType === 'applicant',
      );
      if (insideApplicant !== undefined) {
        insideApplicant.status = 'queuing';
        insideApplicant.patienceRemainingTicks = 20;
        insideApplicant.served = false;
      }
    });

    expect(world.customerFiguresToday.arrived).toBe(0);
    expect(world.customerFiguresToday.accountsLost).toBeGreaterThan(0);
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
    return Array.from({ length: count }, () => holderTransaction(world, toMoney(balance)));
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

  it('closes below the rival rate and increases deposits above it', () => {
    const below = sample(0, 10_000, 1_000);
    const closures = below.filter((result) => result.type === 'close').length;
    expect(closures).toBeGreaterThan(140);
    expect(closures).toBeLessThan(260);
    expect(below.filter((result) => result.type === 'close')).toHaveLength(closures);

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
  it('refuses all of a withdrawal the vault cannot cover', () => {
    const world = bankWorld(21);
    addAccount(world, 'account-1', 10_000);
    const emptyVault = postTransaction(world.ledger, world.tick, 'Test reserve transfer', [
      { accountId: ACCOUNT_IDS.cash, amount: toMoney(-10_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(10_000) },
    ]);
    expect(emptyVault.ok).toBe(true);
    const visiting = customer({});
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
    const visiting = customer({});
    serve(world, visiting);

    expect(visiting.served).toBe(true);
    expect(world.savingsAccounts[0]?.balance).toBe(5_000);
    expect(world.ledger.balances[ACCOUNT_IDS.cash]).toBe(15_000);
    expect(world.customerFiguresToday.withdrawn).toBe(5_000);
  });

  it('closes an account and pays out its fixed arrival balance', () => {
    const world = bankWorld(23);
    addAccount(world, 'account-1', 10_000);
    moveCash(world, 10_000);
    const visiting = customer({ transactionType: 'close', transactionAmount: toMoney(10_000) });
    serve(world, visiting);

    expect(visiting.served).toBe(true);
    expect(world.savingsAccounts).toHaveLength(0);
    expect(world.customerFiguresToday.accountsClosed).toBe(1);
    expect(world.customerFiguresToday.withdrawn).toBe(10_000);
  });

  it('saves on every tick while a closing customer is served and leaves', () => {
    const world = bankWorld(25);
    addAccount(world, 'account-1', 10_000);
    world.nextSavingsAccountNumber = 2;
    moveCash(world, 10_000);
    const visiting = customer({ transactionType: 'close', transactionAmount: toMoney(10_000) });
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
    const visiting = customer({ x: 6, patienceRemainingTicks: 1 });
    staffedAtCounter(world);
    world.branches[0].customers.push(visiting);
    step(world);

    expect(visiting.served).toBe(false);
    expect(visiting.status).toBe('leaving');
    expect(world.savingsAccounts[0]?.balance).toBe(10_000);
    expect(world.ledger.balances[ACCOUNT_IDS.cash]).toBe(20_000);
    expect(world.customerFiguresToday.withdrawn).toBe(0);
  });
});
