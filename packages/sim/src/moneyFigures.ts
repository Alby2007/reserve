/**
 * Per-day profit accounting. The ledger already records every income and cost
 * as double-entry movements; what it does not do is add them up per day. This
 * module snapshots the balance of every income and expense account at each
 * midnight rollover, so today's figure for an account is its balance now minus
 * its balance at the start of the day — the ledger's transaction history is
 * deliberately truncated, so balances, never transactions, are the source.
 *
 * The snapshot happens inside the same midnight step as the other daily
 * figure rollovers, so the day a posting lands in is the same day the
 * existing Today-panel rows count it in: interest and write-offs posted just
 * before the rollover belong to the day that is ending, recoveries posted
 * just after it belong to the day that is beginning, in both systems at once.
 *
 * The account set is never hand-picked: whatever the ledger carries as
 * `income` or `expense` is tracked, so a future account cannot be silently
 * left out of the totals. Display grouping is the game shell's concern.
 *
 * Leaf module: imports ledger and time primitives only.
 */
import { type LedgerState } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { worldTimeAtTick } from './time.js';

/** How far back the seven-day line reads: the most recent completed days. */
export const MONEY_FIGURES_HISTORY_DAYS = 7;

export interface MoneyDayMovements {
  /** The day number these movements belong to (the day that ended at the rollover). */
  day: number;
  /**
   * Signed balance movement per income/expense account over that day, in
   * ledger sign: positive is a debit. Expenses therefore read positive when
   * money was spent; incomes read negative when money was earned.
   */
  movements: Record<string, Money>;
}

export interface MoneyFiguresState {
  /**
   * Balances of every income/expense account captured at the most recent
   * midnight rollover. Today's movement for an account is its balance now
   * minus this.
   */
  startOfTodayBalances: Record<string, Money>;
  /** Movements of the day that ended at the most recent rollover. */
  yesterdayMovements: Record<string, Money>;
  /** The same movements for the last few completed days, oldest first. */
  recentDays: MoneyDayMovements[];
}

/** The narrow slice of the world this module reads — structural, so the leaf never imports world.js. */
export interface MoneyFiguresWorld {
  tick: number;
  ledger: LedgerState;
  moneyFigures: MoneyFiguresState;
}

/** Every account id the ledger currently types as income or expense. */
export function incomeExpenseAccountIds(ledger: LedgerState): readonly string[] {
  return Object.entries(ledger.accounts)
    .filter(([, account]) => account.type === 'income' || account.type === 'expense')
    .map(([accountId]) => accountId);
}

function currentBalances(ledger: LedgerState): Record<string, Money> {
  const balances: Record<string, Money> = {};
  for (const accountId of incomeExpenseAccountIds(ledger)) {
    balances[accountId] = ledger.balances[accountId] ?? toMoney(0);
  }
  return balances;
}

export function emptyMoneyFigures(ledger: LedgerState): MoneyFiguresState {
  return {
    startOfTodayBalances: currentBalances(ledger),
    yesterdayMovements: {},
    recentDays: [],
  };
}

/**
 * Signed movement per income/expense account since the last rollover, in
 * ledger sign. Read at any time — the Today panel's live "today" column.
 */
export function moneyMovementsToday(world: MoneyFiguresWorld): Record<string, Money> {
  const movements: Record<string, Money> = {};
  for (const accountId of incomeExpenseAccountIds(world.ledger)) {
    const start = world.moneyFigures.startOfTodayBalances[accountId] ?? toMoney(0);
    const now = world.ledger.balances[accountId] ?? toMoney(0);
    movements[accountId] = toMoney(now - start);
  }
  return movements;
}

/**
 * The midnight rollover: close the day that just ended into yesterday's
 * figures and the recent-days history, then re-zero the start balances.
 * Called from step() next to the other daily figure rolls, so postings land
 * in the same day-column here as in the existing rows.
 */
export function rollMoneyFigures(world: MoneyFiguresWorld): void {
  if (worldTimeAtTick(world.tick).minuteOfDay !== 0) return;
  const movements = moneyMovementsToday(world);
  const endedDay = worldTimeAtTick(world.tick).day - 1;
  world.moneyFigures.recentDays.push({ day: endedDay, movements });
  if (world.moneyFigures.recentDays.length > MONEY_FIGURES_HISTORY_DAYS) {
    world.moneyFigures.recentDays.shift();
  }
  world.moneyFigures.yesterdayMovements = movements;
  world.moneyFigures.startOfTodayBalances = currentBalances(world.ledger);
}
