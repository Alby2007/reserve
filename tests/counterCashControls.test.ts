/**
 * Player-facing desk-cash controls: command validation, coherence rules,
 * live-edit edge behavior, and serialization round-trips for per-counter
 * capacity/float settings.
 */
import {
  applyCommand,
  counterCashCapacity,
  counterCashFloat,
  counterCashMidBand,
  createWorld,
  deserialise,
  DESK_CASH_CAPACITY_PENCE,
  DESK_CASH_FLOAT_PENCE,
  getDeskCashBalance,
  hashWorld,
  serialise,
  step,
  toMoney,
  COUNTER_CASH_CAPACITY_STEP_PENCE,
  COUNTER_CASH_FLOAT_STEP_PENCE,
  MAX_COUNTER_CASH_CAPACITY_PENCE,
  MIN_COUNTER_CASH_CAPACITY_PENCE,
  postTransaction,
  ACCOUNT_IDS,
  type World,
} from '@reserve/sim';
import { describe, expect, it } from 'vitest';

function send(world: World, command: Parameters<typeof applyCommand>[1]) {
  return applyCommand(world, command);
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

function counterIdOf(world: World): string {
  const counter = world.branches[0].items.find((item) => item.type === 'teller-counter');
  expect(counter).toBeDefined();
  return counter?.id ?? '';
}

function rejectionOf(events: ReturnType<typeof applyCommand>): string | undefined {
  return events.find((event) => event.type === 'command.rejected')?.reason;
}

describe('counter.set-cash-band validation', () => {
  it('applies valid settings that govern the derivation', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const events = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 2_000_000,
      floatPence: 200_000,
    });
    expect(rejectionOf(events)).toBeUndefined();
    expect(counterCashCapacity(world.branches[0], counterId)).toBe(2_000_000);
    expect(counterCashFloat(world.branches[0], counterId)).toBe(200_000);
    expect(counterCashMidBand(world.branches[0], counterId)).toBe(1_100_000);
  });

  it('rejects capacity below the minimum without mutating', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const events = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: MIN_COUNTER_CASH_CAPACITY_PENCE - COUNTER_CASH_CAPACITY_STEP_PENCE,
      floatPence: 0,
    });
    expect(rejectionOf(events)).toMatch(/multiple of/);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
  });

  it('rejects capacity above the maximum without mutating', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const events = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: MAX_COUNTER_CASH_CAPACITY_PENCE + COUNTER_CASH_CAPACITY_STEP_PENCE,
      floatPence: 0,
    });
    expect(rejectionOf(events)).toMatch(/multiple of/);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
  });

  it('rejects non-step capacities and floats', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const badCapacity = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_001,
      floatPence: 0,
    });
    expect(rejectionOf(badCapacity)).toMatch(/multiple of/);
    const badFloat = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_000,
      floatPence: 501,
    });
    expect(rejectionOf(badFloat)).toMatch(/multiple of/);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
  });

  it('rejects float at or above capacity — the band must have positive width', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const atCapacity = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_000,
      floatPence: 1_000_000,
    });
    expect(rejectionOf(atCapacity)).toMatch(/below capacity/);
    const above = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_000,
      floatPence: 1_100_000,
    });
    expect(rejectionOf(above)).toMatch(/below capacity/);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
  });

  it('rejects negative float without mutating', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const events = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_000,
      floatPence: -COUNTER_CASH_FLOAT_STEP_PENCE,
    });
    expect(rejectionOf(events)).toMatch(/non-negative/);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
  });

  it('rejects unknown counters and non-counter items', () => {
    const world = bankWorld();
    const unknown = send(world, {
      type: 'counter.set-cash-band',
      counterId: 'item-999',
      capacityPence: 1_000_000,
      floatPence: 100_000,
    });
    expect(rejectionOf(unknown)).toMatch(/no teller counter/);
    const chair = world.branches[0].items.find((item) => item.type === 'chair');
    expect(chair).toBeDefined();
    const notCounter = send(world, {
      type: 'counter.set-cash-band',
      counterId: chair?.id ?? '',
      capacityPence: 1_000_000,
      floatPence: 100_000,
    });
    expect(rejectionOf(notCounter)).toMatch(/no teller counter/);
  });

  it('float zero is valid — a counter may run without a minimum', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    const events = send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_000_000,
      floatPence: 0,
    });
    expect(rejectionOf(events)).toBeUndefined();
    expect(counterCashFloat(world.branches[0], counterId)).toBe(0);
  });
});

describe('live-edit edge behavior', () => {
  it('shrinking capacity below desk cash spawns no forced trip — overflow logic drains it', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    // Fund the desk at the default mid-band, then tighten capacity below it.
    const deskAccount = `cash-desk-${counterId}`;
    world.ledger.accounts[deskAccount] = { type: 'asset' };
    world.ledger.balances[deskAccount] = toMoney(0);
    const injection = postTransaction(world.ledger, world.tick, 'Test desk funding', [
      { accountId: deskAccount, amount: toMoney(550_000) },
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-550_000) },
    ]);
    expect(injection.ok).toBe(true);
    const before = getDeskCashBalance(world, counterId);
    expect(before).toBe(550_000);
    send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 400_000,
      floatPence: 100_000,
    });
    // The settings command itself moves no money: the desk simply sits
    // over-capacity. Nothing is destroyed, nothing swept, no trip conjured.
    expect(getDeskCashBalance(world, counterId)).toBe(550_000);
    const staff = world.branches[0].staff[0];
    expect(staff?.cashTrip).toBeUndefined();
    // What emerges downstream is the ordinary overflow rule: the seated teller
    // sees desk cash at or above the new capacity and ferries the excess above
    // the NEW mid-band (250k) — exactly the routine continuous trigger.
    for (let index = 0; index < 200 && staff?.cashTrip === undefined; index += 1) step(world);
    expect(staff?.cashTrip?.kind).toBe('overflow');
    expect(staff?.cashTrip?.amountPence).toBe(550_000 - 250_000);
  });
});

describe('serialization', () => {
  it('per-counter settings round-trip byte-identically', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    send(world, {
      type: 'counter.set-cash-band',
      counterId,
      capacityPence: 1_500_000,
      floatPence: 150_000,
    });
    for (let index = 0; index < 30; index += 1) step(world);
    const restored = deserialise(serialise(world));
    expect(hashWorld(restored)).toBe(hashWorld(world));
    expect(restored.branches[0].counterCashSettings?.[counterId]).toEqual({
      capacityPence: 1_500_000,
      floatPence: 150_000,
    });
  });

  it('absent settings keep the defaults — pre-controls saves are unaffected', () => {
    const world = bankWorld();
    const counterId = counterIdOf(world);
    expect(world.branches[0].counterCashSettings?.[counterId]).toBeUndefined();
    expect(counterCashCapacity(world.branches[0], counterId)).toBe(DESK_CASH_CAPACITY_PENCE);
    expect(counterCashFloat(world.branches[0], counterId)).toBe(DESK_CASH_FLOAT_PENCE);
  });
});
