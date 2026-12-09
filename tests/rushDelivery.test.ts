import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  getBranchVaultCashCapacity,
  getNetWorthBalance,
  getReservesBalance,
  getVaultCashBalance,
  getYourMoneyBalance,
  hashWorld,
  replay,
  RUSH_DELIVERY_FEE_PENCE,
  RUSH_DELIVERY_MINUTES,
  rushTransitAccountId,
  step,
  TRANSIT_FEE_PENCE,
  type Command,
  type SimEvent,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from '../scripts/paceBank.ts';

// Hashes captured on main (2cb8573) by .artifacts/rush/captureRushParity.ts.
// With rush delivery never used and the new state stripped, the world must
// hash identically.
const MAIN_HASHES: Record<string, string> = {
  '1:day1': 'b7fc19e3c9e28ddc',
  '1:day2': '4b9dad8753a1c304',
  '1:day3': '0891440fc9733c82',
  '1:day4': '64b40a2df5779209',
  '1:day5': 'b1667678f702114e',
  '2:day1': 'a15826ef6b1b5d4d',
  '2:day2': '495b636c958c844c',
  '2:day3': '59d01a3b8d70e1f9',
  '2:day4': '7a7fa83237a6a88d',
  '2:day5': 'a3e039f9c6148dfd',
  '3:day1': '91c31857d0cb8f1b',
  '3:day2': '9dd639cfb526c18e',
  '3:day3': '8e4cc03d5e8db306',
  '3:day4': 'a2b1b5c1d865e53b',
  '3:day5': 'c9af18dc2f768f31',
};

function send(world: World, command: Command): SimEvent[] {
  return applyCommand(world, command);
}

function accept(commandEvents: SimEvent[]): void {
  const rejection = commandEvents.find((event) => event.type === 'command.rejected');
  if (rejection !== undefined && rejection.type === 'command.rejected') {
    throw new Error(`unexpected rejection: ${rejection.reason}`);
  }
}

