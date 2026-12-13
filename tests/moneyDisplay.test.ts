/**
 * The display arithmetic for the Money group: grouping, the other-bucket
 * catch-all, the profit/loss label and the seven-day line. These are pure
 * functions over signed movements, so the fixtures here are exact.
 */
import { describe, expect, it } from 'vitest';
import { ACCOUNT_IDS, toMoney, type World } from '@reserve/sim';
import {
  incomeBreakdownTooltip,
  MONEY_TODAY_UNFINISHED_NOTE,
  moneyBreakdownTooltip,
  moneyPeriodFigures,
  moneyRecentDaysLine,
  profitRowDisplay,
  profitTone,
} from '../packages/game/src/moneyDisplay';

/** Every fixture movement record is typed the way the real ledger types them. */
const ACCOUNT_TYPES: Record<string, string> = {
  [ACCOUNT_IDS.interestIncome]: 'income',
  [ACCOUNT_IDS.loanInterestIncome]: 'income',
  [ACCOUNT_IDS.feeIncome]: 'income',
  [ACCOUNT_IDS.recoveries]: 'income',
  [ACCOUNT_IDS.miscellaneousExpense]: 'expense',
  [ACCOUNT_IDS.writeOffs]: 'expense',
  [ACCOUNT_IDS.wages]: 'expense',
  [ACCOUNT_IDS.interestExpense]: 'expense',
  [ACCOUNT_IDS.loanLosses]: 'expense',
  [ACCOUNT_IDS.transitFees]: 'expense',
  [ACCOUNT_IDS.emergencyBorrowingInterest]: 'expense',
  [ACCOUNT_IDS.loansSeized]: 'expense',
};

describe('moneyPeriodFigures', () => {
  it('flips income signs, keeps cost signs, and wages are their own row', () => {
    const figures = moneyPeriodFigures(
      {
        [ACCOUNT_IDS.interestIncome]: toMoney(-1000),
        [ACCOUNT_IDS.loanInterestIncome]: toMoney(-500),
        [ACCOUNT_IDS.wages]: toMoney(300),
        [ACCOUNT_IDS.interestExpense]: toMoney(100),
      },
      ACCOUNT_TYPES,
    );
    expect(figures.income).toBe(toMoney(1500));
    expect(figures.wages).toBe(toMoney(300));
    expect(figures.otherCosts).toBe(toMoney(100));
    expect(figures.profit).toBe(toMoney(1500 - 300 - 100));
  });

  it('puts every named cost in the breakdown under its brief label', () => {
    const figures = moneyPeriodFigures(
      {
        [ACCOUNT_IDS.interestExpense]: toMoney(10),
        [ACCOUNT_IDS.transitFees]: toMoney(20),
        [ACCOUNT_IDS.emergencyBorrowingInterest]: toMoney(30),
        [ACCOUNT_IDS.loanLosses]: toMoney(40),
        [ACCOUNT_IDS.loansSeized]: toMoney(50),
        [ACCOUNT_IDS.writeOffs]: toMoney(60),
      },
      ACCOUNT_TYPES,
    );
    const labels = figures.otherCostBreakdown.map(([label]) => label);
    expect(labels).toContain('savings interest');
    expect(labels).toContain('cash delivery and rush fees');
    expect(labels).toContain('emergency loan interest');
    expect(labels).toContain('loans written off');
    expect(labels).toContain('loans taken by the lender');
    expect(labels).toContain('losses on things sold');
    expect(figures.otherCosts).toBe(toMoney(10 + 20 + 30 + 40 + 50 + 60));
  });

  it('lands an unnamed expense in other costs so the totals still add up', () => {
    // A future expense account the groups do not name: the brief demands it
    // falls into "other" rather than dropping out of the totals.
    const types = { ...ACCOUNT_TYPES, 'future-expense': 'expense' };
    const figures = moneyPeriodFigures(
      {
        [ACCOUNT_IDS.wages]: toMoney(100),
        'future-expense': toMoney(42),
      },
      types,
    );
    expect(figures.otherCosts).toBe(toMoney(42));
    expect(figures.otherCostBreakdown).toEqual([['other costs', toMoney(42)]]);
    expect(figures.profit).toBe(toMoney(-142));
    // And the same for a future income account.
    const incomeTypes = { ...types, 'future-income': 'income' };
    const withIncome = moneyPeriodFigures({ 'future-income': toMoney(-7) }, incomeTypes);
    expect(withIncome.income).toBe(toMoney(7));
    expect(withIncome.profit).toBe(toMoney(7));
  });

  it('never counts wages inside other costs', () => {
    const figures = moneyPeriodFigures({ [ACCOUNT_IDS.wages]: toMoney(999) }, ACCOUNT_TYPES);
    expect(figures.otherCosts).toBe(toMoney(0));
    expect(figures.otherCostBreakdown).toEqual([]);
    expect(figures.wages).toBe(toMoney(999));
  });

  it('profit is negative when costs exceed income', () => {
    const figures = moneyPeriodFigures(
      {
        [ACCOUNT_IDS.interestIncome]: toMoney(-100),
        [ACCOUNT_IDS.wages]: toMoney(400),
      },
      ACCOUNT_TYPES,
    );
    expect(figures.profit).toBe(toMoney(-300));
  });
});

