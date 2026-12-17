import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  busyDayWithdrawalsPence,
  createWorld,
  deserialise,
  getActiveBranch,
  hashWorld,
  postTransaction,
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
import { allocateResidentOwner } from './helpers/residents.js';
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
// Town-register milestone: replacing the borrower pool with the persistent
// 2,000-resident register reseated creation-time draws and every downstream
// sequence. The values below were re-captured after that migration with
// exactly this scenario and stripping pipeline; they are within-version
// regression pins, not cross-version evidence.
// Town-register follow-up: newcomers now arrive banking with Castlegate and
// flip only when the first account opens, instead of carrying the affiliation
// from the arrival moment. Behaviour is unchanged — the seeds 1-10 harness
// parity is exact — but the affiliation field is hashed state, so capture
// points inside the arrival-to-opening window (three of fifteen: 1:day4,
// 4:day1 and 4:day4 in every ladder) moved; the other twelve pins are
// bit-identical to the migration's captures.
// Castlegate-lends milestone: the society now lends off-screen and in-market
// residents choose a lender, so loan demand splits from the first day and
// credit memory entries carry lender tags. Behaviour diverges genuinely and
// pervasively — every capture point in the ladder moves, with no selective
// subset to point at. Re-captured with exactly this scenario and stripping
// pipeline; within-version regression pins, not cross-version evidence.
// Castlegate-lends final tuning: the society's normal rates settled at
// 7.5%/9.5% after the measurement programme, which changes its acceptance
// behaviour and therefore the resident-level memory state the strip leaves
// in place — every capture point moves again. Re-captured with exactly this
// scenario and stripping pipeline; still within-version regression pins.
// Resident-money milestone: wages, spending, standing orders and reasoned
// counter visits replace the random holder traffic, so every capture point
// moves — the midnight money movement and the new visit mix reseat every
// downstream draw from day 1. Re-captured with exactly this scenario and
// stripping pipeline; still within-version regression pins.
// Wages-followup milestone: borrowers now protect every repayment falling due
// before their next payday, not just the one tonight, so midnight spending
// and cash withdrawals diverge wherever a loan is outstanding. Behaviour
// moves genuinely and selectively — the stripped projections cannot reproduce
// the pre-followup values, and the pins are within-version regression pins
// re-captured with exactly this scenario and stripping pipeline.
// Auto-cash milestone: the standing cash rule and withdrawal notices now
// start enabled in auto, and these scenarios leave the default in place —
// the snapshot is today's game, so the rule now acts inside it: ordering up
// when the vault is thin, sweeping down past the busy-day floor, booking
// large withdrawals a day ahead once the weekly check re-reads the
// threshold. Behaviour moves genuinely — every capture point in the ladder
// moves. Re-captured with exactly this scenario and stripping pipeline;
// within-version regression pins, not cross-version evidence.
const SNAPSHOT_HASHES: Record<string, string> = {
  '1:day1': '99649f47a0665b79',
  '1:day2': '156a32ee75acd4a8',
  '1:day3': 'f260a73a185cac3a',
  '1:day4': 'caa0b097626e68d1',
  '1:day5': '14225dc85e15b23d',
  '3:day1': '78cb8aab3c19e72c',
  '3:day2': '25fd489d8f71c541',
  '3:day3': '84ecd0177bd11128',
  '3:day4': '065c6ce69dad6949',
  '3:day5': 'd6aa1c30c231e75d',
  '4:day1': '39d7d441eea87bf3',
  '4:day2': '8eb07942fa384033',
  '4:day3': 'bf4d7614f27e7e72',
  '4:day4': '81f6f6c4686d447b',
  '4:day5': '3ba506e256ef292c',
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
function buildOperatingBank(world: World, enableLoans = true, tellerCount = 2): void {
  buildPaceBank(world, false, { tellerCount, completeLoanDesk: true });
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
    // A big withdrawal is injected directly: the rollover mechanism under test
    // does not care what brings the customer in, and organic big purchases are
    // rare by design in a young bank. The visit is the same shape the midnight
    // money planner writes. It retries: the overlap rule drops a visit whose
    // holder happens to be in the branch already, so a single attempt can
    // silently never turn into a customer.
    let withdrawalSeenInside = false;
    let lastInjectMinute = -120;
    // Single-branch world: the branch accumulator must mirror the world-level
    // customer figure exactly, mid-day included, because both count the same
    // money flow at the same moment.
    let checked = 0;
    stepToTick(world, 480);
    // Through the whole of day 3: withdrawal visits are planned at midnight
    // from the accounts that exist then, so the first organic ones can only
    // walk in on the day after the first accounts open — a window ending
    // earlier sees a bank with no withdrawals for reasons that say nothing
    // about the rollover.
    while (world.tick < 960 * 3 + 1440) {
      const branchNow = getActiveBranch(world);
      if (branchNow.customers.some((customer) => customer.visitType === 'savings-withdrawal')) {
        withdrawalSeenInside = true;
      }
      if (
        !withdrawalSeenInside &&
        worldTimeAtTick(world.tick).minuteOfDay >= 9 * 60 &&
        worldTimeAtTick(world.tick).minuteOfDay < 15 * 60 &&
        worldTimeAtTick(world.tick).minuteOfDay >= lastInjectMinute + 60
      ) {
        const account = world.savingsAccounts.find(
          (candidate) =>
            candidate.product === 'savings' && !candidate.leaving && candidate.balance > 20_000,
        );
        if (account !== undefined) {
          world.town.pendingVisits.push({
            kind: 'savings-withdrawal',
            product: 'savings',
            accountId: account.id,
            residentId: account.residentId,
            person: { ...account.person },
            minute: worldTimeAtTick(world.tick).minuteOfDay + 2,
            amountPence: 10_000,
          });
          lastInjectMinute = worldTimeAtTick(world.tick).minuteOfDay;
        }
      }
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
    expect(withdrawalSeenInside).toBe(true);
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

describe('withdrawal history records cash actually paid', () => {
  it('matches counter payouts under the daily limit, and the 08:00 sweep follows payments not requests', () => {
    const world = createWorld({ seed: 2, plotId: 'edge-of-town' });
    // Four counters, not the pace-bank two. The scenario injects six closures
    // at opening, and the walk in from the pavement eats most of a customer's
    // patience before they even queue: with two counters the queue cannot
    // drain faster than patience expires, so whether any closure is served at
    // all is luck within the draw sequence — it passed on main and stopped
    // passing when the lending reshuffle moved the sequence, with no change
    // in the mechanism under test. Parallel service is the honest lever: the
    // limit math being tested is per-account and identical either way.
    buildOperatingBank(world, true, 4);

    // Shadow record of cash actually paid each day, taken from the world-level
    // withdrawn figure, which accumulates servedAmount. The branch history must
    // record the same money; the sweep expectations below are computed from the
    // shadow, never from the branch's own recording, so they cannot be circular.
    const shadowPaidByDay: number[] = [];
    let trackedDay = worldTimeAtTick(world.tick).day;
    const stepTracked = (): SimEvent[] => {
      const events = step(world);
      const day = worldTimeAtTick(world.tick).day;
      if (day !== trackedDay) {
        shadowPaidByDay.push(world.customerFiguresYesterday.withdrawn);
        trackedDay = day;
      }
      return events;
    };
    while (world.tick < 1440 * 3) stepTracked();

    const branch = getActiveBranch(world);
    expect(world.savingsAccounts.length).toBeGreaterThan(0);

    // Small drawer bands, set through the real command, so the morning refill
    // demand stays below the withdrawal floor — with the default £10,000-drawer
    // capacity the refill term dwarfs any floor and the sweep never reads the
    // history at all.
    for (const item of branch.items.filter((candidate) => candidate.type === 'teller-counter')) {
      send(world, {
        type: 'counter.set-cash-band',
        counterId: item.id,
        capacityPence: 200_000,
        floatPence: 0,
        branchId: branch.id,
      });
    }
    send(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 10_000 });

    // Day 4: leaver closures for fat accounts, injected through the
    // pendingVisits mechanism midnight scheduling uses. Each closure asks for
    // the whole balance — hundreds of pounds — and the £100 daily limit caps
    // the payout, so the requested and paid amounts differ widely.
    let injected = 0;
    const targetDay = worldTimeAtTick(world.tick).day + 1;
    while (worldTimeAtTick(world.tick).day < targetDay) stepTracked();
    let limitedSeen = 0;
    while (worldTimeAtTick(world.tick).day === targetDay) {
      const time = worldTimeAtTick(world.tick);
      if (time.minuteOfDay >= 9 * 60 && time.minuteOfDay < 9 * 60 + 30) {
        for (const account of world.savingsAccounts) {
          if (injected >= 6) break;
          if (account.leaving || account.balance < 100_000) continue;
          account.leaving = true;
          world.town.pendingVisits.push({
            kind: 'leaver',
            product: account.product,
            accountId: account.id,
            residentId: account.residentId,
            person: account.person,
            minute: time.minuteOfDay + 2,
          });
          injected += 1;
        }
      }
      stepTracked();
      if (world.customerFiguresToday.withdrawalsLimited > limitedSeen) {
        limitedSeen = world.customerFiguresToday.withdrawalsLimited;
      }
    }

    // The cap really engaged, or the assertions below prove nothing.
    expect(injected).toBeGreaterThan(0);
    expect(limitedSeen).toBeGreaterThan(0);
    expect(shadowPaidByDay.length).toBeGreaterThan(0);

    // Every recorded day matches the cash the counter actually paid that day.
    // On the unfixed code the closure day records the full requested balances
    // instead — hundreds of pounds per closure against £100 paid.
    expect(branch.withdrawnHistoryPence).toEqual(shadowPaidByDay);
    const shadowFloor = Math.max(...shadowPaidByDay);
    expect(busyDayWithdrawalsPence(branch)).toBe(shadowFloor);

    // The standing cash rule reads this history. Enable a policy band and step
    // into the next morning's 08:00 sweep with the vault far above the band —
    // the target is the larger of the refill-adjusted midpoint and the
    // busy-day floor, so an inflated floor keeps money the counter never pays.
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 20_000,
      maxVaultPence: 40_000,
      branchId: branch.id,
    });
    let sweep: SimEvent | undefined;
    const guardEnd = world.tick + 2 * 1440;
    while (world.tick < guardEnd && sweep === undefined) {
      const events = stepTracked();
      sweep = events.find((event) => event.type === 'cash.policy-collect');
    }
    expect(sweep).toBeDefined();
    if (sweep === undefined || sweep.type !== 'cash.policy-collect') return;
    // The event carries the refill demand the rule itself used, so this
    // expectation is exact. The shadow floor comes only from observed payouts.
    const midpoint = Math.floor((20_000 + 40_000) / 2);
    const expectedTarget = Math.max(midpoint + sweep.drawerRefillPence, shadowFloor);
    expect(sweep.targetPence).toBe(expectedTarget);
  });
});

