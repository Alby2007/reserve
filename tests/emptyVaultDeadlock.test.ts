/**
 * Empty-vault cash-trip deadlock regression: the genuine replay evidence —
 * tellers ping-ponging on zero-draw morning refills all day while every
 * customer gave up. The behavioural correctness fix: vault-aware withdrawal
 * resolution (already present, pinned here), dispatch skip for pointless
 * refills, and the self-bootstrapping deposit economy restored.
 */
import { describe, expect, it } from 'vitest';
import { testPerson } from './helpers/people.js';
import { allocateResidentOwner } from './helpers/residents.js';
import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getBranchOpeningChecklist,
  getDeskCashBalance,
  getVaultCashBalance,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  DESK_CASH_FLOAT_PENCE,
  type World,
} from '@reserve/sim';

function send(world: World, command: Parameters<typeof applyCommand>[1]): void {
  applyCommand(world, command);
}

function twoTellerBank(seed = 9): World {
  const world = createWorld({ seed });
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 });
  send(world, { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 });
  send(world, { type: 'build.door', x: 4, y: 7 });
  send(world, { type: 'build.vault-door', x: 7, y: 4 });
  send(world, { type: 'build.door', x: 16, y: 5 });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' });
  send(world, { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' });
  send(world, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' });
  send(world, { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' });
  send(world, { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' });
  send(world, { type: 'room.assign', x: 9, y: 3, roomType: 'vault' });
  send(world, { type: 'room.assign', x: 16, y: 3, roomType: 'office' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'staff.hire', role: 'teller' });
  send(world, { type: 'branch.open' });
  // These tests are about the empty-vault bootstrap — a vault no order ever
  // fills. With the rule on in auto the first morning orders the band
  // midpoint and that state cannot happen, so the fixture switches the rule
  // off: the manual choice that still reaches it today.
  send(world, { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: 0 });
  return world;
}

/**
 * The genuine reproduced-replay bank: the exact command sequence the player
 * issued in the original evidence replay (seed 1510211912, high-street),
 * which ended at tick 3377 with both tellers ping-ponging all day. No cash
 * order was ever placed — the pure bootstrap scenario. Commands apply at
 * their original ticks; the world is returned right after branch.open.
 */
const REPLAY_COMMANDS: ReadonlyArray<readonly [number, Parameters<typeof applyCommand>[1]]> = [
  [106, { type: 'build.foundation', x: 1, y: 1, width: 8, height: 8 }],
  [140, { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' }],
  [187, { type: 'build.door', x: 1, y: 2, orientation: 'vertical' }],
  [250, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 3, facing: 'west' }],
  [263, { type: 'item.place', itemType: 'teller-counter', x: 3, y: 6, facing: 'west' }],
  [279, { type: 'item.place', itemType: 'chair', x: 2, y: 3, facing: 'east' }],
  [286, { type: 'item.place', itemType: 'chair', x: 2, y: 6, facing: 'east' }],
  [438, { type: 'build.foundation', x: 4, y: 8, width: 5, height: 5 }],
  [477, { type: 'build.bulldoze', x: 4, y: 9, width: 5, height: 4 }],
  [513, { type: 'build.foundation', x: 3, y: 8, width: 6, height: 6 }],
  [539, { type: 'room.assign', x: 5, y: 12, roomType: 'office' }],
  [716, { type: 'build.door', x: 7, y: 8, orientation: 'horizontal' }],
  [1017, { type: 'item.place', itemType: 'desk', x: 5, y: 11, facing: 'south' }],
  [1088, { type: 'item.place', itemType: 'chair', x: 6, y: 12, facing: 'north' }],
  [1131, { type: 'item.place', itemType: 'chair', x: 6, y: 10, facing: 'south' }],
  [1246, { type: 'item.place', itemType: 'filing-cabinet', x: 4, y: 9, facing: 'south' }],
  [1463, { type: 'item.place', itemType: 'filing-cabinet', x: 4, y: 12, facing: 'north' }],
  [1538, { type: 'build.foundation', x: 8, y: 6, width: 3, height: 3 }],
  [1569, { type: 'build.foundation', x: 8, y: 8, width: 3, height: 6 }],
  [1591, { type: 'build.demolish', x: 9, y: 8, width: 1, height: 1 }],
  [1613, { type: 'build.door', x: 8, y: 7, orientation: 'vertical' }],
  [1650, { type: 'build.vault-door', x: 10, y: 10, orientation: 'vertical' }],
  [1664, { type: 'build.door', x: 8, y: 10, orientation: 'vertical' }],
  [1710, { type: 'build.foundation', x: 10, y: 6, width: 4, height: 8 }],
  [1733, { type: 'room.assign', x: 11, y: 10, roomType: 'vault' }],
  [1793, { type: 'item.place', itemType: 'safe', x: 12, y: 7, facing: 'west' }],
  [1796, { type: 'item.place', itemType: 'safe', x: 12, y: 8, facing: 'west' }],
  [1823, { type: 'staff.hire', role: 'teller' }],
  [1829, { type: 'staff.hire', role: 'teller' }],
  [1843, { type: 'branch.open' }],
] as const;

function replayBank(): World {
  const world = createWorld({
    seed: 1510211912,
    startingCash: 15_000_000,
    plotId: 'high-street',
  });
  // The replay predates the auto cash default: the player never ordered cash
  // and the vault stayed empty. With the rule on in auto the first morning
  // after opening orders the band midpoint and the empty-vault bootstrap
  // these tests are about cannot happen — so the fixture switches the rule
  // off, the manual choice that still reaches this state today.
  send(world, { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: 0 });
  for (const [tick, command] of REPLAY_COMMANDS) {
    while (world.tick < tick) step(world);
    send(world, command);
  }
  return world;
}

function branchOf(world: World) {
  return world.branches[0];
}

function injectVaultCash(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test vault injection', [
    { accountId: vaultCashAccountId(branchOf(world)), amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function stepN(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i += 1) step(world);
}

describe('empty-vault deadlock', () => {
  it('replay scenario: the genuine replay bank does not ping-pong — tellers sit and serve', () => {
    const world = replayBank();
    // Step the same span the original evidence covered (opening to tick 3377).
    let tellerTripTicks = 0;
    while (world.tick < 3377) {
      step(world);
      tellerTripTicks += branchOf(world).staff.filter((s) => s.cashTrip !== undefined).length;
    }
    // The original evidence: both tellers in trip phases the whole day —
    // thousands of teller-trip ticks. With correct dispatch, an empty-vault
    // morning produces no refill trips at all; only brief organic overflow
    // trips may appear once deposits flow.
    expect(tellerTripTicks).toBeLessThan(200);
    // The replay ended with zero accounts; the fixed economy opens them.
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
  });

  it('dispatch skip: empty vault means no morning-refill trip is ever dispatched', () => {
    const world = replayBank();
    // A full day of operation with an empty vault: count morning-refill trips.
    let refillTripTicks = 0;
    while (world.tick < 3377) {
      step(world);
      refillTripTicks += branchOf(world).staff.filter(
        (s) => s.cashTrip?.kind === 'morning-refill',
      ).length;
    }
    expect(refillTripTicks).toBe(0);
  });

  it('zero-take completion: a refill dispatched before the vault emptied completes posting nothing', () => {
    const world = twoTellerBank();
    injectVaultCash(world, DESK_CASH_FLOAT_PENCE);
    let guard = 0;
    while (
      !branchOf(world).staff.some((s) => s.cashTrip?.kind === 'morning-refill') &&
      guard < 300
    ) {
      step(world);
      guard += 1;
    }
    expect(guard).toBeLessThan(300);
    const vaultAccount = vaultCashAccountId(branchOf(world));
    const balance: number = world.ledger.balances[vaultAccount] ?? 0;
    const drain = postTransaction(world.ledger, world.tick, 'External armored withdrawal', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(balance) },
      { accountId: vaultAccount, amount: toMoney(-balance) },
    ]);
    expect(drain.ok).toBe(true);
    expect(getVaultCashBalance(world, branchOf(world))).toBe(0);
    const transactionsBefore = world.ledger.transactions.length;
    stepN(world, 200);
    expect(branchOf(world).staff.every((s) => s.cashTrip === undefined)).toBe(true);
    const phantom = world.ledger.transactions
      .slice(transactionsBefore)
      .filter((t) => t.description.includes('drawn from vault'));
    expect(phantom).toHaveLength(0);
    expect(getVaultCashBalance(world, branchOf(world))).toBe(0);
  });

  it('partial take: vault holding less than the float yields exactly what exists', () => {
    const world = twoTellerBank();
    const partial = 12_000;
    injectVaultCash(world, partial);
    let guard = 0;
    while (
      !branchOf(world).staff.some((s) => s.cashTrip?.kind === 'morning-refill') &&
      guard < 300
    ) {
      step(world);
      guard += 1;
    }
    stepN(world, 200);
    expect(getVaultCashBalance(world, branchOf(world))).toBe(0);
    const desks = branchOf(world)
      .items.filter((i) => i.type === 'teller-counter')
      .map((i) => getDeskCashBalance(world, i.id) as number);
    expect(desks.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(partial);
    expect(desks.some((d) => d > 0)).toBe(true);
  });

  it('bootstrap end-to-end: no cash order, accounts open and the vault stocks organically', () => {
    const world = twoTellerBank();
    stepN(world, 4_000);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);
    expect(getVaultCashBalance(world, branchOf(world))).toBeGreaterThan(0);
  });

  it('checklist: suggested cash row present, never in missing, never gates opening', () => {
    const world = twoTellerBank();
    const before = getBranchOpeningChecklist(world, branchOf(world));
    const cashRow = before.items.find((item) => item.id === 'order-cash');
    expect(cashRow).toBeDefined();
    expect(cashRow?.required).toBe(false);
    expect(before.complete).toBe(true);
    expect(before.missing).not.toContain(cashRow?.text ?? '');
    expect(cashRow?.met).toBe(false);
    injectVaultCash(world, 100);
    const after = getBranchOpeningChecklist(world, branchOf(world));
    expect(after.items.find((item) => item.id === 'order-cash')?.met).toBe(true);
  });

  it('checklist: met while a cash order is pending even with an empty vault', () => {
    const world = twoTellerBank();
    send(world, { type: 'cash.order', amount: 500_000 });
    const checklist = getBranchOpeningChecklist(world, branchOf(world));
    expect(checklist.items.find((item) => item.id === 'order-cash')?.met).toBe(true);
    expect(checklist.complete).toBe(true);
  });

  it('fetch trip: partial vault cash draws only what exists, then refusal completes honestly', () => {
    const world = twoTellerBank(21);
    // An account with £100; the vault holds only £30 of it after draining.
    const opened = postTransaction(world.ledger, world.tick, 'Test savings deposit', [
      { accountId: vaultCashAccountId(branchOf(world)), amount: toMoney(10_000) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-10_000) },
    ]);
    expect(opened.ok).toBe(true);
    const owner1 = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: 'account-1',
      product: 'savings',
      openedDay: 1,
      residentId: owner1.id,
      person: { ...owner1.person },
      mood: 70,
      balance: toMoney(10_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    const drain = postTransaction(world.ledger, world.tick, 'Test reserve transfer', [
      { accountId: vaultCashAccountId(branchOf(world)), amount: toMoney(-7_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(7_000) },
    ]);
    expect(drain.ok).toBe(true);
    expect(getVaultCashBalance(world, branchOf(world))).toBe(3_000);
    // A withdrawer wants £50 at the first counter while a teller is seated.
    world.tick = 30;
    const teller = branchOf(world).staff.find((s) => s.role === 'teller')!;
    Object.assign(teller, { x: 5, y: 4, status: 'at-counter', counterId: 'item-1', paidDay: 1 });
    const visiting = {
      id: 'customer-1',
      x: 3,
      y: 4,
      status: 'queuing' as const,
      counterId: 'item-1',
      arrivedTick: 30,
      queueOrdinal: 1,
      waitedTicks: 0,
      patienceRemainingTicks: 4_000,
      serviceStartedTick: null,
      serviceDurationTicks: null,
      served: false,
      joinerLossCounted: false,
      visitType: 'savings-withdrawal' as const,
      product: 'savings' as const,
      accountId: 'account-1',
      borrowerId: null,
      residentId: null,
      person: testPerson(),
      transactionType: 'withdraw' as const,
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
      arrivalEnd: 'south' as const,
      departureEnd: null,
    };
    branchOf(world).customers.push(visiting);
    world.nextCustomerNumber = 2;
    world.nextCustomerQueueNumber = 2;
    let sawFetch = false;
    for (let i = 0; i < 600 && !visiting.served; i += 1) {
      step(world);
      if (teller.cashTrip?.kind === 'fetch') sawFetch = true;
    }
    expect(sawFetch).toBe(true);
    expect(visiting.served).toBe(true);
    // Only the £30 that existed moved — never the £50 requested — so the
    // withdrawal still cannot be covered and the refusal machinery completes.
    expect(world.savingsAccounts[0]?.balance).toBe(10_000);
    expect(world.customerFiguresToday.withdrawalsRefused).toBe(1);
    expect(world.customerFiguresToday.withdrawn).toBe(0);
    // Nothing phantom: total cash across vault+desks+hands never exceeds the £30.
    const desks = branchOf(world)
      .items.filter((i) => i.type === 'teller-counter')
      .map((i) => getDeskCashBalance(world, i.id) as number);
    expect(
      getVaultCashBalance(world, branchOf(world)) + desks.reduce((a, b) => a + b, 0),
    ).toBeLessThanOrEqual(3_000);
  });
});
