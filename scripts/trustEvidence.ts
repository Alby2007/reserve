// Evidence harness for docs/evidence/trust-recovery.md. Runs on BOTH main and
// the branch: withdrawalsServed is never read here, so the same script works
// against either sim version.
//
// Two starting points, same four responses as the rush-delivery evidence:
//   RECOVERY — the PR #88 pure cash crisis: 45 days with a starved vault
//     floor, trust already 0 at the first refusal midnight.
//   PREVENTION — a healthy bank: same build but a comfortable cash floor
//     during growth, so it reaches day 45 with high trust; the floor is then
//     dropped below a busy day and the first refusals arrive from high trust.
// Each response runs 30 days with per-day rows. Seeds 11/23, natural economy
// and forced slump. Prints JSON lines.

import {
  ACCOUNT_IDS,
  CUSTOMER_ARRIVAL_END_MINUTE,
  CUSTOMER_ARRIVAL_START_MINUTE,
  applyCommand,
  busyDayWithdrawalsPence,
  getBranchVaultCashCapacity,
  createWorld,
  emergencyBorrowingLimitPence,
  getDepositsBalance,
  getNetWorthBalance,
  getReservesBalance,
  getVaultCashBalance,
  getActiveBranch,
  step,
  worldTimeAtTick,
  type Command,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from './paceBank.ts';

const TICKS_PER_DAY = 1440;
const RUSH_AMOUNT = 2_000_000;
const RUSH_VAULT_TRIGGER = 100_000;

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function branch(world: World) {
  return getActiveBranch(world);
}

interface DayRow {
  day: number;
  reserves: number;
  trust: number;
  deposits: number;
  accounts: number;
  netWorth: number;
  refused: number;
  fees: number;
  interest: number;
}

function row(world: World): DayRow {
  return {
    day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
    reserves: getReservesBalance(world),
    trust: world.town.trust,
    deposits: getDepositsBalance(world),
    accounts: world.savingsAccounts.length,
    netWorth: getNetWorthBalance(world),
    refused: world.customerFiguresYesterday.withdrawalsRefused,
    fees: world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0,
    interest: world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0,
  };
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * TICKS_PER_DAY;
  while (world.tick < target) step(world);
}

function orderRushIfNeeded(world: World): void {
  const b = branch(world);
  if (b.rushDelivery !== null) return;
  if (getVaultCashBalance(world, b) >= RUSH_VAULT_TRIGGER) return;
  const affordable = Math.floor((getReservesBalance(world) - 50_000) / 10_000) * 10_000;
  const amount = Math.min(RUSH_AMOUNT, affordable);
  if (amount > 0) send(world, { type: 'cash.rush-order', amountPence: amount, branchId: b.id });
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

/** Recovery scenario: starved floor throughout, trust already gone. */
function buildRecoveryCrisis(seed: number): World {
  const world = createWorld({ seed, plotId: 'edge-of-town' });
  baseBank(world);
  stepDays(world, 1);
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 200_000,
    maxVaultPence: 400_000,
    branchId: 'branch-1',
  });
  stepDays(world, 44);
  for (let day = 0; day < 20; day += 1) {
    stepDays(world, 1);
    if (world.customerFiguresYesterday.withdrawalsRefused > 0) break;
  }
  return world;
}

/** Prevention scenario: comfortable floor during growth, dropped at day 45. */
function buildPreventionCrisis(seed: number): World {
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
  stepDays(world, 44);
  // The floor drops well below a busy day: the crisis starts from high trust.
  send(world, {
    type: 'cash.set-policy',
    enabled: true,
    minVaultPence: 200_000,
    maxVaultPence: 400_000,
    branchId: 'branch-1',
  });
  for (let day = 0; day < 20; day += 1) {
    stepDays(world, 1);
    if (world.customerFiguresYesterday.withdrawalsRefused > 0) break;
  }
  return world;
}

/**
 * The realistic responder: a player who sees the refusal alert mid-morning and
 * acts at once. Checked every 30 game minutes during customer-arrival hours.
 * When vault cash falls below the busy-day withdrawals figure and no rush is
 * in transit: borrow when reserves cannot cover the refill, then rush as much
 * as the vault can hold, capped by reserves after the fee, rounded down to the
 * £100 multiple the command requires.
 */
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

type ResponseKind = 'nothing' | 'order' | 'rush' | 'borrow-rush' | 'realistic';

function runResponse(base: World, kind: ResponseKind, days: number): DayRow[] {
  const world = structuredClone<World>(base);
  const rows: DayRow[] = [];
  if (kind === 'order') {
    send(world, { type: 'cash.order', amount: RUSH_AMOUNT, branchId: branch(world).id });
  }
  if (kind === 'borrow-rush') {
    const limit = emergencyBorrowingLimitPence(world);
    const amount = Math.floor(limit / 10_000) * 10_000;
    if (amount > 0) send(world, { type: 'reserves.borrow', amountPence: amount });
  }
  for (let day = 0; day < days; day += 1) {
    const target = world.tick + TICKS_PER_DAY;
    while (world.tick < target) {
      step(world);
      if (kind === 'rush' || kind === 'borrow-rush') orderRushIfNeeded(world);
      if (kind === 'realistic' && world.tick % 30 === 0) realisticResponse(world);
    }
    rows.push(row(world));
  }
  return rows;
}

for (const scenario of ['recovery', 'prevention'] as const) {
  for (const seed of [11, 23]) {
    const crisis =
      scenario === 'recovery' ? buildRecoveryCrisis(seed) : buildPreventionCrisis(seed);
    const trigger = row(crisis);
    for (const economy of ['natural', 'forced-slump'] as const) {
      const base = structuredClone<World>(crisis);
      if (economy === 'forced-slump') base.localEconomy.condition = 'slump';
      const kinds =
        scenario === 'prevention'
          ? (['nothing', 'order', 'rush', 'borrow-rush', 'realistic'] as const)
          : (['nothing', 'order', 'rush', 'borrow-rush'] as const);
      for (const kind of kinds) {
        const rows = runResponse(base, kind, 30);
        console.log(JSON.stringify({ scenario, economy, seed, kind, trigger, rows }));
      }
    }
  }
}
