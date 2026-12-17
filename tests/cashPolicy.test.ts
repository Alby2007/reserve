import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  collectionTransitAccountId,
  createWorld,
  deserialise,
  formatMoney,
  getActiveBranch,
  getReservesBalance,
  getVaultCashBalance,
  getBranchVaultCashCapacity,
  hashWorld,
  replay,
  SAVE_VERSION,
  serialise,
  step,
  toMoney,
  TRANSIT_FEE_PENCE,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  type Command,
  type CommandLogEntry,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { stripInsolvencyState } from './helpers/stripInsolvency.js';

import { buildPaceBank } from '../scripts/paceBank.ts';

// Determinism snapshot hashes for the pace-bank scenario below, captured
// through the stripping pipeline in stripSnapshotState. This is not a parity
// comparison with main: the values have been recaptured after intentional
// behaviour changes, and the strip removes far more than the standing cash
// rule — nothing removes the cashPolicy field itself. What the pin proves:
// the stripped projection of this scenario is unchanged since capture, so a
// behaviour change in any state that survives stripping breaks it.
// Pin history: first captured on main (f5eff93) before any standing-cash-rule
// change, then re-captured across the intentional loan-size and wall-price
// milestones. The town-register migration replaced the borrower pool with the
// persistent 2,000-resident register, reseating creation-time draws and every
// downstream sequence. The values below are fresh register-era captures of
// exactly this scenario and stripping pipeline: within-version regression pins,
// not cross-version evidence.
// Castlegate-lends milestone: the society now lends off-screen and in-market
// residents choose a lender, so loan demand splits from the first day. The
// resident credit record is lender-tagged and carries the new setback state in
// this projection even after the rival book itself is stripped. Behaviour and
// hashed state therefore both diverge pervasively — every capture point in the
// ladder moved. Re-captured with exactly this scenario and stripping pipeline;
// Castlegate-lends final tuning: the society's normal rates settled at
// 7.5%/9.5% after the measurement programme, which changes its acceptance
// behaviour and therefore the resident-level memory state the strip leaves
// in place — every capture point moves again. Re-captured with exactly this
// scenario and stripping pipeline; still within-version regression pins.
// within-version regression pins, not cross-version evidence.
// Resident-money milestone: wages, spending, standing orders and reasoned
// counter visits replace the random holder traffic, so every capture point
// moves — the midnight money movement and the new visit mix reseat every
// downstream draw from day 1. Re-captured with exactly this scenario and
// stripping pipeline; still within-version regression pins.
// Auto-cash milestone: the standing cash rule and the notice threshold now
// start enabled in auto, so the scenario disables both explicitly to stay
// what its name says. The auto flag rides along in the cashPolicy state the
// projection keeps, so every capture point moves — but only for the shape:
// with the auto field stripped away the pre-change pins reproduce exactly
// (all twelve, verified at capture time), meaning a disabled rule behaves
// exactly as the old default did. Re-captured with exactly this scenario
// and stripping pipeline; still within-version regression pins.
const SNAPSHOT_HASHES: Record<string, string> = {
  'edge-of-town:day1': '9fc06f6137849421',
  'edge-of-town:day2': '4f3978a28ef86ef1',
  'edge-of-town:day3': '59fd8a5c4f00d004',
  'edge-of-town:day4': 'a3c541b9c392176e',
  'edge-of-town:day5': 'f2939c1ed4fa76ba',
  'edge-of-town:day6': 'e84dab4754a9e9b9',
  'high-street:day1': '97f66eae09d02f22',
  'high-street:day2': 'dd50fb8747037c9f',
  'high-street:day3': 'a621ff88e633821b',
  'high-street:day4': '9b8e01d213a1387c',
  'high-street:day5': '3139e559fec19603',
  'high-street:day6': 'e62680fb9cc53d14',
};

function send(world: World, command: Command): SimEvent[] {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined) {
    throw new Error(`unexpected rejection for ${command.type}: ${rejection.reason}`);
  }
  return events;
}

function rejectionReason(world: World, command: Command): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection === undefined || rejection.type !== 'command.rejected') {
    throw new Error(`expected rejection for ${command.type}`);
  }
  return rejection.reason;
}

function stepToTick(world: World, tick: number): SimEvent[] {
  const events: SimEvent[] = [];
  while (world.tick < tick) {
    events.push(...step(world));
  }
  return events;
}