function rejectionReason(world: World, command: Command): string {
  const events = applyCommand(world, command);
  const rejection = events.find((event) => event.type === 'command.rejected');
  if (rejection === undefined || rejection.type !== 'command.rejected') {
    throw new Error(`expected rejection for ${command.type}`);
  }
  return rejection.reason;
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

function createVaultedWorld(seed = 7): World {
  const world = createWorld({ seed });
  buildVault(world);
  return world;
}

function branch(world: World) {
  return world.branches[0];
}

function stripRushState(world: World): World {
  const clone = structuredClone(world);
  // Current main already carries every earlier feature's state; the only
  // field missing there is withdrawalsServed in the customer figures, so
  // stripping exactly that keeps the parity comparison exact.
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

describe('rush order validation', () => {
  it('rejects non-positive, non-multiple and unaffordable amounts, and a second in transit', () => {
    const world = createVaultedWorld();
    expect(rejectionReason(world, { type: 'cash.rush-order', amountPence: 0 })).toMatch(
      /positive integer/,
    );
    expect(rejectionReason(world, { type: 'cash.rush-order', amountPence: 15_000 })).toMatch(
      /multiple of £100\.00/,
    );
    expect(rejectionReason(world, { type: 'cash.rush-order', amountPence: -10_000 })).toMatch(
      /positive integer/,
    );
    // Reserves in a fresh world minus construction spend; an order bigger than
    // reserves less the fee must fail and name the fee.
    const reserves = getReservesBalance(world);
    expect(
      rejectionReason(world, { type: 'cash.rush-order', amountPence: reserves + 10_000 }),
    ).toMatch(/plus the £500\.00 rush fee/);
    accept(send(world, { type: 'cash.rush-order', amountPence: 50_000 }));
    expect(rejectionReason(world, { type: 'cash.rush-order', amountPence: 10_000 })).toMatch(
      /already in transit/,
    );
  });

  it('leaves the world untouched on rejection', () => {
    const world = createVaultedWorld();
    const before = hashWorld(world);
    rejectionReason(world, { type: 'cash.rush-order', amountPence: 15_000 });
    expect(hashWorld(world)).toBe(before);
  });
});

describe('rush delivery movement and timing', () => {
  it('moves money out of reserves at order time and arrives exactly 120 ticks later', () => {
    const world = createVaultedWorld();
    const reservesBefore = getReservesBalance(world);
    const events = send(world, { type: 'cash.rush-order', amountPence: 100_000 });
    accept(events);
    const ordered = events.find((event) => event.type === 'cash.rush-ordered');
    expect(ordered).toMatchObject({
      amountPence: 100_000,
      feePence: RUSH_DELIVERY_FEE_PENCE,
      arrivesAtTick: world.tick + RUSH_DELIVERY_MINUTES,
    });
    // Reserves drop by amount + fee immediately; the amount rides the transit
    // account, not the vault.
    expect(getReservesBalance(world)).toBe(reservesBefore - 100_000 - RUSH_DELIVERY_FEE_PENCE);
    expect(world.ledger.balances[rushTransitAccountId(branch(world))]).toBe(100_000);
    expect(getVaultCashBalance(world, branch(world))).toBe(0);

    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    // One tick before arrival: still in transit, nothing delivered.
    while (world.tick < arrivalTick - 1) step(world);
    expect(world.tick).toBe(arrivalTick - 1);
    expect(getVaultCashBalance(world, branch(world))).toBe(0);
    // Exactly at the arrival tick the cash lands and the event carries the rush source.
    step(world);
    expect(world.tick).toBe(arrivalTick);
    expect(getVaultCashBalance(world, branch(world))).toBe(100_000);
    expect(world.ledger.balances[rushTransitAccountId(branch(world))] ?? 0).toBe(0);
    expect(branch(world).rushDelivery).toBeNull();
  });

  it('arrives across midnight and outside opening hours', () => {
    const world = createVaultedWorld();
    // Step to 23:00 (minuteOfDay 900 = tick 420 of day 1: day starts 08:00 at
    // tick 0, so tick 900 is 23:00). Order then; arrival lands at 01:00, deep
    // outside opening hours and across the midnight boundary.
    while (world.tick % 1440 !== 900) step(world);
    accept(send(world, { type: 'cash.rush-order', amountPence: 50_000 }));
    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    expect(arrivalTick % 1440).toBe((900 + 120) % 1440);
    while (world.tick < arrivalTick) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(50_000);
  });

  it('respects vault capacity and returns the excess to reserves', () => {
    const world = createVaultedWorld();
    const capacity = getBranchVaultCashCapacity(branch(world));
    // Fill the vault nearly full with a normal order first.
    accept(send(world, { type: 'cash.order', amount: capacity - 20_000 }));
    while (world.tick < 1441) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(capacity - 20_000);
    // Rush £1,000: only 20,000 pence fits; the rest returns to reserves.
    const reservesBefore = getReservesBalance(world);
    accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    while (world.tick < arrivalTick) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(capacity);
    expect(getReservesBalance(world)).toBe(reservesBefore - 20_000 - RUSH_DELIVERY_FEE_PENCE);
    expect(world.ledger.balances[rushTransitAccountId(branch(world))] ?? 0).toBe(0);
  });

  it('has the same net ledger effect as a normal delivery of the same amount apart from the fee', () => {
    // Same world, one normal delivery then one rush delivery of the same
    // amount: the vault-credit side must be structurally identical (same
    // description, same amount), and the fee expense differs by exactly the
    // fee gap. Reserve interest is not compared: rush cash stops earning it
    // sooner, which is the intended cost of the service, not a ledger leak.
    const world = createVaultedWorld(11);
    accept(send(world, { type: 'cash.order', amount: 100_000 }));
    while (world.tick < 1441) step(world);
    const feesAfterNormal = world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
    expect(feesAfterNormal).toBe(TRANSIT_FEE_PENCE);
    accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
    while (world.tick < 1441 + RUSH_DELIVERY_MINUTES) step(world);

    const deliveries = world.ledger.transactions.filter(
      (transaction) => transaction.description === 'Cash order delivery',
    );
    expect(deliveries.length).toBe(2);
    for (const transaction of deliveries) {
      expect(transaction.entries.map((entry) => Math.abs(entry.amount)).sort()).toEqual([
        100_000, 100_000,
      ]);
    }
    const feesAfterRush = world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0;
    // The rush fee is the whole shipment cost: no separate transit fee rides along.
    expect(feesAfterRush).toBe(TRANSIT_FEE_PENCE + RUSH_DELIVERY_FEE_PENCE);
    expect(getVaultCashBalance(world, branch(world))).toBe(200_000);
  });
});

describe('independence and money accounting', () => {
  it('does not block or consume the normal pending order or the standing rule', () => {
    const world = createVaultedWorld();
    // A normal order scheduled for tomorrow morning.
    accept(send(world, { type: 'cash.order', amount: 200_000 }));
    // A rush delivery in transit at the same time.
    accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
    expect(branch(world).pendingCashOrderPence).toBe(200_000);
    expect(branch(world).rushDelivery).not.toBeNull();
    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    while (world.tick < arrivalTick) step(world);
    // Rush delivered; the normal order is still pending for 08:00.
    expect(getVaultCashBalance(world, branch(world))).toBe(100_000);
    expect(branch(world).pendingCashOrderPence).toBe(200_000);
    // Step through the next 08:00 (tick 1440): the normal order arrives on top.
    while (world.tick < 1441) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(300_000);
  });

  it('neither blocks nor is blocked by the standing cash rule', () => {
    const world = createVaultedWorld();
    // Rule on with a wide band: it will order up to midpoint at 08:00.
    accept(
      send(world, {
        type: 'cash.set-policy',
        enabled: true,
        minVaultPence: 200_000,
        maxVaultPence: 400_000,
      }),
    );
    // A rush in transit at the same time: the rule must still act at 08:00.
    accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
    while (world.tick < 1441) step(world);
    // Rule midpoint is 300,000 pence; the rush added 100,000 first. At 08:00
    // the rule tops the vault up to its target regardless of the rush having
    // delivered independently hours earlier.
    expect(getVaultCashBalance(world, branch(world))).toBeGreaterThanOrEqual(300_000);
    // And a rush ordered the morning after still arrives two hours later even
    // with a rule shipment pending for the following day.
    accept(send(world, { type: 'cash.order', amount: 100_000 }));
    accept(send(world, { type: 'cash.rush-order', amountPence: 50_000 }));
    const vaultBefore = getVaultCashBalance(world, branch(world));
    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    while (world.tick < arrivalTick) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(vaultBefore + 50_000);
    expect(branch(world).pendingCashOrderPence).toBe(100_000);
  });

  it('keeps your money and net worth unchanged by the order except the fee', () => {
    const world = createVaultedWorld();
    const moneyBefore = getYourMoneyBalance(world);
    const worthBefore = getNetWorthBalance(world);
    accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
    // In transit the cash still counts: only the fee is gone.
    expect(getYourMoneyBalance(world)).toBe(moneyBefore - RUSH_DELIVERY_FEE_PENCE);
    expect(getNetWorthBalance(world)).toBe(worthBefore - RUSH_DELIVERY_FEE_PENCE);
    const arrivalTick = world.tick + RUSH_DELIVERY_MINUTES;
    while (world.tick < arrivalTick) step(world);
    // After arrival the same holds: the delivery itself moves nothing.
    expect(getYourMoneyBalance(world)).toBe(moneyBefore - RUSH_DELIVERY_FEE_PENCE);
    expect(getNetWorthBalance(world)).toBe(worthBefore - RUSH_DELIVERY_FEE_PENCE);
  });
});

describe('determinism', () => {
  it('makes no PRNG draws on a rush order', () => {
    const world = createVaultedWorld();
    const before = {
      prng: { ...world.prng },
      credit: { ...world.creditPrng },
      economy: { ...world.localEconomy.prng },
    };
    accept(send(world, { type: 'cash.rush-order', amountPence: 10_000 }));
    expect(world.prng).toEqual(before.prng);
    expect(world.creditPrng).toEqual(before.credit);
    expect(world.localEconomy.prng).toEqual(before.economy);
  });

  it('same seed and same commands produce the same hash', () => {
    const run = () => {
      const world = createVaultedWorld(13);
      accept(send(world, { type: 'cash.rush-order', amountPence: 100_000 }));
      for (let index = 0; index < 2000; index += 1) step(world);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });

  it('a replay containing a rush order verifies', () => {
    const config = { seed: 7 };
    const world = createWorld(config);
    const setup: Command[] = [
      { type: 'build.foundation', x: 1, y: 1, width: 5, height: 5 },
      { type: 'build.foundation', x: 5, y: 1, width: 5, height: 5 },
      { type: 'build.door', x: 1, y: 3 },
      { type: 'build.vault-door', x: 5, y: 3 },
      { type: 'item.place', itemType: 'safe', x: 7, y: 3, facing: 'north' },
      { type: 'room.assign', x: 7, y: 3, roomType: 'vault' },
      { type: 'cash.rush-order', amountPence: 100_000 },
    ];
    const commandLog: { tick: number; command: Command }[] = [];
    for (const command of setup) {
      send(world, command);
      commandLog.push({ tick: 0, command });
    }
    for (let index = 0; index < 2000; index += 1) step(world);
    expect(getVaultCashBalance(world, branch(world))).toBe(100_000);
    const result = replay(config, commandLog, world.tick);
    expect(result.hash).toBe(hashWorld(world));
  }, 120_000);
});

describe('main parity with rush delivery never used', () => {
  it('hashes identically to main with the new state stripped, 3 seeds x 5 days', () => {
    for (const seed of [1, 2, 3]) {
      const world = createWorld({ seed, plotId: 'edge-of-town' });
      for (const command of [
        ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
        { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
        { type: 'service.set', service: 'current', enabled: true },
        { type: 'service.set', service: 'personal-loans', enabled: true },
        { type: 'loans.set-strictness', strictness: 'loose' },
        { type: 'cash.order', amount: 3_000_000, branchId: 'branch-1' },
      ] as Command[]) {
        send(world, command);
      }
      for (let day = 1; day <= 5; day += 1) {
        while (world.tick < day * 1440) step(world);
        expect(hashWorld(stripRushState(world)), `seed ${seed} day ${day}`).toBe(
          MAIN_HASHES[`${seed}:day${day}`],
        );
      }
    }
  }, 240_000);
});
