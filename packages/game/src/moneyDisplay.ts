/**
 * Presentation model for the daily profit figures: turns the sim's signed
 * per-account balance movements into the Today panel's Money group, the
 * seven-day line and the hover breakdowns. All arithmetic here is display
 * arithmetic only — the sim owns the figures themselves.
 *
 * Sign conventions: ledger movements are debit-positive, so expenses read
 * positive when money was spent and incomes read negative when money was
 * earned. Everything shown to the player is positive in its natural
 * direction, so income signs flip here.
 */
import { ACCOUNT_IDS, formatMoney, toMoney, type Money } from '@reserve/sim';

/** Display label for each account the brief names, grouped as the brief groups them. */
const INCOME_LABELS: Readonly<Record<string, string>> = {
  [ACCOUNT_IDS.loanInterestIncome]: 'loan interest',
  [ACCOUNT_IDS.interestIncome]: 'reserve interest',
  [ACCOUNT_IDS.feeIncome]: 'account fees',
  [ACCOUNT_IDS.recoveries]: 'loan recoveries',
};
const COST_LABELS: Readonly<Record<string, string>> = {
  [ACCOUNT_IDS.wages]: 'wages',
  [ACCOUNT_IDS.interestExpense]: 'savings interest',
  [ACCOUNT_IDS.transitFees]: 'cash delivery and rush fees',
  [ACCOUNT_IDS.emergencyBorrowingInterest]: 'emergency loan interest',
  [ACCOUNT_IDS.loanLosses]: 'loans written off',
  [ACCOUNT_IDS.loansSeized]: 'loans taken by the lender',
  [ACCOUNT_IDS.writeOffs]: 'losses on things sold',
};

export interface MoneyPeriodFigures {
  income: Money;
  wages: Money;
  otherCosts: Money;
  /** Income minus all costs; negative means the day lost money. */
  profit: Money;
  /** What makes up the income figure, for hover: label then amount, largest first. */
  incomeBreakdown: Array<[string, Money]>;
  /** What makes up other costs, for hover, largest first. */
  otherCostBreakdown: Array<[string, Money]>;
}

/**
 * One period's money figures from its signed per-account movements. Accounts
 * are typed by the ledger itself; anything income or expense that the groups
 * above do not name lands in "other" so the totals always add up.
 */
export function moneyPeriodFigures(
  movements: Readonly<Record<string, Money>>,
  accountTypes: Readonly<Record<string, string>>,
): MoneyPeriodFigures {
  const incomeParts = new Map<string, Money>();
  const costParts = new Map<string, Money>();
  let income = 0;
  let expenses = 0;
  const addPart = (parts: Map<string, Money>, label: string, amount: Money): void => {
    parts.set(label, toMoney((parts.get(label) ?? toMoney(0)) + amount));
  };
  for (const [accountId, movement] of Object.entries(movements)) {
    const type = accountTypes[accountId];
    if (type === 'income') {
      const earned = 0 - movement;
      income += earned;
      addPart(incomeParts, INCOME_LABELS[accountId] ?? 'other income', toMoney(earned));
    } else if (type === 'expense') {
      expenses += movement;
      if (accountId === ACCOUNT_IDS.wages) continue;
      addPart(costParts, COST_LABELS[accountId] ?? 'other costs', movement);
    }
  }
  const wages = movements[ACCOUNT_IDS.wages] ?? toMoney(0);
  const sorted = (parts: Map<string, Money>): Array<[string, Money]> =>
    [...parts.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return {
    income: toMoney(income),
    wages,
    otherCosts: toMoney(expenses - wages),
    profit: toMoney(income - expenses),
    incomeBreakdown: sorted(incomeParts),
    otherCostBreakdown: sorted(costParts),
  };
}

/** The breakdown hover text for Income or Other costs: one line per part. */
export function moneyBreakdownTooltip(breakdown: Array<[string, Money]>): string {
  if (breakdown.length === 0) return 'Nothing yet.';
  return breakdown.map(([label, amount]) => `${label}: ${formatMoney(amount)}`).join('\n');
}

/**
 * The seven-day line under the Money group: total and per-day profit over
 * completed days only — a half-finished today would distort the average. The
 * count follows the history actually present, so early in the game it reads
 * "Last 2 days" and it stays hidden until one full day has completed.
 */
export function moneyRecentDaysLine(
  periods: readonly MoneyPeriodFigures[],
): { text: string; days: number } | null {
  if (periods.length === 0) return null;
  const total = periods.reduce((sum, period) => sum + period.profit, 0);
  const days = periods.length;
  const perDay = Math.round(total / days);
  const wording =
    total >= 0
      ? `${formatMoney(toMoney(total))} profit`
      : `${formatMoney(toMoney(0 - total))} loss`;
  return {
    days,
    text: `Last ${days} ${days === 1 ? 'day' : 'days'}: ${wording}, ${formatMoney(toMoney(Math.abs(perDay)))} a day.`,
  };
}

/** The profit row's label and display amount: losses flip sign and rename. */
export function profitRowLabel(profit: Money): { label: string; amount: Money } {
  return profit < 0
    ? { label: 'Loss', amount: toMoney(0 - profit) }
    : { label: 'Profit', amount: profit };
}

/**
 * One column of the profit row. The row's label follows today's sign, so a
 * column whose own sign agrees shows as a positive number — the brief's
 * wording — while a column that disagrees keeps a visible minus rather than
 * silently flipping meaning under the shared label.
 */
export function profitColumnAmount(profit: Money, labelIsLoss: boolean): Money {
  const magnitude = profitRowLabel(profit).amount;
  const agrees = profit < 0 === labelIsLoss;
  return agrees ? magnitude : toMoney(0 - magnitude);
}