function transitBalance(world: World): number {
  return world.ledger.balances[collectionTransitAccountId(world.branches[0])] ?? 0;
}

function transitFeesPaid(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
}

/** Vault capacity needs a valid vault with a reachable safe (10,000,000 pence). */
function buildVault(world: World): void {
  send(world, { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 });
  send(world, { type: 'build.door', x: 1, y: 3 });
  send(world, { type: 'build.vault-door', x: 5, y: 3 });
  send(world, { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' });
  send(world, { type: 'room.assign', x: 7, y: 3, roomType: 'vault' });
}

/** A world with physical vault cash: order a chunk at tick 0, delivered at 08:00.
 * The branch is marked open directly: the standing rule is a trading-hours
 * service that does nothing before opening, so a fixture exercising the rule
 * needs an open branch. */
function createVaultedWorld(orderAmount = 500_000): World {
  const world = createWorld({ seed: 7 });
  world.branches[0].opened = true;
  buildVault(world);
  // Off for the fixture's own lifetime: the tests send their own policy,
  // and a zero-amount fixture has no manual order to shield the first
  // 08:00 cycle from the default auto rule.
  send(world, { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: 0 });
  send(world, { type: 'cash.order', amount: orderAmount });
  stepToTick(world, 1441);
  if (getVaultCashBalance(world, world.branches[0]) !== orderAmount) {
    throw new Error('fixture order did not deliver');
  }
  return world;
}

// What the snapshot strips, in total: stripInsolvencyState removes the whole
// later-feature cascade — the insolvency record and staff unpaidDays, the
// emergency lender's record and loans-seized ledger account, the bank-run
// record and closing-queue peaks, all livelihood state, and all living-rival
// state — and the deletions below remove the free-run flag, the regulator
// record and pending sim events, the withdrawal-notice bookkeeping, the
// deposit-movement and refusal-recovery records, the daily cash limit and
// the per-account cash tally. Nothing removes the cashPolicy field itself:
// the snapshot is today's game, feature state included, with only the listed
// state deleted.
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

function policyEvents(events: readonly SimEvent[]): SimEvent[] {
  return events.filter(
    (event) => event.type === 'cash.policy-collect' || event.type === 'cash.policy-order',
  );
}

describe('determinism snapshot with the standing cash rule never enabled', () => {
  it('reproduces the captured snapshot hashes with later-feature state stripped, 2 plots x 6 days', () => {
    for (const plotId of ['edge-of-town', 'high-street'] as const) {
      const world = createWorld({ seed: 7, plotId });
      buildPaceBank(world, false, { tellerCount: 2, completeLoanDesk: true });
      send(world, { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' });
      send(world, { type: 'service.set', service: 'current', enabled: true });
      // The scenario's name is the point of it: a new branch starts with the
      // rule enabled in auto, so a scenario without the rule must say so.
      send(world, {
        type: 'cash.set-policy',
        enabled: false,
        minVaultPence: 0,
        maxVaultPence: 0,
        branchId: 'branch-1',
      });
      send(world, {
        type: 'cash.set-notice-threshold',
        enabled: false,
        thresholdPence: 200_000,
        branchId: 'branch-1',
      });
      send(world, { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' });
      for (let day = 1; day <= 6; day += 1) {
        stepToTick(world, world.tick + 1440);
        const branch = getActiveBranch(world);
        if (day === 3) {
          send(world, {
            type: 'cash.collect',
            amount: Math.floor(getVaultCashBalance(world, branch) / 2),
            branchId: branch.id,
          });
        }
        if (day === 4) {
          send(world, { type: 'cash.order', amount: 500_000, branchId: branch.id });
        }
        expect(hashWorld(stripSnapshotState(world))).toBe(SNAPSHOT_HASHES[`${plotId}:day${day}`]);
      }
    }
  }, 30000);
});

describe('cash.set-policy command', () => {
  it('gives every new branch the auto policy at the floor band', () => {
    const world = createWorld({ seed: 1 });
    expect(world.branches[0].cashPolicy).toEqual({
      enabled: true,
      auto: true,
      minVaultPence: 300_000,
      maxVaultPence: 600_000,
    });
  });

  it('rejects invalid policies without mutating the world', () => {
    const world = createWorld({ seed: 7 });
    const cases: Array<{ command: Command; reason: string }> = [
      {
        command: { type: 'cash.set-policy', enabled: true, minVaultPence: 100, maxVaultPence: 50 },
        reason: 'cash policy minimum £1.00 is above the maximum £0.50',
      },
      {
        command: { type: 'cash.set-policy', enabled: false, minVaultPence: -1, maxVaultPence: 0 },
        reason: 'cash policy minimum must be a non-negative integer number of pence',
      },
      {
        command: { type: 'cash.set-policy', enabled: false, minVaultPence: 0, maxVaultPence: -5 },
        reason: 'cash policy maximum must be a non-negative integer number of pence',
      },
      {
        command: {
          type: 'cash.set-policy',
          enabled: false,
          minVaultPence: 1.5,
          maxVaultPence: 100,
        },
        reason: 'cash policy minimum must be a non-negative integer number of pence',
      },
      {
        command: {
          type: 'cash.set-policy',
          enabled: 'yes' as unknown as boolean,
          minVaultPence: 0,
          maxVaultPence: 0,
        },
        reason: 'cash policy enabled must be true or false',
      },
      // A fresh world has no safes, so vault capacity is zero.
      {
        command: { type: 'cash.set-policy', enabled: true, minVaultPence: 0, maxVaultPence: 1 },
        reason:
          'cash policy maximum £0.01 exceeds vault capacity £0.00 ' +
          '(0 safe(s) at £100,000.00 each)',
      },
    ];
    for (const { command, reason } of cases) {
      const before = hashWorld(world);
      expect(rejectionReason(world, command)).toBe(reason);
      expect(hashWorld(world)).toBe(before);
    }
  });

  it('rejects a maximum above vault capacity only while enabling', () => {
    const world = createVaultedWorld(0);
    const capacity = getBranchVaultCashCapacity(world.branches[0]);
    expect(capacity).toBe(10_000_000);
    expect(
      rejectionReason(world, {
        type: 'cash.set-policy',
        enabled: true,
        minVaultPence: 0,
        maxVaultPence: capacity + 1,
      }),
    ).toBe(
      `cash policy maximum ${formatMoney(toMoney(capacity + 1))} exceeds vault capacity ${formatMoney(capacity)} ` +
        `(1 safe(s) at ${formatMoney(toMoney(VAULT_CAPACITY_PER_SAFE_PENCE))} each)`,
    );
    // Disabling is always possible, even with a band the vault can no longer hold.
    send(world, {
      type: 'cash.set-policy',
      enabled: false,
      minVaultPence: 0,
      maxVaultPence: capacity * 2,
    });
    expect(world.branches[0].cashPolicy).toEqual({
      enabled: false,
      auto: false,
      minVaultPence: 0,
      maxVaultPence: capacity * 2,
    });
    // And the boundary itself is accepted while enabling.
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 0,
      maxVaultPence: capacity,
    });
    expect(world.branches[0].cashPolicy.enabled).toBe(true);
  });

  it('treats missing fields as malformed', () => {
    const world = createWorld({ seed: 7 });
    const before = hashWorld(world);
    expect(
      rejectionReason(world, {
        type: 'cash.set-policy',
        enabled: true,
        minVaultPence: 0,
      } as unknown as Command),
    ).toBe('malformed command: cash.set-policy');
    expect(hashWorld(world)).toBe(before);
  });
});

describe('cash policy shipments at 08:00', () => {
  it('collects vault cash above the maximum down to the midpoint', () => {
    const world = createVaultedWorld(800_000);
    const branch = world.branches[0];
    const feesBefore = transitFeesPaid(world);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880);
    const collects = events.filter((event) => event.type === 'cash.policy-collect');
    expect(collects).toHaveLength(1);
    expect(collects[0]).toMatchObject({
      branchId: branch.id,
      amountPence: 500_000,
      targetPence: 300_000,
    });
    expect(getVaultCashBalance(world, branch)).toBe(300_000);
    expect(transitBalance(world)).toBe(500_000);
    expect(transitFeesPaid(world)).toBe(feesBefore + TRANSIT_FEE_PENCE);
    // Same rail as a manual collection: the transit credit lands at midnight.
    stepToTick(world, 3840);
    expect(transitBalance(world)).toBe(0);
    const credit = world.ledger.transactions.find(
      (tx) => tx.description === 'Cash collection credited',
    );
    const reservesEntry = credit?.entries.find((entry) => entry.accountId === ACCOUNT_IDS.reserves);
    expect(reservesEntry?.amount).toBe(500_000);
  });

  it('orders vault cash below the minimum up to the midpoint', () => {
    const world = createVaultedWorld(100_000);
    const branch = world.branches[0];
    const feesBefore = transitFeesPaid(world);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 500_000,
      maxVaultPence: 900_000,
    });
    const events = stepToTick(world, 2880);
    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      branchId: branch.id,
      requestedPence: 600_000,
      orderedPence: 600_000,
      shortfallPence: 0,
      targetPence: 700_000,
    });
    expect(getVaultCashBalance(world, branch)).toBe(700_000);
    expect(transitFeesPaid(world)).toBe(feesBefore + TRANSIT_FEE_PENCE);
  });

  it('does nothing while vault cash sits inside the band', () => {
    const world = createVaultedWorld(500_000);
    const feesBefore = transitFeesPaid(world);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 900_000,
    });
    const events = stepToTick(world, 2880);
    expect(policyEvents(events)).toHaveLength(0);
    expect(getVaultCashBalance(world, world.branches[0])).toBe(500_000);
    expect(transitFeesPaid(world)).toBe(feesBefore);
  });

  it('yields the morning to a manually scheduled order', () => {
    const world = createVaultedWorld(100_000);
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 500_000,
      maxVaultPence: 900_000,
    });
    stepToTick(world, 2870);
    const feesBefore = transitFeesPaid(world);
    send(world, { type: 'cash.order', amount: 200_000, branchId: branch.id });
    const events = stepToTick(world, 2880);
    // The manual delivery ships and charges its one fee; the rule stays quiet
    // even though the delivered vault cash is still below the minimum.
    expect(policyEvents(events)).toHaveLength(0);
    expect(getVaultCashBalance(world, branch)).toBe(300_000);
    expect(transitFeesPaid(world)).toBe(feesBefore + TRANSIT_FEE_PENCE);
  });

  it('orders only what reserves can cover and reports the shortfall', () => {
    const world = createVaultedWorld(100_000);
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 500_000,
      maxVaultPence: 900_000,
    });
    // Drain reserves until reserves - fee < the 600,000 pence the rule needs.
    // Reserve interest keeps accruing until the 08:00 tick, so read the balance
    // the tick before the shipment rather than the balance right after spending.
    const reserves = getReservesBalance(world);
    send(world, { type: 'debug.spend', amount: reserves - 400_000 });
    stepToTick(world, 2879);
    const reservesBeforeShipment = getReservesBalance(world);
    expect(reservesBeforeShipment).toBeLessThan(603_000);
    const events = stepToTick(world, 2880);
    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders).toHaveLength(1);
    const ordered = reservesBeforeShipment - TRANSIT_FEE_PENCE;
    expect(orders[0]).toMatchObject({
      requestedPence: 600_000,
      orderedPence: ordered,
      shortfallPence: 600_000 - ordered,
      targetPence: 700_000,
      shortfallReason: 'reserves',
    });
    expect(getVaultCashBalance(world, branch)).toBe(100_000 + ordered);
    // Reserves paid the delivery plus the fee; nothing was left for more.
    expect(getReservesBalance(world)).toBe(0);

    // With reserves at or below the fee the rule still reports, ships nothing
    // and charges nothing on the following morning.
    const feesBefore = transitFeesPaid(world);
    const nextEvents = stepToTick(world, 4320);
    const nextOrders = nextEvents.filter((event) => event.type === 'cash.policy-order');
    expect(nextOrders).toHaveLength(1);
    expect(nextOrders[0]).toMatchObject({
      orderedPence: 0,
      shortfallPence: 700_000 - (100_000 + ordered),
      shortfallReason: 'reserves',
    });
    expect(getVaultCashBalance(world, branch)).toBe(100_000 + ordered);
    expect(transitFeesPaid(world)).toBe(feesBefore);
  });

  it('still accepts and executes manual cash orders and collections', () => {
    const world = createVaultedWorld(500_000);
    const branch = world.branches[0];
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    // Vault 500,000 sits above the 400,000 maximum: without the manual
    // shipments pending the rule would collect at 08:00.
    send(world, { type: 'cash.order', amount: 50_000, branchId: branch.id });
    send(world, { type: 'cash.collect', amount: 50_000, branchId: branch.id });
    const feesBefore = transitFeesPaid(world);
    const events = stepToTick(world, 2880);
    expect(policyEvents(events)).toHaveLength(0);
    // Order delivered then collection picked up: net vault unchanged, two fees.
    expect(getVaultCashBalance(world, branch)).toBe(500_000);
    expect(transitBalance(world)).toBe(50_000);
    expect(transitFeesPaid(world)).toBe(feesBefore + 2 * TRANSIT_FEE_PENCE);
  });
});

