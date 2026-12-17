import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  currentFeeAppeal,
  deserialise,
  expectedJoiners,
  expectedLeavers,
  getProductDepositsBalance,
  getSavingsAccountMaximum,
  hashWorld,
  postTransaction,
  replay,
  serialise,
  step,
  toMoney,
  worldTimeAtTick,
  type Command,
  type CommandLogEntry,
  type DepositProduct,
  type World,
} from '@reserve/sim';
import { buildOperatingBranch, operatingBranchCommands, send } from './helpers/m5Branches.js';

function openWorld(seed = 5): World {
  const world = createWorld({ seed, startingCash: 80_000_000 });
  buildOperatingBranch(world, 'branch-1');
  return world;
}

function rejection(world: World, command: Command): string {
  const before = hashWorld(world);
  const events = applyCommand(world, command);
  expect(events).toHaveLength(1);
  expect(events[0]?.type).toBe('command.rejected');
  expect(hashWorld(world)).toBe(before);
  return events[0]?.type === 'command.rejected' ? events[0].reason : '';
}

function addAccount(
  world: World,
  id: string,
  product: DepositProduct,
  balance: number,
  leaving = false,
): void {
  const ledgerId = product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
  const deposit = postTransaction(world.ledger, world.tick, `Test ${product} deposit`, [
    { accountId: 'cash-branch-1', amount: toMoney(balance) },
    { accountId: ledgerId, amount: toMoney(-balance) },
  ]);
  expect(deposit.ok).toBe(true);
  // Fixture accounts belong to real register residents — nobody is invented.
  // Each allocation takes the next resident who does not already hold this
  // product in the fixture, so several accounts never collide on one person.
  const owner = world.town.residents.find(
    (resident) =>
      !world.savingsAccounts.some(
        (account) => account.residentId === resident.id && account.product === product,
      ),
  );
  if (owner === undefined) throw new Error('no free resident for fixture account');
  owner.bank = 'you';
  world.savingsAccounts.push({
    id,
    product,
    openedDay: worldTimeAtTick(world.tick).day,
    residentId: owner.id,
    person: owner.person,
    mood: 70,
    balance: toMoney(balance),
    interestRemainder: 0,
    cashPaidTodayPence: 0,
    lastPartMoveDay: null,
    leaving,
  });
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

describe('M6 services', () => {
  it('starts with savings and current accounts on, loans off, and can switch each service without changing customers', () => {
    expect(createWorld({ seed: 1 }).services).toEqual({
      savings: true,
      current: true,
      'personal-loans': false,
    });
    const world = openWorld(1);
    send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
    send(world, { type: 'service.set', service: 'current', enabled: true });
    send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
    send(world, { type: 'service.set', service: 'savings', enabled: false });
    expect(world.services).toEqual({ savings: false, current: true, 'personal-loans': true });
    expect(
      rejection(world, { type: 'service.set', service: 'mortgages', enabled: true } as never),
    ).toContain('service must be');
  });

  it('lets already scheduled joiners arrive after their service is switched off', () => {
    const world = openWorld(2);
    const switchedResident = world.town.residents.find(
      (resident) => resident.bank === 'castlegate',
    );
    if (switchedResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'savings',
        accountId: null,
        residentId: switchedResident.id,
        person: switchedResident.person,
        minute: 10 * 60,
      },
    ];
    send(world, { type: 'service.set', service: 'savings', enabled: false });
    stepToTick(world, 12 * 60 - 8 * 60);
    expect(world.savingsAccounts).toHaveLength(1);
    expect(world.savingsAccounts[0]?.product).toBe('savings');
  });

  it('spawns no loan applicants while personal loans are off', () => {
    const world = openWorld(3);
    send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
    for (let day = 0; day < 3; day += 1) stepToTick(world, world.tick + 1440);
    expect(world.loanFiguresToday.arrived + world.loanFiguresYesterday.arrived).toBe(0);
    expect(world.branches[0].customers.some((customer) => customer.visitType === 'loan')).toBe(
      false,
    );
  });
});

