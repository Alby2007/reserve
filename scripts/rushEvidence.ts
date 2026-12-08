// Evidence harness for docs/evidence/rush-delivery.md.
//
// A PURE cash crisis: the bank keeps its tellers throughout. The standing
// cash rule floor is set far below a busy day's withdrawals, so the vault
// starts each morning at a low midpoint and busy afternoons drain it dry —
// the run is about cash, not service. At the first midnight reporting refused
// withdrawals the world is cloned into four responses, each run 30 days:
//   1. nothing — the standing rule keeps its low floor, unmodified;
//   2. order — one large normal next-day cash order at the trigger;
//   3. rush — rush deliveries only, repeated as needed;
//   4. borrow+rush — maximum emergency borrowing at the trigger, then the
//      same rush rule.
// Rush rule for responses 3/4, documented so the comparison is reproducible:
// whenever the vault drops below £1,000 and no rush delivery is in transit,
// order £20,000 by rush (capped to affordability in £100 steps). Response 2
// orders the same £20,000 once, by the normal next-day rail.
// Then response 4 is rerun on the PR #87 scenario with the tellers fired.
// Run on seeds 11 and 23, natural economy and forced slump. Prints JSON lines.

import {
  ACCOUNT_IDS,
  applyCommand,
  createWorld,
  emergencyBorrowingLimitPence,
  getDepositsBalance,
  getNetWorthBalance,
  getReservesBalance,
  getVaultCashBalance,
  getActiveBranch,
  step,
  type Command,
  type World,
} from '@reserve/sim';
import { paceBankCommands } from './paceBank.ts';

const TICKS_PER_DAY = 1440;
const RUSH_AMOUNT = 2_000_000; // £20,000
const RUSH_VAULT_TRIGGER = 100_000; // £1,000

function send(world: World, command: Command): void {
  applyCommand(world, command);
}

function branch(world: World) {
  return getActiveBranch(world);
}

interface DayRow {
  day: number;
  reserves: number;
  owed: number;
  trust: number;
  deposits: number;
  netWorth: number;
  refused: number;
  fees: number;
  interestTotal: number;
}

function row(world: World): DayRow {
  return {
    day: Math.floor(world.tick / TICKS_PER_DAY) + 1,
    reserves: getReservesBalance(world),
    owed: 0 - (world.ledger.balances[ACCOUNT_IDS.centralBankBorrowing] ?? 0),
    trust: world.town.trust,
    deposits: getDepositsBalance(world),
    netWorth: getNetWorthBalance(world),
    refused: world.customerFiguresYesterday.withdrawalsRefused,
    fees: world.ledger.balances[ACCOUNT_IDS.transitFees] ?? 0,
    interestTotal: world.ledger.balances[ACCOUNT_IDS.emergencyBorrowingInterest] ?? 0,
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

/** Builds the pure cash crisis: tellers stay, low cash-rule floor. Returns
 * the world on the morning after the first midnight with refused withdrawals. */
function buildCashCrisis(seed: number): World {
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
  // One modest delivery, then the standing rule pinned low: the vault starts
  // every day at the £2k-£4k band midpoint no matter how busy the town gets.
  send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-1' });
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

/** The PR #87 scenario: same bank, but both tellers fired at day 45. */
function buildFiredTellersCrisis(seed: number): World {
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
  send(world, { type: 'cash.order', amount: 500_000, branchId: 'branch-1' });
  stepDays(world, 45);
  for (const member of branch(world).staff.filter((m) => m.role === 'teller' && !m.fired)) {
    send(world, { type: 'staff.fire', staffId: member.id });
  }
  for (let day = 0; day < 20; day += 1) {
    stepDays(world, 1);
    if (world.customerFiguresYesterday.withdrawalsRefused > 0) break;
  }
  return world;
}

type ResponseKind = 'nothing' | 'order' | 'rush' | 'borrow-rush';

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
    }
    rows.push(row(world));
  }
  return rows;
}

function summarise(rows: DayRow[]) {
  const worstTrust = Math.min(...rows.map((r) => r.trust));
  return {
    last: rows[rows.length - 1],
    refusedTotal: rows.reduce((sum, r) => sum + r.refused, 0),
    refusedDays: rows.filter((r) => r.refused > 0).length,
    worstTrust,
    feesPaid: rows[rows.length - 1]!.fees - rows[0]!.fees + rows[0]!.fees * 0,
    interestPaid: rows[rows.length - 1]!.interestTotal,
    firstRefusalFreeDay: rows.findIndex((r) => r.refused === 0),
  };
}

for (const seed of [11, 23]) {
  const crisis = buildCashCrisis(seed);
  const trigger = row(crisis);
  for (const economy of ['natural', 'forced-slump'] as const) {
    const base = structuredClone<World>(crisis);
    if (economy === 'forced-slump') base.localEconomy.condition = 'slump';
    for (const kind of ['nothing', 'order', 'rush', 'borrow-rush'] as const) {
      const rows = runResponse(base, kind, 30);
      console.log(
        JSON.stringify({ scenario: 'pure-cash', economy, seed, kind, trigger, ...summarise(rows) }),
      );
    }
  }
}

// The PR #87 scenario rerun: tellers fired, response 4 only, natural economy.
for (const seed of [11, 23]) {
  const crisis = buildFiredTellersCrisis(seed);
  const trigger = row(crisis);
  const rows = runResponse(crisis, 'borrow-rush', 30);
  console.log(
    JSON.stringify({
      scenario: 'tellers-fired',
      economy: 'natural',
      seed,
      kind: 'borrow-rush',
      trigger,
      ...summarise(rows),
    }),
  );
}
