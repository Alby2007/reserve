import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  busyDayWithdrawalsPence,
  createWorld,
  deserialise,
  getActiveBranch,
  hashWorld,
  replay,
  serialise,
  step,
  toMoney,
  typicalDailyWithdrawalsPence,
  worldTimeAtTick,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { stripInsolvencyState } from './helpers/stripInsolvency.js';
import { buildPaceBank, paceBankCommands } from '../scripts/paceBank.ts';

// Determinism snapshot hashes for the pace-bank scenario below, captured
// through the stripping pipeline in stripSnapshotState. This is not a parity
// comparison with main: the values have been recaptured after intentional
// behaviour changes, and the strip removes far more than the display fields —
// nothing removes the withdrawal history itself. What the pin proves: the
// stripped projection of this scenario is unchanged since capture, so a
// behaviour change in any state that survives stripping breaks it, PRNG state
// included (the PRNG state is part of the world hash). The scenario drives
// real counter withdrawals from day 2-3 onwards, so the history bookkeeping
// is exercised inside the snapshot rather than stripped out of it.
// Pin history: first captured on main (ac75dd1, post return-cooling-off) by
// .artifacts/cashwarnings/captureWithdrawalParity.ts. The wall price cut
// (£500 to £350) intentionally changed construction costs, so the pace bank
// capitalises less and every downstream balance differs from day 1.
// Re-captured by .artifacts/wallprice/captureParity.ts, which reproduced the
// previous pins exactly at the old price first.
const SNAPSHOT_HASHES: Record<string, string> = {
  '1:day1': '83897f8911a9b8dd',
  '1:day2': '2285999bcb1a8b2f',
  '1:day3': '9291387852cfc15f',
  '1:day4': 'e52ffe827cd4c2cf',
  '1:day5': 'b97e36ac3dd418a5',
  '4:day1': 'c901993e4542dbed',
  '4:day2': 'd307b4e73d4876e1',
  '4:day3': '6b11dd569aea7a76',
  '4:day4': '51fb6258ecb2f1d0',
  '4:day5': 'caa140e358519869',
  '3:day1': '52682f88520d6073',
  '3:day2': '6e8478476055388d',
  '3:day3': 'c9f087d9b712209a',
  '3:day4': 'ac41fae02f0dacdf',
  '3:day5': '13eb4baab5f43962',
};