describe('cash policy determinism and persistence', () => {
  it('replays a command log containing cash.set-policy to the same hash', () => {
    const run = (): { world: World; commandLog: CommandLogEntry[] } => {
      const world = createWorld({ seed: 3 });
      const commandLog: CommandLogEntry[] = [];
      const logged = (command: Command): void => {
        commandLog.push({ tick: world.tick, command });
        send(world, command);
      };
      for (const command of [
        { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 },
        { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 },
        { type: 'build.door', x: 1, y: 3 },
        { type: 'build.vault-door', x: 5, y: 3 },
        { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' },
        { type: 'room.assign', x: 7, y: 3, roomType: 'vault' },
        {
          type: 'cash.set-policy',
          enabled: true,
          minVaultPence: 100_000,
          maxVaultPence: 900_000,
        },
        { type: 'cash.order', amount: 500_000 },
      ] satisfies Command[]) {
        logged(command);
      }
      stepToTick(world, 2000);
      logged({ type: 'cash.collect', amount: 50_000 });
      stepToTick(world, 4320);
      return { world, commandLog };
    };

    const first = run();
    const second = run();
    const hash = hashWorld(first.world);
    // Same seed and same commands always hash the same.
    expect(hashWorld(second.world)).toBe(hash);
    // And the recorded command log replays to that hash.
    const result = replay({ seed: 3 }, first.commandLog, first.world.tick);
    expect(result.hash).toBe(hash);
  });

  it('preserves cashPolicy across a save round trip', () => {
    const world = createVaultedWorld(300_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 100_000,
      maxVaultPence: 500_000,
    });
    const restored = deserialise(serialise(world));
    expect(restored.branches[0].cashPolicy).toEqual(world.branches[0].cashPolicy);
    expect(restored.branches[0].cashPolicy).toEqual({
      enabled: true,
      auto: false,
      minVaultPence: toMoney(100_000),
      maxVaultPence: toMoney(500_000),
    });
    expect(hashWorld(restored)).toBe(hashWorld(world));
  });
});