describe('profitRowDisplay', () => {
  it('shows a loss today against a profit yesterday signed, in both directions', () => {
    // Today losing £2, yesterday up £4.77: the minus is on today.
    const lossThenProfit = profitRowDisplay(toMoney(-200), toMoney(477));
    expect(lossThenProfit.today).toBe('-£2.00');
    expect(lossThenProfit.yesterday).toBe('£4.77');
    expect(lossThenProfit.todayTone).toBe('loss');
    expect(lossThenProfit.yesterdayTone).toBe('gain');
    // And the reverse: today up, yesterday down.
    const profitThenLoss = profitRowDisplay(toMoney(477), toMoney(-200));
    expect(profitThenLoss.today).toBe('£4.77');
    expect(profitThenLoss.yesterday).toBe('-£2.00');
    expect(profitThenLoss.todayTone).toBe('gain');
    expect(profitThenLoss.yesterdayTone).toBe('loss');
  });

  it('never labels the row anything but Profit, whatever the signs', () => {
    // The label-switching version read "Loss" on bad days, which made a
    // profitable yesterday under it read as a negative loss. Every sign
    // combination must keep the one label.
    for (const today of [-100, 0, 100]) {
      for (const yesterday of [-100, 0, 100]) {
        expect(profitRowDisplay(toMoney(today), toMoney(yesterday)).label).toBe('Profit');
      }
    }
  });

  it('leaves a zero column uncoloured rather than claiming a gain', () => {
    expect(profitTone(toMoney(0))).toBe('zero');
    expect(profitRowDisplay(toMoney(0), toMoney(0)).today).toBe('£0.00');
  });
});

describe('incomeBreakdownTooltip', () => {
  it('says today is unfinished and interest lands at midnight', () => {
    const text = incomeBreakdownTooltip([['loan interest', toMoney(123)]]);
    expect(text).toContain('loan interest:');
    expect(text).toContain(MONEY_TODAY_UNFINISHED_NOTE);
    // The note rides even an empty breakdown: the explanation matters most
    // early in the day, when nothing has posted yet.
    expect(incomeBreakdownTooltip([])).toContain(MONEY_TODAY_UNFINISHED_NOTE);
  });
});

describe('moneyBreakdownTooltip', () => {
  it('lists parts one per line and says so when empty', () => {
    expect(moneyBreakdownTooltip([])).toBe('Nothing yet.');
    const text = moneyBreakdownTooltip([
      ['loan interest', toMoney(123)],
      ['account fees', toMoney(45)],
    ]);
    expect(text).toContain('loan interest:');
    expect(text).toContain('account fees:');
    expect(text.split('\n')).toHaveLength(2);
  });
});