describe('M6 current accounts', () => {
  it('accepts fee steps from 0 to 300 and rejects invalid values atomically', () => {
    const world = createWorld({ seed: 4 });
    send(world, { type: 'current.set-fee', feePence: 0 });
    send(world, { type: 'current.set-fee', feePence: 300 });
    expect(world.currentAccountFeePence).toBe(300);
    expect(rejection(world, { type: 'current.set-fee', feePence: 275.5 } as never)).toContain(
      'multiple of 25 pence',
    );
    expect(rejection(world, { type: 'current.set-fee', feePence: 325 })).toContain('between 0');
  });

  it('charges a partial weekly fee at the seventh midnight and posts fee income', () => {
    const world = createWorld({ seed: 5 });
    addAccount(world, 'account-1', 'current', 75, true);
    stepToTick(world, 960 + 6 * 1440);
    expect(worldTimeAtTick(world.tick).day).toBe(8);
    expect(world.savingsAccounts[0]?.balance).toBe(0);
    expect(world.ledger.balances[ACCOUNT_IDS.currentDeposits]).toBe(0);
    expect(world.ledger.balances[ACCOUNT_IDS.feeIncome]).toBe(-75);
    expect(world.customerFiguresYesterday.feesCollected).toBe(75);
    stepToTick(world, 960 + 13 * 1440);
    expect(world.savingsAccounts[0]?.balance).toBe(0);
  });

  it('pays no interest and keeps current deposits in their own liability account', () => {
    const world = createWorld({ seed: 6 });
    addAccount(world, 'account-1', 'current', 10_000, true);
    addAccount(world, 'account-2', 'savings', 10_000, true);
    stepToTick(world, 960);
    const current = world.savingsAccounts.find((account) => account.product === 'current');
    const savings = world.savingsAccounts.find((account) => account.product === 'savings');
    expect(current?.balance).toBe(10_000);
    expect(savings?.balance).toBeGreaterThan(10_000);
    expect(getProductDepositsBalance(world, 'current')).toBe(10_000);
    expect(getProductDepositsBalance(world, 'savings')).toBe(savings?.balance);
  });

  it('uses the current product for first deposits and counter service', () => {
    const world = openWorld(7);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    const joinerResident = world.town.residents.find((resident) => resident.bank === 'castlegate');
    if (joinerResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'current',
        accountId: null,
        residentId: joinerResident.id,
        person: joinerResident.person,
        minute: 10 * 60,
      },
    ];
    stepToTick(world, 12 * 60 - 8 * 60);
    expect(world.savingsAccounts).toHaveLength(1);
    expect(world.savingsAccounts[0]?.product).toBe('current');
    expect(world.savingsAccounts[0]?.balance).toBeGreaterThanOrEqual(5_000);
    expect(world.savingsAccounts[0]?.balance).toBeLessThanOrEqual(80_000);
    expect(getProductDepositsBalance(world, 'current')).toBe(world.savingsAccounts[0]?.balance);
  });

  it.each([
    [0, 1.4],
    [100, 1],
    [300, 0.2],
  ])('gives current price part %s => %s', (fee, expected) => {
    expect(currentFeeAppeal(fee, 100)).toBeCloseTo(expected, 8);
  });
});