function send(world: World, command: Command): SimEvent[] {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function stepToTick(world: World, tick: number): void {
  while (world.tick < tick) step(world);
}

/** A working pace bank with vault cash, so customers withdraw real money. */
function buildOperatingBank(world: World, enableLoans = true): void {
  buildPaceBank(world, false, { tellerCount: 2, completeLoanDesk: true });
  send(world, { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' });
  send(world, { type: 'service.set', service: 'current', enabled: true });
  if (!enableLoans) return;
  send(world, { type: 'service.set', service: 'personal-loans', enabled: true });
  send(world, { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' });
}

// What the snapshot strips, in total: stripInsolvencyState removes the whole
// later-feature cascade — the insolvency record and staff unpaidDays, the
// emergency lender's record and loans-seized ledger account, the bank-run
// record and closing-queue peaks, all livelihood state, and all living-rival
// state — and the deletions below remove the free-run flag, the regulator
// record and pending sim events, the withdrawal-notice bookkeeping, the
// deposit-movement and refusal-recovery records, the daily cash limit and
// the per-account cash tally. Nothing removes the withdrawal history fields
// themselves: the snapshot is today's game, feature state included, with
// only the listed state deleted.
function stripSnapshotState(world: World): World {
  const clone = structuredClone(stripInsolvencyState(world));
  delete (clone as unknown as Record<string, unknown>)['regulatorEnabled'];
  for (const figures of [clone.customerFiguresToday, clone.customerFiguresYesterday]) {
    delete (figures as unknown as Record<string, unknown>)['withdrawalsServed'];
    delete (figures as unknown as Record<string, unknown>)['withdrawalsBooked'];
    delete (figures as unknown as Record<string, unknown>)['withdrawalsLimited'];
  }
  delete (clone.town as unknown as Record<string, unknown>)['lastRefusalDay'];
  delete (clone.town as unknown as Record<string, unknown>)['depositMovementHistory'];
  delete (clone.town as unknown as Record<string, unknown>)['depositMovementToday'];
  delete (clone as unknown as Record<string, unknown>)['nextWithdrawalBookingNumber'];
  delete (clone as unknown as Record<string, unknown>)['dailyCashLimit'];
  delete (clone as unknown as Record<string, unknown>)['pendingSimEvents'];
  delete (clone as unknown as Record<string, unknown>)['regulator'];
  for (const branch of clone.branches) {
    const record = branch as unknown as Record<string, unknown>;
    delete record['noticeThreshold'];
    delete record['withdrawalBookings'];
  }
  for (const account of clone.savingsAccounts) {
    delete (account as unknown as Record<string, unknown>)['cashPaidTodayPence'];
  }
  return clone;
}

describe('withdrawal history selectors', () => {
  it('returns zero for both selectors with no recorded days', () => {
    const world = createWorld({ seed: 1 });
    const branch = getActiveBranch(world);
    expect(typicalDailyWithdrawalsPence(branch)).toBe(0);
    expect(busyDayWithdrawalsPence(branch)).toBe(0);
  });

  it('uses the days available when fewer than seven are recorded', () => {
    const world = createWorld({ seed: 1 });
    const branch = getActiveBranch(world);
    branch.withdrawnHistoryPence = [toMoney(10_000), toMoney(30_000)];
    // Even count: midpoint of 10000 and 30000 is 20000 exactly.
    expect(typicalDailyWithdrawalsPence(branch)).toBe(20_000);
    expect(busyDayWithdrawalsPence(branch)).toBe(30_000);
  });

  it('takes the middle entry on odd counts', () => {
    const world = createWorld({ seed: 1 });
    const branch = getActiveBranch(world);
    branch.withdrawnHistoryPence = [toMoney(50_000), toMoney(10_000), toMoney(30_000)];
    expect(typicalDailyWithdrawalsPence(branch)).toBe(30_000);
    expect(busyDayWithdrawalsPence(branch)).toBe(50_000);
  });

  it('takes the lower integer midpoint on even counts, odd pence included', () => {
    const world = createWorld({ seed: 1 });
    const branch = getActiveBranch(world);
    branch.withdrawnHistoryPence = [
      toMoney(10_001),
      toMoney(20_000),
      toMoney(30_000),
      toMoney(40_000),
    ];
    // Middle entries 20000 and 30000: exact midpoint 25000.
    expect(typicalDailyWithdrawalsPence(branch)).toBe(25_000);
    branch.withdrawnHistoryPence = [toMoney(10_001), toMoney(20_002)];
    // floor((10001 + 20002) / 2) = floor(15001.5) = 15001.
    expect(typicalDailyWithdrawalsPence(branch)).toBe(15_001);
  });
});

describe('withdrawal history rollover', () => {
  it('matches the world figure during the day and rolls it into history at midnight', () => {
    const world = createWorld({ seed: 2, plotId: 'edge-of-town' });
    buildOperatingBank(world);
    // Single-branch world: the branch accumulator must mirror the world-level
    // customer figure exactly, mid-day included, because both count the same
    // money flow at the same moment.
    let checked = 0;
    stepToTick(world, 480);
    while (world.tick < 960 * 3) {
      step(world);
      const branch = getActiveBranch(world);
      if (worldTimeAtTick(world.tick).minuteOfDay === 0) {
        // Just after the midnight rollover: the entry just pushed equals the
        // world-level yesterday figure, and today has reset to zero.
        const history = branch.withdrawnHistoryPence;
        expect(history[history.length - 1]).toBe(world.customerFiguresYesterday.withdrawn);
        expect(branch.withdrawnTodayPence).toBe(0);
        checked += 1;
      } else {
        expect(branch.withdrawnTodayPence).toBe(world.customerFiguresToday.withdrawn);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(2);
    // Withdrawals really happened in this scenario, so the exercise is nonempty.
    expect(getActiveBranch(world).withdrawnHistoryPence.some((entry) => entry > 0)).toBe(true);
  }, 120_000);

  it('keeps exactly seven completed days, most recent last', () => {
    const world = createWorld({ seed: 1 });
    const branch = getActiveBranch(world);
    // Drive ten midnights with synthetic totals; cheaper than ten simulated days.
    for (let day = 1; day <= 10; day += 1) {
      branch.withdrawnTodayPence = toMoney(day * 1000);
      const target = world.tick + 1440;
      stepToTick(world, target);
    }
    expect(branch.withdrawnHistoryPence).toHaveLength(7);
    // Entries are the most recent seven days: days 4 to 10.
    expect(branch.withdrawnHistoryPence).toEqual([
      4_000, 5_000, 6_000, 7_000, 8_000, 9_000, 10_000,
    ]);
    expect(branch.withdrawnTodayPence).toBe(0);
  });

  it('serialises both fields bit-identically', () => {
    const world = createWorld({ seed: 3 });
    const branch = getActiveBranch(world);
    branch.withdrawnTodayPence = toMoney(12_345);
    branch.withdrawnHistoryPence = [toMoney(1_000), toMoney(2_000)];
    const restored = deserialise(serialise(world));
    expect(getActiveBranch(restored).withdrawnTodayPence).toBe(12_345);
    expect(getActiveBranch(restored).withdrawnHistoryPence).toEqual([1_000, 2_000]);
  });

  it('rejects a corrupt history in saves', () => {
    const world = createWorld({ seed: 3 });
    const save = JSON.parse(serialise(world)) as {
      world: { branches: Array<Record<string, unknown>> };
    };
    const branch = save.world.branches[0];
    if (branch === undefined) throw new Error('no branch in save');
    branch['withdrawnHistoryPence'] = [100, -5];
    expect(() => deserialise(JSON.stringify(save))).toThrow(/withdrawn history/);
    branch['withdrawnHistoryPence'] = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(() => deserialise(JSON.stringify(save))).toThrow(/at most 7/);
  });
});

describe('withdrawal history determinism snapshot', () => {
  it('reproduces the captured snapshot hashes with later-feature state stripped, 3 seeds x 5 days', () => {
    for (const seed of [1, 3, 4]) {
      const world = createWorld({ seed, plotId: 'edge-of-town' });
      buildOperatingBank(world, false);
      for (let day = 1; day <= 5; day += 1) {
        stepToTick(world, world.tick + 1440);
        // The comparison is only meaningful with Castlegate frozen: these seeds
        // are chosen because no offer fires inside the window, and reviews
        // cannot happen before day 7, so the society never acts in them.
        expect(world.town.rival.offer).toBeNull();
        expect(world.town.rivalSavingsRateBps).toBe(200);
        expect(hashWorld(stripSnapshotState(world))).toBe(SNAPSHOT_HASHES[`${seed}:day${day}`]);
      }
      // The exercise was nonempty: withdrawals really flowed through the new
      // bookkeeping in every seed.
      const branch = getActiveBranch(world);
      const totalRecorded =
        branch.withdrawnHistoryPence.reduce((sum, entry) => sum + entry, 0) +
        branch.withdrawnTodayPence;
      expect(totalRecorded, `seed ${seed} recorded withdrawals`).toBeGreaterThan(0);
    }
  }, 240_000);
});

describe('withdrawal history replay', () => {
  it('a replay containing counter withdrawals verifies to the same hash', () => {
    const config = { seed: 2, plotId: 'edge-of-town' } as const;
    const world = createWorld(config);
    // Every setup step is a real logged command, so the replay can reproduce it.
    const setup: Command[] = [
      ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
      { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
      { type: 'service.set', service: 'current', enabled: true },
      { type: 'service.set', service: 'personal-loans', enabled: true },
      { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' },
    ];
    const commandLog: { tick: number; command: Command }[] = [];
    for (const command of setup) {
      send(world, command);
      commandLog.push({ tick: 0, command });
    }
    stepToTick(world, 1440 * 6);
    expect(getActiveBranch(world).withdrawnHistoryPence.length).toBeGreaterThan(0);
    const branch = getActiveBranch(world);
    const recorded =
      branch.withdrawnHistoryPence.reduce((sum, entry) => sum + entry, 0) +
      branch.withdrawnTodayPence;
    expect(recorded).toBeGreaterThan(0);
    const result = replay(config, commandLog, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  }, 240_000);
});
