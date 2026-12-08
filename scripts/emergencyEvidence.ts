// Evidence harness for docs/evidence/emergency-borrowing.md.
//
// Scenario: a bank with a working loan book and a vault cash floor far below
// busy-day withdrawals (no standing cash rule, one small initial delivery).
// Once loans and deposits exist, both tellers are fired on the same morning;
// service collapses, the vault drains, and withdrawals start being refused.
// At the first midnight with refused withdrawals on the board the world is
// cloned into three responses, each run 30 further days:
//   A. do nothing
//   B. borrow the maximum and order cash with the proceeds
//   C. borrow the maximum, order cash, and repay once deposits have been
//      stable-or-rising for three consecutive midnights
// Run in a steady economy, and again with the economy forced into slump at
// the branch point. Prints JSON lines for aggregation.

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  emergencyBorrowingLimitPence,
  getActiveBranch,
  getDepositsBalance,
  getEmergencyBorrowingOwed,
  getNetWorthBalance,
  getReservesBalance,
  step,
  type Command,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from './paceBank.ts';

const TICKS_PER_DAY = 1440;

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function tellerIds(world: World): string[] {
  return getActiveBranch(world)
    .staff.filter((member) => member.role === 'teller' && !member.fired)
    .map((member) => member.id);
}

interface DayRow {
  day: number;
  reserves: number;
  owed: number;
  trust: number;
  deposits: number;
  netWorth: number;
  refused: number;
  interestTotal: number;
}

function row(world: World): DayRow {
  return {
    day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
    reserves: getReservesBalance(world),
    owed: getEmergencyBorrowingOwed(world),
    trust: world.town.trust,
    deposits: getDepositsBalance(world),
    netWorth: getNetWorthBalance(world),
    refused: world.customerFiguresYesterday.withdrawalsRefused,
    interestTotal: world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0,
  };
}

function stepDays(world: World, days: number): void {
  const target = world.tick + days * TICKS_PER_DAY;
  while (world.tick < target) step(world);
}

/** Builds the crisis and returns the world on the morning after the first
 * midnight whose figures show refused withdrawals. */
function buildCrisis(seed: number): World {
  const world = createWorld({ seed, plotId: 'edge-of-town' });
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
  // A single small delivery and no standing rule: the vault floor is far
  // below what busy days will need once the bank grows.
  send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-1' });

  // Grow the bank for 45 days: loan book and deposits build up.
  stepDays(world, 45);
  // Fire both tellers on the spot: counter service collapses.
  for (const id of tellerIds(world)) {
    send(world, { type: 'staff.fire', staffId: id });
  }
  // Step until a midnight reports refused withdrawals (cap 20 days).
  for (let day = 0; day < 20; day += 1) {
    stepDays(world, 1);
    if (world.customerFiguresYesterday.withdrawalsRefused > 0) break;
  }
  return world;
}

type ResponseKind = 'nothing' | 'borrow' | 'borrow-repay';

function runResponse(base: World, kind: ResponseKind, days: number): DayRow[] {
  const world = structuredClone<World>(base);
  const rows: DayRow[] = [];
  if (kind !== 'nothing') {
    const limit = emergencyBorrowingLimitPence(world);
    const amount = Math.floor(limit / 10_000) * 10_000;
    if (amount > 0) {
      send(world, { type: 'reserves.borrow', amountPence: amount });
      send(world, { type: 'cash.order', amount, branchId: 'branch-1' });
    }
  }
  let stableNights = 0;
  let repaid = false;
  let lastDeposits = getDepositsBalance(world);
  for (let day = 0; day < days; day += 1) {
    stepDays(world, 1);
    if (kind === 'borrow-repay' && !repaid) {
      const deposits = getDepositsBalance(world);
      stableNights = deposits >= lastDeposits ? stableNights + 1 : 0;
      lastDeposits = deposits;
      const owed = getEmergencyBorrowingOwed(world);
      if (stableNights >= 3 && owed > 0) {
        const reserves = getReservesBalance(world);
        const repay = Math.min(owed, Math.floor(reserves / 10_000) * 10_000);
        if (repay > 0) send(world, { type: 'reserves.repay', amountPence: repay });
        repaid = true;
      }
    }
    rows.push(row(world));
  }
  return rows;
}

for (const economy of ['natural', 'forced-slump'] as const) {
  for (const seed of [11, 23]) {
    const crisis = buildCrisis(seed);
    const trigger = row(crisis);
    if (economy === 'forced-slump') {
      crisis.localEconomy.condition = 'slump';
    }
    for (const kind of ['nothing', 'borrow', 'borrow-repay'] as const) {
      const rows = runResponse(crisis, kind, 30);
      console.log(
        JSON.stringify({
          economy,
          seed,
          kind,
          trigger,
          first: rows[0],
          last: rows[rows.length - 1],
          refusedTotal: rows.reduce((sum, r) => sum + r.refused, 0),
          finalEconomy: rows.length > 0 ? undefined : undefined,
        }),
      );
    }
  }
}
