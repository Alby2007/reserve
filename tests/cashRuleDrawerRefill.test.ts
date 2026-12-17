import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  createWorld,
  getDeskCashBalance,
  getDrawerCashBalance,
  getDrawerRefillDemandPence,
  getVaultCashBalance,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  deskCashAccountId,
  worldTimeAtTick,
  type Branch,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { paceBankCommands, send } from '../scripts/paceBank.ts';

function stepToTick(world: World, tick: number): SimEvent[] {
  const events: SimEvent[] = [];
  while (world.tick < tick) events.push(...step(world));
  return events;
}

function setVaultCash(world: World, branch: Branch, targetPence: number): void {
  const accountId = vaultCashAccountId(branch);
  const difference = targetPence - getVaultCashBalance(world, branch);
  const result = postTransaction(world.ledger, world.tick, 'Test vault cash adjustment', [
    { accountId, amount: toMoney(difference) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-difference) },
  ]);
  expect(result.ok).toBe(true);
}

function injectDeskCash(world: World, counterId: string, amountPence: number): void {
  const accountId = deskCashAccountId(counterId);
  world.ledger.accounts[accountId] ??= { type: 'asset' };
  world.ledger.balances[accountId] ??= toMoney(0);
  const result = postTransaction(world.ledger, world.tick, 'Test drawer cash injection', [
    { accountId, amount: toMoney(amountPence) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amountPence) },
  ]);
  expect(result.ok).toBe(true);
}

function prepareRuleMorning(world: World, vaultPence: number): void {
  const branch = world.branches[0];
  stepToTick(world, 1439);
  setVaultCash(world, branch, vaultPence);
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 800_000,
    maxVaultPence: 2_000_000,
    branchId: branch.id,
  });
}

function buildClosedBankWithTellers(tellerCount: number): World {
  const world = createWorld({ seed: 12, startingCash: 30_000_000 });
  for (const command of paceBankCommands(true, { tellerCount })) {
    if (command.type !== 'branch.open') send(world, command);
  }
  // The standing rule is a trading-hours service: it never acts before the
  // branch opens. These fixtures test the rule, so the branch is open for
  // them — assigned directly because opening validation is not what is
  // being tested, and the policy figures each test sets are manual, which
  // is what the rule acts on here.
  world.branches[0].opened = true;
  return world;
}