describe('cashPolicy save validation', () => {
  it('rejects missing, inverted, fractional and non-boolean policies', () => {
    const world = createVaultedWorld(0);
    const save = JSON.parse(serialise(world)) as {
      version: number;
      world: { branches: Array<Record<string, unknown>> };
    };
    expect(save.version).toBe(SAVE_VERSION);

    const missing = structuredClone(save);
    delete missing.world.branches[0]?.['cashPolicy'];
    expect(() => deserialise(JSON.stringify(missing))).toThrow('Invalid save');

    const inverted = structuredClone(save);
    inverted.world.branches[0]!['cashPolicy'] = {
      auto: false,
      enabled: true,
      minVaultPence: 200,
      maxVaultPence: 100,
    };
    expect(() => deserialise(JSON.stringify(inverted))).toThrow('Invalid save');

    const fractional = structuredClone(save);
    fractional.world.branches[0]!['cashPolicy'] = {
      auto: false,
      enabled: true,
      minVaultPence: 1.5,
      maxVaultPence: 100,
    };
    expect(() => deserialise(JSON.stringify(fractional))).toThrow('Invalid save');

    const nonBoolean = structuredClone(save);
    nonBoolean.world.branches[0]!['cashPolicy'] = {
      auto: false,
      enabled: 'yes',
      minVaultPence: 0,
      maxVaultPence: 100,
    };
    expect(() => deserialise(JSON.stringify(nonBoolean))).toThrow('Invalid save');
  });
});

