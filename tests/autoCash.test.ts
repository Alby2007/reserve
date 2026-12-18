import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  autoCashBandPence,
  createWorld,
  deserialise,
  getBranchVaultCashCapacity,
  getVaultCashBalance,
  hashWorld,
  serialise,
  step,
  suggestedNoticeThresholdPence,
  toMoney,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command): SimEvent[] {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined && rejection.type === 'command.rejected') {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function stepToTick(world: World, tick: number): SimEvent[] {
  const events: SimEvent[] = [];
  while (world.tick < tick) events.push(...step(world));
  return events;
}

function buildVault(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 1, y: 3 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
}

/** An open branch with one safe, the default auto cash state untouched. */
function createOpenVaultedWorld(seed = 7): World {
  const world = createWorld({ seed });
  world.branches[0].opened = true;
  buildVault(world);
  return world;
}

function transitFeesPaid(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
}

/** Tick of the 08:00 cash cycle on the given day. Tick 0 is 08:00 day 1, so
 * day N's cycle is tick (N - 1) * 1440 — and because the world starts at tick
 * 0, the day-1 cycle only ever runs for a world stepped into it, never for
 * one standing at creation. */
function cycleTickOfDay(day: number): number {
  return (day - 1) * 1440;
}

describe('autoCashBandPence formula', () => {
  // One real safe: £100,000 of capacity. The formula reads capacity through
  // the vault derivation, so the fixture builds it for real.
  function branchWith(historyPence: number[]): World['branches'][0] {
    const world = createWorld({ seed: 7 });
    buildVault(world);
    const branch = world.branches[0];
    expect(getBranchVaultCashCapacity(branch)).toBe(VAULT_CAPACITY_PER_SAFE_PENCE);
    branch.withdrawnHistoryPence = historyPence.map((pence) => toMoney(pence));
    return branch;
  }

  it('gives the £3,000-£6,000 floor band with no recorded history', () => {
    const band = autoCashBandPence(branchWith([]));
    expect(band.minVaultPence).toBe(300_000);
    expect(band.maxVaultPence).toBe(600_000);
  });

  it('rounds a £3,120 busy day up to a £3,500-£7,000 band', () => {
    const band = autoCashBandPence(branchWith([312_000]));
    expect(band.minVaultPence).toBe(350_000);
    expect(band.maxVaultPence).toBe(700_000);
  });

  it('caps the minimum at half the vault capacity', () => {
    // One safe is £100,000 of capacity: a £60,000 busy day would want a
    // £60,000 minimum, but half the capacity is £50,000.
    const band = autoCashBandPence(branchWith([6_000_000]));
    expect(getBranchVaultCashCapacity(branchWith([]))).toBe(VAULT_CAPACITY_PER_SAFE_PENCE);
    expect(band.minVaultPence).toBe(5_000_000);
    expect(band.maxVaultPence).toBe(10_000_000);
  });

  it('caps the maximum at the vault capacity', () => {
    // The minimum sits at the half-capacity cap, so twice it would reach past
    // the capacity: the maximum is the capacity itself.
    const band = autoCashBandPence(branchWith([5_500_000]));
    expect(band.minVaultPence).toBe(5_000_000);
    expect(band.maxVaultPence).toBe(VAULT_CAPACITY_PER_SAFE_PENCE);
  });

  it('takes the busiest day, not the total, of the seven', () => {
    const band = autoCashBandPence(branchWith([100_000, 312_000, 150_000]));
    expect(band.minVaultPence).toBe(350_000);
  });
});

describe('weekly auto re-read', () => {
  it('moves the band only at the weekly 08:00 check, with one event', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    // Mid-week before the day-8 check the band is still the floor band.
    stepToTick(world, cycleTickOfDay(5));
    expect(branch.cashPolicy.minVaultPence).toBe(300_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(600_000);
    // A £4,000 busy day as the most recent completed day, written just before
    // the check. The history rolls newest-last with the oldest shifted off,
    // so a wholesale write close to the check is what keeps a fixture entry
    // inside the seven-entry window.
    branch.withdrawnHistoryPence = [toMoney(400_000)];
    // Across the day-8 08:00 cycle the band becomes the formula's.
    const events = stepToTick(world, cycleTickOfDay(8) + 1);
    expect(branch.cashPolicy.minVaultPence).toBe(400_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(800_000);
    const bandEvents = events.filter((event) => event.type === 'cash.policy-auto-band');
    expect(bandEvents).toHaveLength(1);
    expect(bandEvents[0]).toMatchObject({
      branchId: branch.id,
      minVaultPence: 400_000,
      maxVaultPence: 800_000,
      busiestDayPence: 400_000,
    });
  });

  it('emits nothing on a week where the band does not move', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    // No history: the formula gives the floor band the branch already carries.
    const events = stepToTick(world, cycleTickOfDay(8) + 1);
    expect(branch.cashPolicy.minVaultPence).toBe(300_000);
    expect(events.filter((event) => event.type === 'cash.policy-auto-band')).toHaveLength(0);
  });

  it('brings the band back down when the big day rolls out of the window', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    stepToTick(world, cycleTickOfDay(7));
    branch.withdrawnHistoryPence = [toMoney(400_000)];
    stepToTick(world, cycleTickOfDay(8) + 1);
    expect(branch.cashPolicy.minVaultPence).toBe(400_000);
    // From the day-8 check to the day-15 check exactly seven midnights pass,
    // each rolling a quiet day in at the end and shifting the oldest off —
    // the big day genuinely leaves the seven-entry window.
    const events = stepToTick(world, cycleTickOfDay(15) + 1);
    // No busy day left in the window: the band comes back down to the floor.
    expect(branch.cashPolicy.minVaultPence).toBe(300_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(600_000);
    expect(events.filter((event) => event.type === 'cash.policy-auto-band')).toHaveLength(1);
  });
});

describe('editing takes over', () => {
  it('keeps a manual band exactly as set across weekly checks', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 100_000,
      maxVaultPence: 200_000,
    });
    expect(branch.cashPolicy.auto).toBe(false);
    // Withdrawals far above the manual band, written into the window just
    // before the checks so the rollover cannot shift them off.
    stepToTick(world, cycleTickOfDay(14));
    branch.withdrawnHistoryPence = [toMoney(900_000)];
    stepToTick(world, cycleTickOfDay(15) + 1);
    expect(branch.cashPolicy.minVaultPence).toBe(100_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(200_000);
  });

  it('keeps a manual notice threshold exactly as set across weekly checks', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, { type: 'cash.set-notice-threshold', enabled: true, thresholdPence: 500_000 });
    expect(branch.noticeThreshold.auto).toBe(false);
    stepToTick(world, cycleTickOfDay(15) + 1);
    expect(branch.noticeThreshold.thresholdPence).toBe(500_000);
  });

  it('leaves notices auto and moving when only the band goes manual', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 100_000,
      maxVaultPence: 200_000,
    });
    expect(branch.cashPolicy.auto).toBe(false);
    expect(branch.noticeThreshold.auto).toBe(true);
    // Give the town balances whose 90th percentile is far from £2,000, so a
    // moving threshold is observable. Direct account fixtures stand in for
    // real depositors; the threshold selector reads only balances.
    for (let index = 0; index < 10; index += 1) {
      world.savingsAccounts.push({
        id: `acct-${index}`,
        branchId: branch.id,
        holderId: `resident-${index}`,
        balance: toMoney(1_000_000),
        openedDay: 1,
      } as never);
    }
    const before = branch.noticeThreshold.thresholdPence;
    stepToTick(world, cycleTickOfDay(8) + 1);
    expect(branch.noticeThreshold.thresholdPence).toBe(suggestedNoticeThresholdPence(world));
    expect(branch.noticeThreshold.thresholdPence).not.toBe(before);
    expect(branch.noticeThreshold.auto).toBe(true);
  });

  it('stays off when the player switches the rule off', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: 0 });
    stepToTick(world, cycleTickOfDay(14));
    branch.withdrawnHistoryPence = [toMoney(900_000)];
    stepToTick(world, cycleTickOfDay(15) + 1);
    expect(branch.cashPolicy.enabled).toBe(false);
    expect(branch.cashPolicy.auto).toBe(false);
  });
});

