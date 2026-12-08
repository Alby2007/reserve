// Evidence harness for docs/evidence/daily-cash-limit.md. A genuine liquidity
// crisis: a heavily lent bank (loose lending for 45 days eats reserves), in a
// forced slump, with trust pushed below 30 at the start (set directly here,
// documented in the evidence doc), the standing cash rule on with the
// busy-day guard, notice on at the suggested threshold, and the realistic
// responder including emergency borrowing and rush delivery. Three cells:
//   1. no limit — confirm the bank exhausts reserves plus borrowing;
//   2. limit turned on at the first refused withdrawal, at £500;
//   3. the same, turned off once trust has been above 50 for three days in a row.
// Seeds 11/23, 30 days. Prints JSON lines.

import {
  ACCOUNT_IDS,
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  applyCommand,
  busyDayWithdrawalsPence,
  createWorld,
  emergencyBorrowingLimitPence,
  getActiveBranch,
  getBranchVaultCashCapacity,
  getDepositsBalance,
  getEmergencyBorrowingOwed,
  getReservesBalance,
  getVaultCashBalance,
  step,
  suggestedNoticeThresholdPence,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from './paceBank.ts';

const TICKS_PER_DAY = 1440;

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function branch(world: World) {
  return getActiveBranch(world);
}

function baseBank(world: World): void {
  for (const command of [
    ...paceBankCommands(false, { tellerCount: 2, completeLoanDesk: true }),
    { type: 'staff.hire', role: 'loan-officer', branchId: 'branch-1' },
    { type: 'service.set', service: 'current', enabled: true },
    { type: 'service.set', service: 'personal-loans', enabled: true },
    { type: 'loans.set-band-rate', band: 'high', rateBps: 1000 },
    { type: 'loans.set-band-rate', band: 'medium', rateBps: 800 },
    { type: 'loans.set-band-rate', band: 'low', rateBps: 700 },
    { type: 'loans.set-strictness', strictness: 'loose' },
  ] as Command[]) {
    send(world, command);
  }
  send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-1' });
}

/** Heavily lent bank: 45 days of loose lending, then the vault floor drops. */
function buildLiquidityCrisis(seed: number): World {
  const world = createWorld({ seed, plotId: 'edge-of-town' });
  baseBank(world);
  stepDays(world, 1);
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 2_000_000,
    maxVaultPence: 4_000_000,
    branchId: 'branch-1',
  });
  stepDays(world, 59);
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 100_000,
    maxVaultPence: 200_000,
    branchId: 'branch-1',
  });
  // The documented push: trust forced below 30 at the start, the town already
  // nervous, in a forced slump. The run begins immediately.
  world.town.trust = 12;
  world.localEconomy.condition = 'slump';
  return world;
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * TICKS_PER_DAY;
  while (world.tick < target) step(world);
}

function realisticResponse(world: World): void {
  const b = branch(world);
  if (b.rushDelivery !== null) return;
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute < CUSTOMER_ARRIVAL_START_MINUTE || minute >= CUSTOMER_ARRIVAL_END_MINUTE) return;
  const vaultCash = getVaultCashBalance(world, b);
  if (vaultCash >= busyDayWithdrawalsPence(b)) return;
  const room = Math.max(0, getBranchVaultCashCapacity(b) - vaultCash);
  if (room < 10_000) return;
  let reserves = getReservesBalance(world);
  const wanted = Math.floor(room / 10_000) * 10_000;
  if (reserves < wanted + 50_000) {
    const gap = wanted + 50_000 - reserves;
    const borrowAmount = Math.min(
      Math.floor(emergencyBorrowingLimitPence(world) / 10_000) * 10_000,
      Math.ceil(gap / 10_000) * 10_000,
    );
    if (borrowAmount > 0) send(world, { type: 'reserves.borrow', amountPence: borrowAmount });
    reserves = getReservesBalance(world);
  }
  const amount = Math.min(wanted, Math.floor((reserves - 50_000) / 10_000) * 10_000);
  if (amount > 0) send(world, { type: 'cash.rush-order', amountPence: amount, branchId: b.id });
}

type CellKind = 'no-limit' | 'limit-on' | 'limit-then-off';

function runCell(base: World, kind: CellKind, days: number): unknown {
  const world = structuredClone<World>(base);
  const b = branch(world);
  send(world, {
    type: 'cash.set-notice-threshold',
    enabled: true,
    thresholdPence: suggestedNoticeThresholdPence(world),
    branchId: b.id,
  });
  const rows: unknown[] = [];
  let limitActive = false;
  let recoveryStreak = 0;
  for (let day = 0; day < days; day += 1) {
    const target = world.tick + TICKS_PER_DAY;
    let booked = 0;
    let collected = 0;
    while (world.tick < target) {
      for (const event of step(world)) {
        if (event.type === 'withdrawal.booked') booked += 1;
        if (event.type === 'withdrawal.collected') collected += 1;
      }
      if ((kind === 'limit-on' || kind === 'limit-then-off') && !limitActive) {
        if (world.customerFiguresToday.withdrawalsRefused > 0) {
          send(world, { type: 'cash.set-daily-limit', enabled: true, limitPence: 50_000 });
          limitActive = true;
        }
      }
      if (kind === 'limit-then-off' && limitActive && world.dailyCashLimit.enabled) {
        if (world.town.trust > 50) {
          recoveryStreak += 1;
        }
      }
      if (world.tick % 30 === 0) realisticResponse(world);
    }
    // End-of-day: the recovery streak counts consecutive DAYS above 50.
    if (kind === 'limit-then-off' && limitActive && world.dailyCashLimit.enabled) {
      if (world.town.trust <= 50) recoveryStreak = 0;
      if (recoveryStreak >= 3) {
        send(world, { type: 'cash.set-daily-limit', enabled: false, limitPence: 50_000 });
      }
    }
    rows.push({
      day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
      reserves: getReservesBalance(world),
      trust: world.town.trust,
      deposits: getDepositsBalance(world),
      accounts: world.savingsAccounts.length,
      refused: world.customerFiguresYesterday.withdrawalsRefused,
      limited: world.customerFiguresYesterday.withdrawalsLimited,
      lost: world.customerFiguresYesterday.accountsLost,
      booked,
      collected,
      owed: getEmergencyBorrowingOwed(world),
      fees: world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0,
      interest: world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0,
      limitOn: world.dailyCashLimit.enabled,
    });
  }
  return rows;
}

for (const seed of [11, 23]) {
  const crisis = buildLiquidityCrisis(seed);
  const trigger = {
    trust: crisis.town.trust,
    reserves: getReservesBalance(crisis),
    deposits: getDepositsBalance(crisis),
    accounts: crisis.savingsAccounts.length,
    borrowLimit: emergencyBorrowingLimitPence(crisis),
  };
  for (const kind of ['no-limit', 'limit-on', 'limit-then-off'] as const) {
    const rows = runCell(crisis, kind, 30);
    console.log(JSON.stringify({ seed, kind, trigger, rows }));
  }
}
