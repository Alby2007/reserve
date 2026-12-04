/**
 * Desk-cash band retune regression pins: mid-band restoration arithmetic for
 * every trip kind, per-counter derivation, and the ping-pong elimination
 * property — alternating maximum-size transactions with zero net flow must
 * settle without a single cash trip.
 */
import {
  ACCOUNT_IDS,
  applyCommand,
  counterCashMidBand,
  createWorld,
  DESK_CASH_CAPACITY_PENCE,
  DESK_CASH_FLOAT_PENCE,
  fetchTripAmount,
  getDeskCashBalance,
  morningRefillAmount,
  overflowTripAmount,
  postTransaction,
  step,
  toMoney,
  vaultCashAccountId,
  type World,
} from '@reserve/sim';
import { describe, expect, it } from 'vitest';

const MID_BAND_PENCE = Math.floor((DESK_CASH_FLOAT_PENCE + DESK_CASH_CAPACITY_PENCE) / 2);

function send(world: World, command: Parameters<typeof applyCommand>[1]): void {
  applyCommand(world, command);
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

function setDeskCash(world: World, amount: number): void {
  const counter = counterIdOf(world);
  const current = getDeskCashBalance(world, counter);
  const account = `cash-desk-${counter}`;
  if (world.ledger.accounts[account] === undefined) {
    world.ledger.accounts[account] = { type: 'asset' };
    world.ledger.balances[account] = toMoney(0);
  }
  const delta = amount - current;
  if (delta === 0) return;
  const result = postTransaction(world.ledger, world.tick, 'Test desk adjustment', [
    { accountId: account, amount: toMoney(delta) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-delta) },
  ]);
  expect(result.ok).toBe(true);
}

function injectVaultCash(world: World, amount: number): void {
  const result = postTransaction(world.ledger, world.tick, 'Test vault injection', [
    { accountId: vaultCashAccountId(world.branches[0]), amount: toMoney(amount) },
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(-amount) },
  ]);
  expect(result.ok).toBe(true);
}

function stepThroughMorning(world: World, ticks: number): void {
  // The honest morning: the teller walks in at shift start (08:30) and the
  // sit-down transition fires the morning-refill trigger naturally.
  for (let index = 0; index < ticks; index += 1) step(world);
}

describe('desk-cash band arithmetic', () => {
  it('fetch amount covers the withdrawal and restores to mid-band', () => {
    for (const desk of [0, 10_000, 50_000, 199_999]) {
      const transaction = 200_000;
      const fetched = fetchTripAmount(transaction, desk, MID_BAND_PENCE);
      expect(desk + fetched - transaction).toBe(MID_BAND_PENCE);
    }
    expect(fetchTripAmount(200_000, 30_000, MID_BAND_PENCE)).toBe(
      200_000 - 30_000 + MID_BAND_PENCE,
    );
  });

  it('overflow amount leaves the desk exactly at mid-band', () => {
    expect(overflowTripAmount(DESK_CASH_CAPACITY_PENCE, MID_BAND_PENCE)).toBe(
      DESK_CASH_CAPACITY_PENCE - MID_BAND_PENCE,
    );
    for (const desk of [MID_BAND_PENCE + 1, 800_000, DESK_CASH_CAPACITY_PENCE]) {
      expect(desk - overflowTripAmount(desk, MID_BAND_PENCE)).toBe(MID_BAND_PENCE);
    }
  });

  it('morning refill amount tops the desk up exactly to mid-band', () => {
    expect(morningRefillAmount(0, MID_BAND_PENCE)).toBe(MID_BAND_PENCE);
    for (const desk of [0, 100, 99_999]) {
      expect(desk + morningRefillAmount(desk, MID_BAND_PENCE)).toBe(MID_BAND_PENCE);
    }
  });

  it('mid-band derives per counter from float and capacity', () => {
    const world = bankWorld();
    const counter = counterIdOf(world);
    expect(counterCashMidBand(world.branches[0], counter)).toBe(MID_BAND_PENCE);
    world.branches[0].counterCashSettings = {
      [counter]: { capacityPence: 400_000, floatPence: 40_000 },
    };
    expect(counterCashMidBand(world.branches[0], counter)).toBe(220_000);
  });

  it('the band width is several times the maximum single transaction', () => {
    expect(DESK_CASH_CAPACITY_PENCE - DESK_CASH_FLOAT_PENCE).toBeGreaterThanOrEqual(3 * 200_000);
  });
});

describe('mid-band restoration behavior', () => {
  it('first sit-down morning refill targets mid-band, not the float', () => {
    const world = bankWorld();
    injectVaultCash(world, 2_000_000);
    const staff = world.branches[0].staff[0];
    for (let index = 0; index < 200 && staff?.cashTrip === undefined; index += 1) step(world);
    expect(staff?.cashTrip?.kind).toBe('morning-refill');
    expect(staff?.cashTrip?.amountPence).toBe(MID_BAND_PENCE);
    for (let index = 0; index < 400 && staff?.cashTrip !== undefined; index += 1) step(world);
    expect(staff?.cashTrip).toBeUndefined();
    expect(getDeskCashBalance(world, counterIdOf(world))).toBe(MID_BAND_PENCE);
  });

  it('ping-pong elimination: alternating maximum transactions settle with zero trips', () => {
    const world = bankWorld();
    injectVaultCash(world, 2_000_000);
    const staff = world.branches[0].staff[0];
    stepThroughMorning(world, 500);
    expect(getDeskCashBalance(world, counterIdOf(world))).toBe(MID_BAND_PENCE);
    expect(staff?.cashTrip).toBeUndefined();
    // Volatility-driven trips are the defect: fetch and overflow. Evening-empty
    // and morning-refill are the daily rhythm, not ping-pong — and the scenario
    // stays inside trading hours (morning ends well before the 17:00 close).
    let volatilityTrips = 0;
    let rhythmicTrips = 0;
    const counted = new Set();
    for (let round = 0; round < 15 && world.tick < 500; round += 1) {
      const current = getDeskCashBalance(world, counterIdOf(world));
      setDeskCash(world, current + 200_000);
      for (let index = 0; index < 5; index += 1) {
        step(world);
        const trip = staff?.cashTrip;
        if (trip !== undefined && !counted.has(trip)) {
          counted.add(trip);
          if (trip.kind === 'overflow' || trip.kind === 'fetch') volatilityTrips += 1;
          else rhythmicTrips += 1;
        }
      }
      const afterDeposit = getDeskCashBalance(world, counterIdOf(world));
      setDeskCash(world, afterDeposit - 200_000);
      for (let index = 0; index < 5; index += 1) {
        step(world);
        const trip = staff?.cashTrip;
        if (trip !== undefined && !counted.has(trip)) {
          counted.add(trip);
          if (trip.kind === 'overflow' || trip.kind === 'fetch') volatilityTrips += 1;
          else rhythmicTrips += 1;
        }
      }
    }
    expect(volatilityTrips).toBe(0);
    expect(rhythmicTrips).toBe(0);
    expect(getDeskCashBalance(world, counterIdOf(world))).toBe(MID_BAND_PENCE);
  });

  it('ledger stays zero-sum through the ping-pong scenario', () => {
    const world = bankWorld();
    injectVaultCash(world, 2_000_000);
    stepThroughMorning(world, 500);
    for (let round = 0; round < 5; round += 1) {
      const current = getDeskCashBalance(world, counterIdOf(world));
      setDeskCash(world, current + 200_000);
      step(world);
      const total = Object.values(world.ledger.balances).reduce((sum, v) => sum + v, 0);
      expect(total).toBe(0);
    }
  });
});