describe('cash.use-auto', () => {
  it('restores the band to auto and recomputes immediately', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 100_000,
      maxVaultPence: 200_000,
    });
    // Mid-week: the recompute must not wait for the weekly check.
    stepToTick(world, cycleTickOfDay(4));
    branch.withdrawnHistoryPence = [toMoney(400_000)];
    send(world, { type: 'cash.use-auto', setting: 'cash-policy' });
    expect(branch.cashPolicy.auto).toBe(true);
    expect(branch.cashPolicy.enabled).toBe(true);
    expect(branch.cashPolicy.minVaultPence).toBe(400_000);
    expect(branch.cashPolicy.maxVaultPence).toBe(800_000);
  });

  it('restores notices to auto and recomputes immediately', () => {
    const world = createOpenVaultedWorld();
    const branch = world.branches[0];
    send(world, { type: 'cash.set-notice-threshold', enabled: false, thresholdPence: 500_000 });
    for (let index = 0; index < 10; index += 1) {
      world.savingsAccounts.push({
        id: `acct-${index}`,
        branchId: branch.id,
        holderId: `resident-${index}`,
        balance: toMoney(1_000_000),
        openedDay: 1,
      } as never);
    }
    send(world, { type: 'cash.use-auto', setting: 'notice-threshold' });
    expect(branch.noticeThreshold.auto).toBe(true);
    expect(branch.noticeThreshold.enabled).toBe(true);
    expect(branch.noticeThreshold.thresholdPence).toBe(suggestedNoticeThresholdPence(world));
  });
});

