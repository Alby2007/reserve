// Evidence harness for docs/evidence/withdrawal-notice.md. Runs ONLY on the
// branch (notice state does not exist on main). Prevention scenario from the
// trust-recovery evidence: a healthy bank whose vault floor drops below a
// busy day, first refusals arriving from high trust. Realistic responder in
// all three configurations so the comparison isolates the notice mechanism:
//   1. notice off — main behaviour;
//   2. notice on at the suggested threshold, standing cash rule OFF,
//      realistic responder only;
//   3. notice on, standing cash rule ON (which now covers bookings),
//      plus the responder.
// Bookings made/collected are counted from the withdrawal events each day.
// Seeds 11/23, natural economy and forced slump, 30 days. Prints JSON lines.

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
  getNetWorthBalance,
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

interface DayRow {
  day: number;
  reserves: number;
  trust: number;
  deposits: number;
  accounts: number;
  netWorth: number;
  refused: number;
  booked: number;
  collected: number;
  owed: number;
  fees: number;
  interest: number;
}

function row(world: World, booked: number, collected: number): DayRow {
  return {
    day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
    reserves: getReservesBalance(world),
    trust: world.town.trust,
    deposits: getDepositsBalance(world),
    accounts: world.savingsAccounts.length,
    netWorth: getNetWorthBalance(world),
    refused: world.customerFiguresYesterday.withdrawalsRefused,
    booked,
    collected,
    owed: getEmergencyBorrowingOwed(world),
    fees: world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0,
    interest: world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0,
  };
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * TICKS_PER_DAY;
  while (world.tick < target) step(world);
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

/** The realistic responder, identical to the trust-recovery harness. */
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

type ConfigKind = 'notice-off' | 'notice-on' | 'notice-and-rule' | 'off-rule-off';

function runConfig(base: World, kind: ConfigKind, days: number): DayRow[] {
  const world = structuredClone<World>(base);
  const rows: DayRow[] = [];
  const b = branch(world);
  if (kind !== 'notice-off') {
    send(world, {
      type: 'cash.set-notice-threshold',
      enabled: true,
      thresholdPence: suggestedNoticeThresholdPence(world),
      branchId: b.id,
    });
  }
  if (kind === 'notice-on' || kind === 'off-rule-off') {
    // Isolate the manual response: no standing rule behind it.
    send(world, {
      type: 'cash.set-policy',
      enabled: false,
      minVaultPence: b.cashPolicy.minVaultPence,
      maxVaultPence: b.cashPolicy.maxVaultPence,
      branchId: b.id,
    });
  }
  for (let day = 0; day < days; day += 1) {
    const target = world.tick + TICKS_PER_DAY;
    let booked = 0;
    let collected = 0;
    while (world.tick < target) {
      for (const event of step(world)) {
        if (event.type === 'withdrawal.booked') booked += 1;
        if (event.type === 'withdrawal.collected') collected += 1;
      }
      if (world.tick % 30 === 0) realisticResponse(world);
    }
    rows.push(row(world, booked, collected));
  }
  return rows;
}

for (const seed of [11, 23]) {
  const crisis = buildPreventionCrisis(seed);
  const trigger = row(crisis, 0, 0);
  for (const economy of ['natural', 'forced-slump'] as const) {
    const base = structuredClone<World>(crisis);
    if (economy === 'forced-slump') base.localEconomy.condition = 'slump';
    for (const kind of ['off-rule-off'] as const) {
      const rows = runConfig(base, kind, 30);
      console.log(JSON.stringify({ economy, seed, kind, trigger, rows }));
    }
  }
}