describe('M6 product town rules', () => {
  it('expects eight joiners for each enabled deposit product on the edge plot', () => {
    const world = openWorld(8);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    expect(expectedJoiners(world, 'savings')).toBeCloseTo(8, 8);
    expect(expectedJoiners(world, 'current')).toBeCloseTo(8, 8);
  });

  it('stops joiners for a disabled product but keeps leavers for that product', () => {
    const world = openWorld(9);
    send(world, { type: 'service.set', service: 'current', enabled: false });
    // Savings off too: with it on, organic savers join during the day and their
    // own leaver visits would noise the current-only check below — the claim
    // here is about the disabled product, not about savings.
    send(world, { type: 'service.set', service: 'savings', enabled: false });
    for (let index = 1; index <= 20; index += 1) {
      addAccount(world, `account-${index}`, 'current', 1_000);
    }
    world.town.trust = 0;
    expect(expectedJoiners(world, 'current')).toBe(0);
    expect(expectedLeavers(world, 'current')).toBeGreaterThan(0);
    // Sample at five midnights rather than one: the nightly leaver roll is a
    // draw, a quiet first night must not fail the test, and a leaver who
    // closes out during the day is gone from the accounts by the next
    // midnight — so the sightings accumulate across the nights.
    let sawLeaving = false;
    let sawCurrentLeaverVisit = false;
    for (let night = 0; night < 5; night += 1) {
      stepToTick(world, 960 + night * 1440);
      sawLeaving = sawLeaving || world.savingsAccounts.some((account) => account.leaving);
      sawCurrentLeaverVisit =
        sawCurrentLeaverVisit ||
        world.town.pendingVisits.some(
          (visit) => visit.kind === 'leaver' && visit.product === 'current',
        );
      expect(
        world.town.pendingVisits.every(
          (visit) => visit.kind !== 'leaver' || visit.product === 'current',
        ),
      ).toBe(true);
    }
    expect(sawLeaving).toBe(true);
    expect(sawCurrentLeaverVisit).toBe(true);
  });

  it('counts both products against the account limit', () => {
    const world = openWorld(10);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    send(world, { type: 'savings.set-account-limit', limit: 1 });
    addAccount(world, 'account-1', 'savings', 10_000);
    const capacityResident = world.town.residents.find(
      (resident) => resident.bank === 'castlegate',
    );
    if (capacityResident === undefined) throw new Error('no Castlegate resident');
    world.town.pendingVisits = [
      {
        kind: 'joiner',
        product: 'current',
        accountId: null,
        residentId: capacityResident.id,
        person: capacityResident.person,
        minute: 10 * 60,
      },
    ];
    expect(getSavingsAccountMaximum(world)).toBe(1);
    stepToTick(world, 12 * 60 - 8 * 60);
    expect(world.savingsAccounts).toHaveLength(1);
    expect(world.customerFiguresToday.accountsLost).toBe(1);
  });

  it('gives current accounts weekly cash visits and savings rare big withdrawals', () => {
    const world = openWorld(11);
    send(world, { type: 'service.set', service: 'current', enabled: true });
    for (let index = 1; index <= 50; index += 1) {
      addAccount(world, `savings-${index}`, 'savings', 50_000);
      addAccount(world, `current-${index}`, 'current', 50_000);
    }
    const byType = new Map<string, number>();
    const seen = new Set<string>();
    for (let tick = 0; tick < 1440 * 14; tick += 1) {
      step(world);
      for (const customer of world.branches[0].customers) {
        if (seen.has(customer.id)) continue;
        seen.add(customer.id);
        if (
          customer.visitType === 'cash-draw' ||
          customer.visitType === 'cash-payin' ||
          customer.visitType === 'savings-withdrawal'
        ) {
          byType.set(customer.visitType, (byType.get(customer.visitType) ?? 0) + 1);
        }
      }
    }
    // Cash for the week is weekly or twice-monthly per livelihood: 50 current
    // accounts over a fortnight should draw in the dozens, while 50 savings
    // accounts of £500 produce a big withdrawal only now and then.
    const draws = byType.get('cash-draw') ?? 0;
    const savingsWithdrawals = byType.get('savings-withdrawal') ?? 0;
    expect(draws).toBeGreaterThan(30);
    expect(draws).toBeLessThan(150);
    expect(savingsWithdrawals).toBeLessThan(draws / 4);
  });
});

describe('M6 save and replay', () => {
  it('round-trips services, current accounts, fee income and product town state', () => {
    const world = createWorld({ seed: 12 });
    send(world, { type: 'service.set', service: 'current', enabled: true });
    send(world, { type: 'current.set-fee', feePence: 150 });
    addAccount(world, 'account-999', 'current', 75, true);
    world.nextSavingsAccountNumber = 1_000;
    stepToTick(world, 960 + 6 * 1440);
    const restored = deserialise(serialise(world));
    expect(restored.services.current).toBe(true);
    expect(restored.currentAccountFeePence).toBe(150);
    expect(restored.savingsAccounts[0]?.product).toBe('current');
    expect(restored.customerFiguresYesterday.feesCollected).toBe(75);
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('replays service and fee commands to the same hash', () => {
    const config = { seed: 13, startingCash: 80_000_000 };
    const commands: Command[] = [
      ...operatingBranchCommands('branch-1'),
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'current.set-fee', feePence: 175 },
    ];
    const commandLog: CommandLogEntry[] = commands.map((command) => ({ tick: 0, command }));
    const manual = createWorld(config);
    for (const entry of commandLog) send(manual, entry.command);
    stepToTick(manual, 1_000);
    const replayed = replay(config, commandLog, 1_000);
    expect(replayed.hash).toBe(hashWorld(manual));
    expect(replayed.world.services.current).toBe(true);
    expect(replayed.world.currentAccountFeePence).toBe(175);
  });
});