describe('withdrawal history edge cases', () => {
  it('a payout capped by the account balance records only what was paid', () => {
    const world = createWorld({ seed: 11, plotId: 'edge-of-town' });
    buildOperatingBank(world);
    stepToTick(world, 1440 * 3);
    const account = world.savingsAccounts.find((candidate) => candidate.balance >= 50_000);
    expect(account).toBeDefined();
    if (account === undefined) return;
    const branch = getActiveBranch(world);

    // A part move for part of the balance, then a leaver for the same account
    // twenty minutes later — both through the pendingVisits mechanism midnight
    // scheduling uses. The part move is served first, so when the closure
    // reaches the counter the balance no longer covers the amount fixed at
    // spawn: the closure payment is capped at what is actually there.
    const partMovePence = Math.floor(account.balance / 2);
    const balanceAtInjection = account.balance;
    let phase: 'inject-part-move' | 'inject-leaver' | 'watch' = 'inject-part-move';
    let closurePaidPence = 0;
    let accountClosed = false;
    let balanceDroppedBeforeClose = false;
    const closedBefore = world.town.depositMovementToday[account.product].closedPence;
    const product = account.product;
    const accountId = account.id;
    const person = account.person;
    const endTick = world.tick + 2 * 1440;
    while (world.tick < endTick && !accountClosed) {
      const time = worldTimeAtTick(world.tick);
      // The part move goes first and only spawns while the account is not yet
      // leaving — the same ordering constraint midnight scheduling lives with.
      // The leaver follows twenty minutes later, behind it in the queue.
      if (
        phase === 'inject-part-move' &&
        time.minuteOfDay >= 9 * 60 &&
        time.minuteOfDay < 12 * 60
      ) {
        world.town.pendingVisits.push({
          kind: 'part-move',
          product,
          accountId,
          residentId: account.residentId,
          person,
          minute: time.minuteOfDay + 2,
          amountPence: partMovePence,
        });
        phase = 'inject-leaver';
      } else if (phase === 'inject-leaver' && time.minuteOfDay >= 9 * 60 + 20) {
        account.leaving = true;
        world.town.pendingVisits.push({
          kind: 'leaver',
          product,
          accountId,
          residentId: account.residentId,
          person,
          minute: time.minuteOfDay + 2,
        });
        phase = 'watch';
      }
      step(world);
      const current = world.savingsAccounts.find((candidate) => candidate.id === accountId);
      if (current === undefined) {
        accountClosed = true;
        closurePaidPence = world.town.depositMovementToday[product].closedPence - closedBefore;
      } else {
        if (current.balance <= balanceAtInjection - partMovePence) {
          balanceDroppedBeforeClose = true;
        }
      }
    }

    // The cap really engaged: the part move landed first, and the closure paid
    // exactly what remained — half the balance — not the spawn-time amount.
    expect(phase).toBe('watch');
    expect(accountClosed).toBe(true);
    expect(balanceDroppedBeforeClose).toBe(true);
    expect(closurePaidPence).toBe(balanceAtInjection - partMovePence);
    // The branch history records the same money the counter actually paid.
    expect(branch.withdrawnTodayPence).toBe(world.customerFiguresToday.withdrawn);
  });

  it('an uncapped withdrawal records the same figure as before the fix', () => {
    const world = createWorld({ seed: 2, plotId: 'edge-of-town' });
    buildOperatingBank(world);
    // No daily limit, no notice threshold: every withdrawal pays in full, so
    // requested and paid amounts are identical and the recording must match
    // the cash paid — exactly what the unfixed code already recorded.
    const shadowPaidByDay: number[] = [];
    let trackedDay = worldTimeAtTick(world.tick).day;
    let withdrawalsSeen = 0;
    while (world.tick < 1440 * 6) {
      step(world);
      withdrawalsSeen = Math.max(withdrawalsSeen, world.customerFiguresToday.withdrawalsServed);
      const day = worldTimeAtTick(world.tick).day;
      if (day !== trackedDay) {
        shadowPaidByDay.push(world.customerFiguresYesterday.withdrawn);
        trackedDay = day;
      }
    }
    const branch = getActiveBranch(world);
    expect(withdrawalsSeen).toBeGreaterThan(0);
    expect(branch.withdrawnHistoryPence.length).toBeGreaterThan(0);
    expect(branch.withdrawnHistoryPence).toEqual(shadowPaidByDay);
  });

  it('a booking under withdrawal notice records nothing until the cash is paid', () => {
    const world = createWorld({ seed: 2, plotId: 'edge-of-town' });
    buildOperatingBank(world);
    const branch = getActiveBranch(world);
    send(world, {
      type: 'cash.set-notice-threshold',
      enabled: true,
      thresholdPence: 200_000,
      branchId: branch.id,
    });

    const shadowPaidByDay: number[] = [];
    let trackedDay = worldTimeAtTick(world.tick).day;
    const stepTracked = (): void => {
      step(world);
      const day = worldTimeAtTick(world.tick).day;
      if (day !== trackedDay) {
        shadowPaidByDay.push(world.customerFiguresYesterday.withdrawn);
        trackedDay = day;
      }
    };
    while (world.tick < 1440 * 3) stepTracked();

    // A leaver closure for a fat account, far above the £200 notice threshold:
    // the visit books for tomorrow instead of paying today. The fixture owns
    // the account through a real register resident, exactly as validation
    // requires, and posts the cash and liability together so the ledger stays
    // balanced; the edge case does not depend on organic account growth.
    const owner = allocateResidentOwner(world);
    const fixtureBalancePence = 500_000;
    const depositResult = postTransaction(world.ledger, world.tick, 'Test deposit', [
      { accountId: 'cash-branch-1', amount: toMoney(fixtureBalancePence) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-fixtureBalancePence) },
    ]);
    expect(depositResult.ok).toBe(true);
    const accountId = `account-${world.nextSavingsAccountNumber}`;
    world.nextSavingsAccountNumber += 1;
    world.savingsAccounts.push({
      id: accountId,
      product: 'savings',
      openedDay: worldTimeAtTick(world.tick).day,
      residentId: owner.id,
      person: { ...owner.person },
      mood: 70,
      balance: toMoney(fixtureBalancePence),
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      lastPartMoveDay: null,
      leaving: false,
    });
    const account = world.savingsAccounts.find((candidate) => candidate.id === accountId);
    if (account === undefined) throw new Error('fixture account missing');

    let injected = false;
    let bookedSeen = false;
    let collectedSeen = false;
    let bookingSawOpen = false;
    const endTick = world.tick + 4 * 1440;
    while (world.tick < endTick && !collectedSeen) {
      const time = worldTimeAtTick(world.tick);
      if (!injected && time.minuteOfDay >= 9 * 60 && time.minuteOfDay < 12 * 60) {
        account.leaving = true;
        world.town.pendingVisits.push({
          kind: 'leaver',
          product: account.product,
          accountId: account.id,
          residentId: account.residentId,
          person: account.person,
          minute: time.minuteOfDay + 2,
        });
        injected = true;
      }
      stepTracked();
      if (world.customerFiguresToday.withdrawalsBooked > 0) bookedSeen = true;
      if (branch.withdrawalBookings.length > 0) bookingSawOpen = true;
      if (bookingSawOpen && branch.withdrawalBookings.length === 0) collectedSeen = true;
    }

    // The booking really happened and was later collected.
    expect(injected).toBe(true);
    expect(bookedSeen).toBe(true);
    expect(collectedSeen).toBe(true);
    // Every day — the booking day included — records only cash actually paid.
    // The booking day records nothing for the booked withdrawal, because no
    // cash moved; the collection day records the payment when it happens.
    expect(branch.withdrawnHistoryPence).toEqual(shadowPaidByDay);
  });
});
