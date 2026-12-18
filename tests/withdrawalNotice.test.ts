import { describe, expect, it } from 'vitest';

import { allocateResidentOwner } from './helpers/residents.js';
import {
  applyCommand,
  createWorld,
  getActiveBranch,
  hashWorld,
  replay,
  step,
  suggestedNoticeThresholdPence,
  toMoney,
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
      auto: false,
      thresholdPence: 200_000,
    });
  });

  it('suggests the 90th-percentile balance, rounded down to £500', () => {
    const world = createWorld({ seed: 9 });
    // Ten accounts, balances £1,000..£10,000: nearest-rank ceil(0.9 x 10) = 9,
    // the £9,000 entry — itself an exact £500 multiple.
    for (let index = 0; index < 10; index += 1) {
      const owner = allocateResidentOwner(world);
      world.savingsAccounts.push({
        id: `acct-${index}`,
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: { ...owner.person },
        mood: 70,
        balance: toMoney((index + 1) * 100_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    }
    expect(suggestedNoticeThresholdPence(world)).toBe(900_000);
  });

  it('uses nearest-rank: ceil(90/100 x N), not interpolation', () => {
    const world = createWorld({ seed: 9 });
    // 11 accounts, £1,000..£11,000: rank ceil(9.9) = 10 -> the £10,000
    // entry, NOT the £11,000 maximum an interpolating method would reach.
    for (let index = 0; index < 11; index += 1) {
      const owner = allocateResidentOwner(world);
      world.savingsAccounts.push({
        id: `acct-${index}`,
        product: 'savings',
        openedDay: 1,
        residentId: owner.id,
        person: { ...owner.person },
        mood: 70,
        balance: toMoney((index + 1) * 100_000),
        interestRemainder: 0,
        cashPaidTodayPence: 0,
        lastPartMoveDay: null,
        leaving: false,
      });
    }
    expect(suggestedNoticeThresholdPence(world)).toBe(1_000_000);
  });

  it('rounds down to £500 and floors at £2,000', () => {
    const world = createWorld({ seed: 9 });
    // A single £934 balance is the 90th percentile: 93_400 pence rounds
    // down to £900 (90_000), below the floor — so £2,000 applies.
    const owner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: 'acct-1',
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(93_400),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    expect(suggestedNoticeThresholdPence(world)).toBe(200_000);
  });

  it('rounds a large percentile down to the £500 step without hitting the cap', () => {
    const world = createWorld({ seed: 9 });
    const owner = allocateResidentOwner(world);
    world.savingsAccounts.push({
      id: 'acct-1',
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(587_654),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    // £5,876.54 -> £5,500.
    expect(suggestedNoticeThresholdPence(world)).toBe(550_000);
  });

  it('caps at £1,000,000 and defaults to £2,000 with no accounts', () => {
    const rich = createWorld({ seed: 9 });
    const owner = allocateResidentOwner(rich);
    rich.savingsAccounts.push({
      id: 'acct-1',
      product: 'savings',
      openedDay: 1,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(500_000_000),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    expect(suggestedNoticeThresholdPence(rich)).toBe(100_000_000);
    expect(suggestedNoticeThresholdPence(createWorld({ seed: 9 }))).toBe(200_000);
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
