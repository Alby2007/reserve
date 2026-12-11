import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  createWorld,
  deskCashAccountId,
  getYourMoneyBalance,
  getVaultCashBalance,
  postTransaction,
  RUSH_DELIVERY_FEE_PENCE,
  step,
  toMoney,
  TRANSIT_FEE_PENCE,
  vaultCashAccountId,
  type Command,
  type World,
} from '@reserve/sim';
import {
  applyCommand,
  startCashTrip,
  morningRefillAmount,
  counterCashMidBand,
  getDeskCashBalance,
} from '@reserve/sim';
import { buildPaceBank } from '../scripts/paceBank.ts';

function send(world: World, command: Command): void {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) throw new Error(`${command.type}: ${rejection.reason}`);
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

function buildBank(): World {
  const world = createWorld({ seed: 21, startingCash: 30_000_000 });
  buildPaceBank(world, true, { tellerCount: 1 });
  return world;
}

function injectCash(world: World, accountId: string, amountPence: number): void {
  world.ledger.accounts[accountId] ??= { type: 'asset' };
  world.ledger.balances[accountId] ??= toMoney(0);
  const result = postTransaction(world.ledger, world.tick, 'Test cash injection', [
    { accountId, amount: toMoney(amountPence) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amountPence) },
  ]);
  expect(result.ok).toBe(true);
}

describe('regulator pre-checks: cash movement and your money', () => {
  it('keeps your money unchanged by cash movement itself, apart from explicit transit fees', () => {
    const world = buildBank();
    const branch = world.branches[0];
    const initial = getYourMoneyBalance(world);

    send(world, { type: 'cash.order', amount: 100_000, branchId: branch.id });
    expect(getYourMoneyBalance(world)).toBe(initial);
    world.tick = 1439;
    stepToTick(world, 1440);
    expect(getVaultCashBalance(world, branch)).toBeGreaterThan(0);
    expect(getYourMoneyBalance(world)).toBe(initial - TRANSIT_FEE_PENCE);

    const beforeRush = getYourMoneyBalance(world);
    send(world, { type: 'cash.rush-order', amountPence: 10_000, branchId: branch.id });
    expect(getYourMoneyBalance(world)).toBe(beforeRush - RUSH_DELIVERY_FEE_PENCE);
    const arrival = branch.rushDelivery?.arrivesAtTick;
    expect(arrival).toBeDefined();
    if (arrival !== undefined) world.tick = arrival - 1;
    step(world);
    expect(getYourMoneyBalance(world)).toBe(beforeRush - RUSH_DELIVERY_FEE_PENCE);

    const beforeCollection = getYourMoneyBalance(world);
    send(world, { type: 'cash.collect', amount: 50_000, branchId: branch.id });
    expect(getYourMoneyBalance(world)).toBe(beforeCollection);
    world.tick = 2879;
    stepToTick(world, 2880);
    expect(getYourMoneyBalance(world)).toBe(beforeCollection - TRANSIT_FEE_PENCE);
    const beforeMidnight = getYourMoneyBalance(world);
    world.tick = 3839;
    stepToTick(world, 3840);
    expect(getYourMoneyBalance(world)).toBeGreaterThanOrEqual(beforeMidnight);
  });

  it('keeps your money unchanged through a drawer refill and increases it by proceeds when a counter is sold', () => {
    const world = buildBank();
    const branch = world.branches[0];
    const counter = branch.items.find((item) => item.type === 'teller-counter');
    expect(counter).toBeDefined();
    if (counter === undefined) return;
    injectCash(world, vaultCashAccountId(branch), 600_000);
    const before = getYourMoneyBalance(world);

    const staff = branch.staff[0];
    const chair = branch.items.find(
      (item) => item.type === 'chair' && item.x === 5 && item.y === 4,
    );
    expect(staff).toBeDefined();
    expect(chair).toBeDefined();
    if (staff === undefined || chair === undefined) return;
    world.tick = 120;
    staff.x = chair.x;
    staff.y = chair.y;
    staff.status = 'at-counter';
    staff.counterId = counter.id;
    staff.paidDay = 1;
    staff.path = [];
    const refill = morningRefillAmount(
      getDeskCashBalance(world, counter.id),
      counterCashMidBand(branch, counter.id),
    );
    expect(startCashTrip(world, branch, staff, 'morning-refill', refill)).toBe(true);
    for (let index = 0; index < 400 && staff.cashTrip !== undefined; index += 1) step(world);
    expect(staff.cashTrip).toBeUndefined();
    expect(world.ledger.balances[deskCashAccountId(counter.id)] ?? 0).toBeGreaterThan(0);
    expect(getYourMoneyBalance(world)).toBe(before);

    send(world, { type: 'asset.sell', x: counter.x, y: counter.y, branchId: branch.id });
    expect(getYourMoneyBalance(world)).toBeGreaterThan(before);
  });
});

describe('regulator pre-checks: ways out remain player controls', () => {
  it('accepts stopping lending, firing staff, selling items, and changing rates and fees', () => {
    const world = buildBank();
    const branch = world.branches[0];
    const teller = branch.staff[0];
    const counter = branch.items.find((item) => item.type === 'teller-counter');
    expect(teller).toBeDefined();
    expect(counter).toBeDefined();
    if (teller === undefined || counter === undefined) return;

    send(world, { type: 'service.set', service: 'personal-loans', enabled: false });
    send(world, { type: 'staff.fire', staffId: teller.id, branchId: branch.id });
    send(world, { type: 'asset.sell', x: counter.x, y: counter.y, branchId: branch.id });
    send(world, { type: 'savings.set-rate', rateBps: 100 });
    send(world, { type: 'current.set-fee', feePence: 0 });

    expect(world.services['personal-loans']).toBe(false);
    expect(branch.staff.some((staff) => staff.id === teller.id && !staff.fired)).toBe(false);
    expect(branch.items.some((item) => item.id === counter.id)).toBe(false);
    expect(world.savingsRateBps).toBe(100);
    expect(world.currentAccountFeePence).toBe(0);
  });
});
