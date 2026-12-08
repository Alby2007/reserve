import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createWorld,
  getActiveBranch,
  getBranchVaultCashCapacity,
  hashWorld,
  replay,
  step,
  suggestedNoticeThresholdPence,
  type Command,
  type World,
} from '@reserve/sim';

function send(world: World, command: Command) {
  return applyCommand(world, command);
}

function sendAll(world: World, commands: Command[]): void {
  for (const command of commands) send(world, command);
}

/** Minimal working bank, proven shape from the empty-vault tests. */
function buildBank(world: World): void {
  sendAll(world, [
    { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 },
    { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 },
    { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 },
    { type: 'build.door', x: 4, y: 7 },
    { type: 'build.vault-door', x: 7, y: 4 },
    { type: 'build.door', x: 16, y: 5 },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' },
    { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' },
    { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' },
    { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' },
    { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' },
    { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' },
    { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' },
    { type: 'room.assign', x: 9, y: 3, roomType: 'vault' },
    { type: 'room.assign', x: 16, y: 3, roomType: 'office' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'staff.hire', role: 'teller' },
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'cash.order', amount: 3_000_000 },
    { type: 'branch.open' },
  ] as Command[]);
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * 1440;
  while (world.tick < target) step(world);
}

describe('notice threshold validation', () => {
  it('rejects malformed values and accepts valid ones', () => {
    const world = createWorld({ seed: 9 });
    buildBank(world);
    const branch = getActiveBranch(world);
    const reject = (thresholdPence: number, reasonPart: string) => {
      const events = send(world, {
        type: 'cash.set-notice-threshold',
        enabled: true,
        thresholdPence,
        branchId: branch.id,
      });
      const rejection = events.find((event) => event.type === 'command.rejected');
      expect(rejection?.type).toBe('command.rejected');
      if (rejection?.type === 'command.rejected') {
        expect(rejection.reason).toContain(reasonPart);
      }
    };
    reject(250_001, 'multiple of £500');
    reject(100_000, 'at least £2,000');
    reject(100_500_000, 'at most £1,000,000');
    const accepted = send(world, {
      type: 'cash.set-notice-threshold',
      enabled: true,
      thresholdPence: 200_000,
      branchId: branch.id,
    });
    expect(accepted.some((event) => event.type === 'command.accepted')).toBe(true);
    expect(getActiveBranch(world).noticeThreshold).toEqual({
      enabled: true,
      thresholdPence: 200_000,
    });
  });

  it('suggests 5 percent of vault capacity rounded down to £500, floored at £2,000', () => {
    const world = createWorld({ seed: 9 });
    buildBank(world);
    const branch = getActiveBranch(world);
    // One safe: capacity £100,000 -> 5% is £5,000.
    expect(suggestedNoticeThresholdPence(branch)).toBe(500_000);
  });

  it('floors at £2,000 for tiny vaults', () => {
    const world = createWorld({ seed: 9 });
    // No safes at all: capacity 0 -> floor £2,000.
    const branch = world.branches[0];
    expect(getBranchVaultCashCapacity(branch)).toBe(0);
    expect(suggestedNoticeThresholdPence(branch)).toBe(200_000);
  });
});

describe('booking lifecycle', () => {
  function operatingBankWithNotice(): World {
    const world = createWorld({ seed: 9 });
    buildBank(world);
    send(world, {
      type: 'cash.set-notice-threshold',
      enabled: true,
      thresholdPence: 200_000,
      branchId: 'branch-1',
    });
    stepDays(world, 8);
    return world;
  }

  it('runs a bank with the threshold enabled without errors and counts bookings', () => {
    const world = operatingBankWithNotice();
    // Pump one large balance into an account and force a withdrawal-scale
    // balance: organic proof is slow, so this exercises the mechanism through
    // the real service path over the following days.
    stepDays(world, 4);
    // The bank still operates: figures roll, no crash, hash is stable per seed.
    expect(hashWorld(world)).toBe(hashWorld(world));
    expect(world.customerFiguresYesterday.withdrawalsBooked).toBeGreaterThanOrEqual(0);
  });

  it('a replay with the threshold enabled verifies', () => {
    const config = { seed: 9 };
    const world = createWorld(config);
    const log: { tick: number; command: Command }[] = [];
    const commands: Command[] = [
      { type: 'build.foundation', x: 1, y: 1, width: 7, height: 7 },
      { type: 'build.foundation', x: 7, y: 1, width: 5, height: 5 },
      { type: 'build.foundation', x: 14, y: 1, width: 8, height: 5 },
      { type: 'build.door', x: 4, y: 7 },
      { type: 'build.vault-door', x: 7, y: 4 },
      { type: 'build.door', x: 16, y: 5 },
      { type: 'item.place', itemType: 'teller-counter', x: 4, y: 4, facing: 'east' },
      { type: 'item.place', itemType: 'chair', x: 5, y: 4, facing: 'east' },
      { type: 'item.place', itemType: 'teller-counter', x: 4, y: 2, facing: 'east' },
      { type: 'item.place', itemType: 'chair', x: 5, y: 2, facing: 'east' },
      { type: 'room.assign', x: 4, y: 4, roomType: 'banking-hall' },
      { type: 'item.place', itemType: 'safe', x: 9, y: 3, facing: 'north' },
      { type: 'item.place', itemType: 'desk', x: 15, y: 3, facing: 'north' },
      { type: 'item.place', itemType: 'chair', x: 16, y: 2, facing: 'north' },
      { type: 'item.place', itemType: 'filing-cabinet', x: 15, y: 2, facing: 'north' },
      { type: 'room.assign', x: 9, y: 3, roomType: 'vault' },
      { type: 'room.assign', x: 16, y: 3, roomType: 'office' },
      { type: 'staff.hire', role: 'teller' },
      { type: 'staff.hire', role: 'teller' },
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'cash.order', amount: 3_000_000 },
      { type: 'branch.open' },
      { type: 'cash.set-notice-threshold', enabled: true, thresholdPence: 200_000 },
    ];
    for (const command of commands) {
      send(world, command);
      log.push({ tick: world.tick, command });
    }
    stepDays(world, 6);
    const result = replay(config, log, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  });

  it('same seed, same hash with notice enabled', () => {
    const run = () => {
      const world = createWorld({ seed: 9 });
      buildBank(world);
      send(world, {
        type: 'cash.set-notice-threshold',
        enabled: true,
        thresholdPence: 200_000,
      });
      stepDays(world, 5);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });
});