describe('moneyRecentDaysLine', () => {
  const profitable = (profit: number) => ({
    income: toMoney(0),
    wages: toMoney(0),
    otherCosts: toMoney(0),
    profit: toMoney(profit),
    incomeBreakdown: [],
    otherCostBreakdown: [],
  });

  it('is hidden before one full day has completed', () => {
    expect(moneyRecentDaysLine([])).toBeNull();
  });

  it('uses the actual elapsed count in the first week', () => {
    const line = moneyRecentDaysLine([profitable(100), profitable(300)]);
    expect(line).not.toBeNull();
    expect(line?.days).toBe(2);
    expect(line?.text).toMatch(/^Last 2 days: /);
    expect(line?.text).toContain('profit');
    // 400 over 2 days is 200 a day.
    expect(line?.text).toContain('2.00');
  });

  it('reads loss and uses the singular for one day', () => {
    const line = moneyRecentDaysLine([profitable(-250)]);
    expect(line?.text).toMatch(/^Last 1 day: /);
    expect(line?.text).toContain('loss');
    expect(line?.text).not.toContain('profit');
    // The amount reads positive.
    expect(line?.text).toContain('2.50');
  });

  it('never claims seven days when fewer elapsed', () => {
    const three = moneyRecentDaysLine([profitable(1), profitable(1), profitable(1)]);
    expect(three?.text).toMatch(/^Last 3 days: /);
    expect(three?.text).not.toContain('Last 7 days');
  });
});
describe('controller snapshot wiring', () => {
  it('exposes the money figures slices and the staff wage bill', async () => {
    const { GameController } = await import('../packages/game/src/gameController');
    const controller = new GameController(11, 'edge-of-town', true);
    const snapshot = controller.getSnapshot();
    // The four slices the Money group needs are present and shaped right.
    expect(snapshot.moneyMovementsToday).toBeTypeOf('object');
    expect(snapshot.moneyMovementsYesterday).toBeTypeOf('object');
    expect(Array.isArray(snapshot.moneyRecentDays)).toBe(true);
    // The ledger account types let the display layer tell income from expense.
    expect(snapshot.ledgerAccountTypes['interest-income']).toBe('income');
    expect(snapshot.ledgerAccountTypes['wages']).toBe('expense');
    // The wage bill is a money value, zero before anyone is hired.
    expect(snapshot.staffWageBillPence).toBe(0);
  });

  it('counts hired staff who have not started yet, but not candidates or fired staff', async () => {
    const { GameController } = await import('../packages/game/src/gameController');
    const { applyCommand } = await import('@reserve/sim');
    const controller = new GameController(11, 'edge-of-town', true);
    const internals = controller as unknown as {
      world: World;
      snapshot: unknown;
      createSnapshot: () => unknown;
    };
    // Hire a teller through the command stream so the fixture is real.
    const hire = applyCommand(internals.world, {
      type: 'staff.hire',
      role: 'teller',
      branchId: 'branch-1',
    });
    if (hire.some((event) => event.type === 'command.rejected')) {
      throw new Error('fixture hire rejected');
    }
    // The teller is hired but off-shift: not yet started, still counts.
    const teller = internals.world.branches[0].staff[internals.world.branches[0].staff.length - 1];
    if (teller === undefined) throw new Error('the hire must produce a staff member');
    expect(teller.status).toBe('off-shift');
    internals.snapshot = internals.createSnapshot();
    const snapshot = controller.getSnapshot();
    expect(snapshot.staffWageBillPence).toBe(teller.dailyWagePence);
    // The candidate pool is full of people waiting to be picked: the bill
    // does not move for any of them.
    const candidateCount = Object.values(snapshot.staffPool).flat().length;
    expect(candidateCount).toBeGreaterThan(0);
    // Fired staff drop out of the bill.
    teller.fired = true;
    internals.snapshot = internals.createSnapshot();
    expect(controller.getSnapshot().staffWageBillPence).toBe(0);
  });
});