describe('standing cash rule drawer refills', () => {
  it('does not empty the vault when three drawers refill after the cash rule runs', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    stepToTick(world, 1439);
    expect(getDrawerCashBalance(world, branch)).toBe(0);
    setVaultCash(world, branch, 2_950_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 800_000,
      maxVaultPence: 2_000_000,
      branchId: branch.id,
    });

    stepToTick(world, 1560);

    expect(getVaultCashBalance(world, branch)).toBe(1_300_000);
  });

  it.each([
    {
      name: 'does nothing inside the refill-adjusted band',
      vaultAtEight: 2_950_000,
      eventType: 'none',
      amount: 0,
      target: 3_050_000,
      afterRefills: 1_300_000,
    },
    {
      name: 'collects down to the refill-adjusted midpoint',
      vaultAtEight: 6_000_000,
      eventType: 'cash.policy-collect',
      amount: 2_950_000,
      target: 3_050_000,
      afterRefills: 1_400_000,
    },
    {
      name: 'orders up to the refill-adjusted midpoint',
      vaultAtEight: 1_000_000,
      eventType: 'cash.policy-order',
      amount: 2_050_000,
      target: 3_050_000,
      afterRefills: 1_400_000,
    },
  ])('$name', ({ vaultAtEight, eventType, amount, target, afterRefills }) => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    prepareRuleMorning(world, vaultAtEight);

    const events = stepToTick(world, 1560);
    const policyEvents = events.filter(
      (event) => event.type === 'cash.policy-collect' || event.type === 'cash.policy-order',
    );

    if (eventType === 'none') {
      expect(policyEvents).toHaveLength(0);
    } else {
      expect(policyEvents).toHaveLength(1);
      expect(policyEvents[0]?.type).toBe(eventType);
      if (policyEvents[0]?.type === 'cash.policy-collect') {
        expect(policyEvents[0].amountPence).toBe(amount);
      }
      if (policyEvents[0]?.type === 'cash.policy-order') {
        expect(policyEvents[0].requestedPence).toBe(amount);
        expect(policyEvents[0].orderedPence).toBe(amount);
      }
      expect(policyEvents[0]?.targetPence).toBe(target);
    }
    expect(getVaultCashBalance(world, branch)).toBe(afterRefills);
  });

  it('counts only staffed counters when one counter is unstaffed', () => {
    const world = buildClosedBankWithTellers(2);
    const branch = world.branches[0];
    expect(branch.items.filter((item) => item.type === 'teller-counter')).toHaveLength(3);
    prepareRuleMorning(world, 2_950_000);

    expect(getDrawerRefillDemandPence(world, branch)).toBe(1_100_000);
    const events = stepToTick(world, 1560);

    expect(events.filter((event) => event.type.startsWith('cash.policy'))).toHaveLength(0);
    expect(getVaultCashBalance(world, branch)).toBe(1_850_000);
  });

  it('does not reserve refill cash for a drawer already above its minimum', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    stepToTick(world, 1439);
    const counter = branch.items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) return;
    injectDeskCash(world, counter.id, 200_000);
    setVaultCash(world, branch, 2_950_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 800_000,
      maxVaultPence: 2_000_000,
      branchId: branch.id,
    });

    expect(getDrawerRefillDemandPence(world, branch)).toBe(1_100_000);
    stepToTick(world, 1560);

    expect(getDeskCashBalance(world, counter.id)).toBe(200_000);
    expect(getVaultCashBalance(world, branch)).toBe(1_850_000);
  });

  it('does not reserve refill cash for a fired teller', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    const fired = branch.staff[2];
    expect(fired).toBeDefined();
    if (fired !== undefined) fired.fired = true;
    prepareRuleMorning(world, 2_950_000);

    expect(getDrawerRefillDemandPence(world, branch)).toBe(1_100_000);
    stepToTick(world, 1560);

    expect(getVaultCashBalance(world, branch)).toBe(1_850_000);
  });

  it('reports vault space when a full safe limits a policy order', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    stepToTick(world, 1439);
    setVaultCash(world, branch, 1_000_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 9_000_000,
      maxVaultPence: 10_000_000,
      branchId: branch.id,
    });
    const events = stepToTick(world, 1560);
    const order = events.find((event) => event.type === 'cash.policy-order');

    expect(order).toMatchObject({
      requestedPence: 10_150_000,
      orderedPence: 9_000_000,
      shortfallPence: 1_150_000,
      shortfallReason: 'vault-space',
    });
  });

  it('reports no safe when vault capacity is zero', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    prepareRuleMorning(world, 1_000_000);
    send(world, { type: 'asset.sell', x: 9, y: 3, branchId: branch.id });

    const events = stepToTick(world, 1560);
    const order = events.find((event) => event.type === 'cash.policy-order');

    expect(order).toMatchObject({
      orderedPence: 0,
      shortfallReason: 'no-safe',
    });
  });

  it('keeps bookings due on top of the refill-adjusted order target', () => {
    const world = buildClosedBankWithTellers(3);
    const branch = world.branches[0];
    stepToTick(world, 1439);
    setVaultCash(world, branch, 1_000_000);
    branch.withdrawalBookings.push({
      id: 'booking-refill-test',
      branchId: branch.id,
      accountId: 'account-refill-test',
      amountPence: toMoney(500_000),
      bookedDay: worldTimeAtTick(world.tick).day,
      collectDay: worldTimeAtTick(world.tick).day,
      close: false,
    });
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 800_000,
      maxVaultPence: 2_000_000,
      branchId: branch.id,
    });

    const events = stepToTick(world, 1560);
    const order = events.find((event) => event.type === 'cash.policy-order');

    expect(order).toMatchObject({
      requestedPence: 2_550_000,
      orderedPence: 2_550_000,
      targetPence: 3_550_000,
    });
    expect(getVaultCashBalance(world, branch)).toBe(1_900_000);
  });
});