describe('new game defaults and the unopened edge cases', () => {
  it('starts a new game with the rule and notices enabled in auto', () => {
    const world = createWorld({ seed: 1 });
    expect(world.branches[0].cashPolicy).toEqual({
      enabled: true,
      auto: true,
      minVaultPence: 300_000,
      maxVaultPence: 600_000,
    });
    expect(world.branches[0].noticeThreshold.enabled).toBe(true);
    expect(world.branches[0].noticeThreshold.auto).toBe(true);
  });

  it('orders nothing and charges no fee before the branch opens', () => {
    const world = createWorld({ seed: 7 });
    buildVault(world);
    // Deliberately left unopened. Step a full week: several 08:00 cycles pass.
    const events = stepToTick(world, cycleTickOfDay(8) + 1);
    expect(world.branches[0].opened).toBe(false);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(transitFeesPaid(world)).toBe(0);
    expect(events.filter((event) => event.type === 'cash.policy-order')).toHaveLength(0);
    expect(events.filter((event) => event.type === 'cash.policy-collect')).toHaveLength(0);
  });

  it('orders nothing and charges no fee with no safe', () => {
    const world = createWorld({ seed: 7 });
    world.branches[0].opened = true;
    // No vault at all: capacity zero, auto must do nothing.
    expect(getBranchVaultCashCapacity(world.branches[0])).toBe(0);
    const events = stepToTick(world, cycleTickOfDay(8) + 1);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(0);
    expect(transitFeesPaid(world)).toBe(0);
    expect(events.filter((event) => event.type === 'cash.policy-order')).toHaveLength(0);
    // And the band stays at the floor values: no capacity, no re-read.
    expect(world.branches[0].cashPolicy.minVaultPence).toBe(300_000);
  });
});

describe('auto cash persistence and determinism', () => {
  it('round-trips a manual rule as manual and an auto rule as auto, exact figures', () => {
    const world = createOpenVaultedWorld();
    const auto = deserialise(serialise(world));
    expect(auto.branches[0].cashPolicy).toEqual(world.branches[0].cashPolicy);
    expect(auto.branches[0].noticeThreshold).toEqual(world.branches[0].noticeThreshold);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 123_456,
      maxVaultPence: 654_321,
    });
    send(world, { type: 'cash.set-notice-threshold', enabled: false, thresholdPence: 200_000 });
    const restored = deserialise(serialise(world));
    expect(restored.branches[0].cashPolicy).toEqual({
      enabled: true,
      auto: false,
      minVaultPence: toMoney(123_456),
      maxVaultPence: toMoney(654_321),
    });
    expect(restored.branches[0].noticeThreshold).toEqual({
      enabled: false,
      auto: false,
      thresholdPence: toMoney(200_000),
    });
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });

  it('gives the same final hash twice for the same seed', () => {
    const run = (): string => {
      const world = createOpenVaultedWorld(11);
      world.branches[0].withdrawnHistoryPence = [toMoney(400_000)];
      stepToTick(world, cycleTickOfDay(15) + 1);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });
});