describe('busy-day guard', () => {
  function withHistory(world: World, pence: number): void {
    // Direct fixture mutation: a recorded busy day, as if the bank had
    // already served one. busyDayWithdrawalsPence reads this history.
    world.branches[0].withdrawnHistoryPence = [toMoney(pence)];
  }

  it('never collects the vault below the busy-day floor', () => {
    const world = createVaultedWorld(800_000);
    const branch = world.branches[0];
    withHistory(world, 600_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880);
    const collects = events.filter((event) => event.type === 'cash.policy-collect');
    expect(collects).toHaveLength(1);
    // Unguarded the rule would sweep 500,000 down to the 300,000 midpoint;
    // the floor of 600,000 keeps all but 200,000 in the vault.
    expect(collects[0]).toMatchObject({
      amountPence: 200_000,
      targetPence: 600_000,
    });
    if (collects[0]?.type === 'cash.policy-collect') {
      expect(collects[0].guardKeptPence).toBe(300_000);
    }
    expect(getVaultCashBalance(world, branch)).toBe(600_000);
  });

  it('blocks the sweep entirely when the vault already sits at the floor', () => {
    const world = createVaultedWorld(600_000);
    const branch = world.branches[0];
    withHistory(world, 600_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880);
    const collects = events.filter((event) => event.type === 'cash.policy-collect');
    // Vault 600,000 is above the 400,000 maximum, so the unguarded rule
    // would collect; the guard holds everything. The event says so with a
    // zero collection rather than silence.
    expect(collects).toHaveLength(1);
    expect(collects[0]).toMatchObject({ amountPence: 0, targetPence: 600_000 });
    if (collects[0]?.type === 'cash.policy-collect') {
      expect(collects[0].guardKeptPence).toBe(300_000);
    }
    expect(getVaultCashBalance(world, branch)).toBe(600_000);
  });

  it('orders up against the floor even when the vault is above the band minimum', () => {
    const world = createVaultedWorld(300_000);
    const branch = world.branches[0];
    withHistory(world, 600_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880);
    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders).toHaveLength(1);
    // Vault 300,000 is inside the 200k-400k band, but the floor is 600,000:
    // the rule orders up to it.
    expect(orders[0]).toMatchObject({
      requestedPence: 300_000,
      targetPence: 600_000,
    });
    if (orders[0]?.type === 'cash.policy-order') {
      expect(orders[0].guardAddedPence).toBe(300_000);
    }
    expect(getVaultCashBalance(world, branch)).toBe(600_000);
  });

  it('adds bookings due on top of the guarded order target', () => {
    const world = createVaultedWorld(300_000);
    const branch = world.branches[0];
    withHistory(world, 600_000);
    const today = Math.floor(world.tick / 1440) + 1;
    branch.withdrawalBookings.push({
      id: 'booking-x',
      branchId: branch.id,
      accountId: 'acct-x',
      amountPence: toMoney(100_000),
      bookedDay: today,
      collectDay: today + 1,
      close: false,
    });
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    // The booking is due tomorrow, so tonight's floor does not include it;
    // once due, floor rises by the booking amount. This run steps into the
    // day the booking is due.
    const events = stepToTick(world, 2880 + 1440);
    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders.length).toBeGreaterThanOrEqual(1);
    const last = orders[orders.length - 1];
    if (last?.type === 'cash.policy-order') {
      // Floor 700,000 (600k busy + 100k booking) dominates, and already
      // contains the booking: the target is the floor, not floor + booking.
      expect(last.targetPence).toBe(700_000);
    }
  });

  it('when the midpoint dominates, the order target is midpoint plus bookings', () => {
    const world = createVaultedWorld(100_000);
    const branch = world.branches[0];
    // Small busy day: floor 50,000 + 100,000 bookings = 150,000, below the
    // 300,000 midpoint. The order target is midpoint + bookings = 400,000.
    withHistory(world, 50_000);
    const today = Math.floor(world.tick / 1440) + 1;
    branch.withdrawalBookings.push({
      id: 'booking-y',
      branchId: branch.id,
      accountId: 'acct-y',
      amountPence: toMoney(100_000),
      bookedDay: today,
      collectDay: today + 1,
      close: false,
    });
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880 + 1440);
    const orders = events.filter((event) => event.type === 'cash.policy-order');
    expect(orders.length).toBeGreaterThanOrEqual(1);
    const last = orders[orders.length - 1];
    if (last?.type === 'cash.policy-order') {
      expect(last.targetPence).toBe(400_000);
    }
  });

  it('with no history the guard changes nothing', () => {
    // Same scenario as the unguarded pin above: no history, no bookings.
    const world = createVaultedWorld(800_000);
    send(world, {
      type: 'cash.set-policy',
      enabled: true,
      minVaultPence: 200_000,
      maxVaultPence: 400_000,
    });
    const events = stepToTick(world, 2880);
    const collects = events.filter((event) => event.type === 'cash.policy-collect');
    expect(collects).toHaveLength(1);
    expect(collects[0]).toMatchObject({ amountPence: 500_000, targetPence: 300_000 });
    if (collects[0]?.type === 'cash.policy-collect') {
      expect(collects[0].guardKeptPence).toBe(0);
    }
  });
});
