import { describe, expect, it } from 'vitest';

import {
  autoCashRuleStatusText,
  autoNoticeStatusText,
  cashRuleAutoStatusOrNull,
  noticeAutoStatusOrNull,
  offerUseAuto,
  cashPolicyApplyEnabled,
  cashPolicyFormDiffers,
  cashPolicyFormStatus,
  cashShortfallWarning,
  cashTomorrowForecast,
  idleVaultCashDailyCostPence,
  NOTICE_TOOLTIP,
  noticeThresholdInputError,
  shouldSyncCashPolicyForm,
  STANDING_CASH_RULE_TOOLTIP,
  withdrawalsSummaryLine,
  type WithdrawalWarningInput,
  DAILY_LIMIT_TOOLTIP,
  SUGGESTED_DAILY_LIMIT_PENCE,
  dailyLimitConfirmationLine,
  dailyLimitConfirmWord,
  dailyLimitInputError,
  dailyLimitStatusLine,
  parseDailyLimitInput,
  depositCostView,
  depositMovementView,
  rateComparisonWord,
  serviceWord,
  trustWord,
} from '../packages/game/src/bankPanelModel';
import { withdrawalRefusedAlertText } from '../packages/game/src/refusalAlert';

describe('idleVaultCashDailyCostPence', () => {
  it('prices idle vault cash at the forgone reserve rate', () => {
    // £100,000 parked in the vault forgoes 2% a year over 28 days: ~7,143 pence.
    expect(idleVaultCashDailyCostPence(10_000_000)).toBe(7143);
  });

  it('is zero for an empty vault and rounds to whole pence', () => {
    expect(idleVaultCashDailyCostPence(0)).toBe(0);
    // £50 → 5,000 pence × 2% / 28 ≈ 3.57 pence per day.
    expect(idleVaultCashDailyCostPence(5_000)).toBe(4);
  });
});

// Vault capacity £100,000 throughout; stored band min £0, max £100,000.
const CAPACITY = 10_000_000;

describe('cashPolicyFormStatus', () => {
  it('reads off when the rule is off in the sim and the form is unchanged', () => {
    expect(cashPolicyFormStatus(false, '0', '100000', false, 0, CAPACITY, CAPACITY)).toEqual({
      kind: 'off',
      text: 'Rule is off.',
    });
  });

  it('states the sim band when the rule is on and the form is unchanged', () => {
    expect(
      cashPolicyFormStatus(true, '10000', '80000', true, 1_000_000, 8_000_000, CAPACITY),
    ).toEqual({ kind: 'on', text: 'On. Keeps the vault between £10,000 and £80,000.' });
  });

  it('says not applied when the form differs from the sim, in either direction', () => {
    expect(cashPolicyFormStatus(true, '0', '100000', false, 0, CAPACITY, CAPACITY).kind).toBe(
      'not-applied',
    );
    expect(cashPolicyFormStatus(false, '0', '90000', false, 0, CAPACITY, CAPACITY).kind).toBe(
      'not-applied',
    );
  });

  it('surfaces invalid input as an error message', () => {
    const status = cashPolicyFormStatus(false, 'abc', '100000', false, 0, CAPACITY, CAPACITY);
    expect(status).toEqual({ kind: 'error', message: 'Enter whole numbers of pounds.' });
    const inverted = cashPolicyFormStatus(false, '90000', '10000', false, 0, CAPACITY, CAPACITY);
    expect(inverted).toEqual({ kind: 'error', message: 'Minimum must not be above the maximum.' });
  });
});

describe('cashPolicyApplyEnabled', () => {
  it('is enabled only when the inputs are valid and differ from the sim', () => {
    // Unchanged form: disabled.
    expect(cashPolicyApplyEnabled(false, '0', '100000', false, 0, CAPACITY, CAPACITY)).toBe(false);
    // Valid change: enabled.
    expect(cashPolicyApplyEnabled(true, '0', '100000', false, 0, CAPACITY, CAPACITY)).toBe(true);
    expect(cashPolicyApplyEnabled(false, '0', '90000', false, 0, CAPACITY, CAPACITY)).toBe(true);
    // Invalid input: disabled even though it differs.
    expect(cashPolicyApplyEnabled(false, 'abc', '100000', false, 0, CAPACITY, CAPACITY)).toBe(
      false,
    );
    expect(cashPolicyApplyEnabled(false, '90000', '10000', false, 0, CAPACITY, CAPACITY)).toBe(
      false,
    );
    // Enabling above capacity: disabled.
    expect(cashPolicyApplyEnabled(true, '0', '200000', false, 0, CAPACITY, CAPACITY)).toBe(false);
  });
});

describe('shouldSyncCashPolicyForm', () => {
  it('re-syncs when clean and keeps unapplied edits on a plain refresh', () => {
    expect(shouldSyncCashPolicyForm(false, false)).toBe(true);
    expect(shouldSyncCashPolicyForm(false, true)).toBe(false);
  });

  it('always re-syncs when the stored policy itself changed', () => {
    expect(shouldSyncCashPolicyForm(true, false)).toBe(true);
    expect(shouldSyncCashPolicyForm(true, true)).toBe(true);
  });
});

describe('cashPolicyFormDiffers', () => {
  it('compares the form against the effective band, treating invalid input as dirty', () => {
    expect(cashPolicyFormDiffers(false, '0', '100000', false, 0, CAPACITY)).toBe(false);
    expect(cashPolicyFormDiffers(true, '0', '100000', false, 0, CAPACITY)).toBe(true);
    expect(cashPolicyFormDiffers(false, '', '100000', false, 0, CAPACITY)).toBe(true);
  });
});

describe('STANDING_CASH_RULE_TOOLTIP', () => {
  it('contains the key facts', () => {
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('08:00');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('above the maximum');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('below the minimum');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('£30');
  });
});

function withdrawalInput(overrides: Partial<WithdrawalWarningInput>): WithdrawalWarningInput {
  return {
    withdrawalDaysRecorded: 5,
    typicalDailyWithdrawalsPence: 3_500_000,
    busyDayWithdrawalsPence: 7_500_000,
    ruleEnabled: false,
    ruleMinVaultPence: 0,
    vaultCashPence: 9_000_000,
    ...overrides,
  };
}

describe('withdrawalsSummaryLine', () => {
  it('is hidden until at least one day is recorded', () => {
    expect(withdrawalsSummaryLine(withdrawalInput({ withdrawalDaysRecorded: 0 }))).toBeNull();
  });

  it('formats the median and busy-day figures in whole pounds', () => {
    expect(withdrawalsSummaryLine(withdrawalInput({}))).toBe(
      'Withdrawals: about £35,000 a day, up to £75,000 on busy days.',
    );
  });

  it('shows partial-history figures when fewer than seven days are recorded', () => {
    expect(
      withdrawalsSummaryLine(
        withdrawalInput({
          withdrawalDaysRecorded: 1,
          typicalDailyWithdrawalsPence: 42_000,
          busyDayWithdrawalsPence: 42_000,
        }),
      ),
    ).toBe('Withdrawals: about £420 a day, up to £420 on busy days.');
  });
});

describe('cashShortfallWarning', () => {
  it('warns when the rule is on and its minimum is below the busy-day figure', () => {
    expect(
      cashShortfallWarning(withdrawalInput({ ruleEnabled: true, ruleMinVaultPence: 2_800_000 })),
    ).toBe(
      "Your vault minimum is below a busy day's withdrawals. The vault could run dry before the next delivery.",
    );
  });

  it('stays quiet when the rule is on with a safe minimum', () => {
    expect(
      cashShortfallWarning(withdrawalInput({ ruleEnabled: true, ruleMinVaultPence: 7_500_000 })),
    ).toBeNull();
    expect(
      cashShortfallWarning(withdrawalInput({ ruleEnabled: true, ruleMinVaultPence: 9_000_000 })),
    ).toBeNull();
  });

  it('warns when the rule is off and vault cash is below the busy-day figure', () => {
    expect(cashShortfallWarning(withdrawalInput({ vaultCashPence: 4_000_000 }))).toBe(
      "Vault cash is below a busy day's withdrawals.",
    );
  });

  it('stays quiet when the rule is off and vault cash covers a busy day', () => {
    expect(cashShortfallWarning(withdrawalInput({ vaultCashPence: 7_500_000 }))).toBeNull();
  });

  it('never warns before any history exists, whatever the vault holds', () => {
    expect(
      cashShortfallWarning(
        withdrawalInput({
          withdrawalDaysRecorded: 0,
          typicalDailyWithdrawalsPence: 0,
          busyDayWithdrawalsPence: 0,
          vaultCashPence: 0,
        }),
      ),
    ).toBeNull();
  });

  it('reads the sim policy minimum, not form state, when the rule is on', () => {
    // A vault physically full of cash still warns if the rule would refill
    // only to a minimum below a busy day.
    expect(
      cashShortfallWarning(
        withdrawalInput({
          ruleEnabled: true,
          ruleMinVaultPence: 100_000,
          vaultCashPence: 9_900_000,
        }),
      ),
    ).not.toBeNull();
  });
});

import {
  EMERGENCY_BORROWING_TOOLTIP,
  emergencyAmountError,
  emergencyBorrowingDailyCostPence,
  emergencyFreezeStatusLine,
  emergencyStigmaWarning,
} from '../packages/game/src/bankPanelModel';

describe('emergency borrowing view-model', () => {
  const base = {
    owedPence: 0,
    limitPence: 50_000,
    amountPounds: '100',
    localEconomy: 'steady' as const,
  };

  it('validates the borrow amount against multiples and the limit', () => {
    expect(emergencyAmountError(base, 'borrow', 999_999)).toBeNull();
    expect(emergencyAmountError({ ...base, amountPounds: '150' }, 'borrow', 999_999)).toMatch(
      /multiples/,
    );
    expect(emergencyAmountError({ ...base, amountPounds: '600' }, 'borrow', 999_999)).toMatch(
      /^Above the current limit/,
    );
    expect(emergencyAmountError({ ...base, amountPounds: '' }, 'borrow', 999_999)).toMatch(
      /whole number/,
    );
    expect(emergencyAmountError({ ...base, amountPounds: '-5' }, 'borrow', 999_999)).toMatch(
      /whole number/,
    );
  });

  it('validates the repay amount against owed and reserves', () => {
    const owing = { ...base, owedPence: 20_000, amountPounds: '100' };
    expect(emergencyAmountError(owing, 'repay', 999_999)).toBeNull();
    expect(emergencyAmountError({ ...owing, amountPounds: '300' }, 'repay', 999_999)).toMatch(
      /^Above the £200 owed\.$/,
    );
    expect(emergencyAmountError(owing, 'repay', 5_000)).toMatch(/^Above the £50 in reserves\.$/);
  });

  it('computes the daily cost at the penalty-inclusive rate', () => {
    // £1,000 owed at 800bps over a 28-day year floors to 285 pence.
    expect(emergencyBorrowingDailyCostPence(100_000)).toBe(285);
    expect(emergencyBorrowingDailyCostPence(0)).toBe(0);
  });

  it('shows the freeze status line only while owed', () => {
    expect(emergencyFreezeStatusLine(0)).toBeNull();
    expect(emergencyFreezeStatusLine(1)).toBe(
      'New loans are paused while you owe the central bank.',
    );
  });

  it('shows the stigma warning in soft and slump only while nothing is owed', () => {
    expect(emergencyStigmaWarning(base)).toBeNull();
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'strong' })).toBeNull();
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'soft' })).toBe(
      'Borrowing now will damage trust (the economy is soft).',
    );
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'slump' })).toBe(
      'Borrowing now will badly damage trust (the economy is slumping).',
    );
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'slump', owedPence: 100 })).toBeNull();
  });

  it('pins the exact tooltip text', () => {
    expect(EMERGENCY_BORROWING_TOOLTIP).toBe(
      'Borrow against your loan book from the central bank, paid straight into reserves, for 14 days at a time. It costs 6 points above the reserve rate and no new loans are approved until you repay. In a soft or slumping economy, needing help costs trust.',
    );
  });
});

import {
  RUSH_DELIVERY_FEE_SENTENCE,
  RUSH_DELIVERY_HINT,
  rushInTransitLine,
  rushOrderInputError,
} from '../packages/game/src/bankPanelModel';

describe('rush delivery view-model', () => {
  it('validates whole-pound multiples of £100', () => {
    expect(rushOrderInputError('100')).toBeNull();
    expect(rushOrderInputError('500')).toBeNull();
    expect(rushOrderInputError('150')).toMatch(/multiples of £100/);
    expect(rushOrderInputError('')).toMatch(/whole number/);
    expect(rushOrderInputError('-100')).toMatch(/whole number/);
    expect(rushOrderInputError('0')).toMatch(/whole number/);
  });

  it('shows the in-transit line only while a delivery rides', () => {
    expect(rushInTransitLine(null, null)).toBeNull();
    expect(rushInTransitLine(200_000, '14:30')).toBe('Rush delivery of £2,000 arriving at 14:30.');
  });

  it('pins the hint and fee sentence text', () => {
    expect(RUSH_DELIVERY_HINT).toBe('Arrives in 2 hours. £500 fee.');
    expect(RUSH_DELIVERY_FEE_SENTENCE).toBe('Rush delivery arrives the same day for a £500 fee.');
  });
});

describe('cashTomorrowForecast', () => {
  const base = {
    vaultCashPence: 500_000,
    arrivingPence: 300_000,
    bookingsDueCount: 2,
    bookingsDueTotalPence: 400_000,
    cashRuleEnabled: false,
    busyDayWithdrawalsPence: 200_000,
  };

  it('computes vault + arriving - bookings with the pinned display format', () => {
    const forecast = cashTomorrowForecast(base);
    expect(forecast.resultPence).toBe(400_000);
    expect(forecast.text).toBe(
      'Cash tomorrow: £5,000 in the vault, +£3,000 arriving, −£4,000 booked (2 customers) = £4,000.',
    );
    expect(forecast.ruleLine).toBeNull();
    expect(forecast.warningText).toBeNull();
  });

  it('uses the singular for exactly one customer', () => {
    const forecast = cashTomorrowForecast({ ...base, bookingsDueCount: 1 });
    expect(forecast.text).toContain('(1 customer)');
  });

  it('adds the standing-rule line when the rule is on', () => {
    const forecast = cashTomorrowForecast({ ...base, cashRuleEnabled: true });
    expect(forecast.ruleLine).toBe(
      'The standing cash rule will top up at 08:00 to cover bookings.',
    );
  });

  it('warns when the result is below zero', () => {
    const forecast = cashTomorrowForecast({ ...base, bookingsDueTotalPence: 900_000 });
    expect(forecast.resultPence).toBeLessThan(0);
    expect(forecast.warningText).toBe(
      'Not enough cash is coming for tomorrow\u2019s booked withdrawals. Order or rush cash.'.replace(
        '\u2019',
        "'",
      ),
    );
  });

  it('warns when the result is below a busy day, but not below zero', () => {
    const forecast = cashTomorrowForecast({ ...base, bookingsDueTotalPence: 700_000 });
    expect(forecast.resultPence).toBe(100_000);
    expect(forecast.warningText).toBe(
      "After bookings, tomorrow's vault is below a busy day's withdrawals.",
    );
  });

  it('prefers the negative warning over the busy-day warning', () => {
    const forecast = cashTomorrowForecast({ ...base, bookingsDueTotalPence: 900_000 });
    expect(forecast.warningText).toContain('Not enough cash');
  });

  it('pins the tooltip text exactly', () => {
    expect(NOTICE_TOOLTIP).toBe(
      "Withdrawals at or above this amount need a day's notice. The customer books it, you get the cash in, and they collect it tomorrow. A booked withdrawal you can't pay tomorrow is refused, which costs trust. In auto the threshold re-reads the top tenth of balances once a week; type your own and apply to take over, and Use auto hands it back.",
    );
  });
});

describe('noticeThresholdInputError', () => {
  it('accepts a valid multiple of £500 at or above £2,000', () => {
    expect(noticeThresholdInputError('2000', true)).toBeNull();
    expect(noticeThresholdInputError('5000', true)).toBeNull();
  });

  it('rejects non-multiples of £500, small values, and huge values with the command messages', () => {
    expect(noticeThresholdInputError('499', true)).toBe(
      'notice threshold must be a multiple of £500',
    );
    expect(noticeThresholdInputError('1500', true)).toBe(
      'notice threshold must be at least £2,000',
    );
    expect(noticeThresholdInputError('2000000', true)).toBe(
      'notice threshold must be at most £1,000,000',
    );
  });

  it('rejects non-numeric input and passes through when disabled', () => {
    expect(noticeThresholdInputError('abc', true)).toBe('Enter a whole number of pounds.');
    expect(noticeThresholdInputError('abc', false)).toBeNull();
  });
});

describe('withdrawalRefusedAlertText notice tip', () => {
  it('appends the tip when notice is off and omits it when on', () => {
    expect(withdrawalRefusedAlertText(false, false)).toContain(
      'Tip: turn on notice for large withdrawals.',
    );
    expect(withdrawalRefusedAlertText(false, true)).not.toContain('Tip:');
    expect(withdrawalRefusedAlertText(true, false)).toContain(
      'Tip: turn on notice for large withdrawals.',
    );
  });
});

describe('daily cash limit view-model', () => {
  it('suggests £500', () => {
    expect(SUGGESTED_DAILY_LIMIT_PENCE).toBe(50_000);
  });

  it('validates like the command: multiples of £100, £100 to £10,000', () => {
    expect(dailyLimitInputError('500')).toBeNull();
    expect(dailyLimitInputError('100')).toBeNull();
    expect(dailyLimitInputError('10000')).toBeNull();
    expect(dailyLimitInputError('450')).toBe('The daily limit must be a multiple of £100.');
    expect(dailyLimitInputError('99')).toBe('The daily limit must be at least £100.');
    expect(dailyLimitInputError('50')).toBe('The daily limit must be at least £100.');
    expect(dailyLimitInputError('20000')).toBe('The daily limit must be at most £10,000.');
    expect(dailyLimitInputError('')).toBe('Enter an amount.');
  });

  it('parses pounds to pence only when valid', () => {
    expect(parseDailyLimitInput('500')).toBe(50_000);
    expect(parseDailyLimitInput('450')).toBeNull();
  });

  it('confirmation words per condition, never a number', () => {
    expect(dailyLimitConfirmWord('strong')).toBe('a little');
    expect(dailyLimitConfirmWord('steady')).toBe('noticeably');
    expect(dailyLimitConfirmWord('soft')).toBe('badly');
    expect(dailyLimitConfirmWord('slump')).toBe('severely');
    for (const condition of ['strong', 'steady', 'soft', 'slump'] as const) {
      const line = dailyLimitConfirmationLine(condition);
      expect(line).toBe(
        `Turn on the daily limit? This will damage trust ${dailyLimitConfirmWord(condition)}.`,
      );
      expect(line).not.toMatch(/\d/);
    }
  });

  it('status line while on', () => {
    expect(dailyLimitStatusLine(50_000)).toBe(
      "Daily limit on: £500 per customer per day. New accounts can't be opened while it's on.",
    );
  });

  it('tooltip text is exactly as specified', () => {
    expect(DAILY_LIMIT_TOOLTIP).toBe(
      "Caps how much cash each customer can take out per day. It slows a run, but everyone can see the bank is rationing cash: it damages trust when you turn it on, and nobody opens an account while it's on.",
    );
  });
});

describe('emergency borrowing stigma warning reworded', () => {
  const base = {
    amountPounds: '',
    direction: 'borrow' as const,
    owedPence: 0,
    reservesPence: 1_000_000,
    limitPence: 500_000,
  };
  it('uses words in a soft economy, never numbers', () => {
    const warning = emergencyStigmaWarning({ ...base, localEconomy: 'soft' });
    expect(warning).toBe('Borrowing now will damage trust (the economy is soft).');
  });
  it('warns badly in a slump', () => {
    const warning = emergencyStigmaWarning({ ...base, localEconomy: 'slump' });
    expect(warning).toBe('Borrowing now will badly damage trust (the economy is slumping).');
  });
  it('shows nothing in strong or steady, or while owed', () => {
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'strong' })).toBeNull();
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'steady' })).toBeNull();
    expect(emergencyStigmaWarning({ ...base, localEconomy: 'slump', owedPence: 100 })).toBeNull();
  });
});

describe('deposit cost view', () => {
  const base = {
    totalDepositsPence: 800_000,
    savingsBalancePence: 600_000,
    currentBalancePence: 200_000,
    savingsRateBps: 300,
    averageDepositRateBps: 225,
    loansOutstandingPence: 0,
    unlentDepositsPence: 800_000,
    unlentInReservesPence: 200_000,
    unlentIdleCashPence: 600_000,
    dailyCarryPence: 100,
  };
  it('formats the deposit lines', () => {
    const view = depositCostView(base);
    expect(view.lines[0]).toBe(
      'Deposits: £8,000 (savings £6,000 at 3.00%, current £2,000 at 0%). Average cost 2.25%.',
    );
    expect(view.lines[1]).toBe(
      'Lent out: £0. Not lent: £8,000 — £2,000 in the reserve account earning 2.00%, £6,000 as idle cash earning nothing.',
    );
  });
  it('warns when carry costs money', () => {
    const view = depositCostView(base);
    expect(view.carryLine).toBe('Unlent deposits cost you about £1 a day.');
    expect(view.carryIsWarning).toBe(true);
  });
  it('earns when the spread is negative', () => {
    const view = depositCostView({ ...base, dailyCarryPence: -250 });
    expect(view.carryLine).toBe('Unlent deposits earn you about £2 a day.');
    expect(view.carryIsWarning).toBe(false);
  });
  it('every deposit lent out when nothing is unlent', () => {
    const view = depositCostView({ ...base, unlentDepositsPence: 0 });
    expect(view.carryLine).toBe('Every deposit is lent out.');
    expect(view.carryIsWarning).toBe(false);
  });
  it('does not claim every deposit is lent when there are no deposits', () => {
    const view = depositCostView({ ...base, totalDepositsPence: 0, unlentDepositsPence: 0 });
    expect(view.carryLine).toBe('No deposits yet.');
  });
  it('roughly break even when carry is exactly zero with unlent deposits', () => {
    const view = depositCostView({ ...base, dailyCarryPence: 0 });
    expect(view.carryLine).toBe('Unlent deposits roughly break even.');
    expect(view.carryIsWarning).toBe(false);
  });
});

describe('deposit movement view', () => {
  it('word thresholds', () => {
    expect(rateComparisonWord(300, 200)).toBe('above');
    expect(rateComparisonWord(200, 300)).toBe('below');
    expect(rateComparisonWord(200, 205)).toBe('level');
    expect(serviceWord(0.02)).toBe('good');
    expect(serviceWord(0.1)).toBe('slipping');
    expect(serviceWord(0.3)).toBe('poor');
    expect(trustWord(80)).toBe('high');
    expect(trustWord(50)).toBe('middling');
    expect(trustWord(20)).toBe('low');
  });
  const base = {
    savingsOpened: 3,
    savingsClosed: 5,
    currentOpened: 2,
    currentClosed: 1,
    paidInPence: 100_000,
    withdrawnPence: 200_000,
    closedPence: 0,
    playerRateBps: 200,
    rivalRateBps: 200,
    rivalOffer: null,
    unhappyShare: 0.02,
    trust: 80,
    leaverPriceFactor: 1,
    serviceFactor: 1.1,
    trustFactor: 1.1,
  };
  it('formats the summary and factor lines', () => {
    const view = depositMovementView(base);
    expect(view.summaryLine).toBe(
      'Savings: +3 opened, −5 closed. Current: +2 opened, −1 closed. Customers paid in £1,000 and took out £2,000.',
    );
    expect(view.rateLine).toBe("Your savings rate is level with Castlegate's.");
    expect(view.serviceLine).toBe(
      'Service is good: 2% of customers gave up or were turned away in the last 3 days.',
    );
    expect(view.trustLine).toBe('Trust is high.');
  });
  it('nothing pushing when all factors are at or above neutral', () => {
    expect(depositMovementView(base).pushLine).toBe('Nothing is pushing savers away right now.');
  });
  it('picks service when service is furthest below neutral', () => {
    expect(
      depositMovementView({
        ...base,
        leaverPriceFactor: 0.95,
        serviceFactor: 0.6,
        trustFactor: 0.9,
      }).pushLine,
    ).toBe('Most leavers are reacting to service.');
  });
  it('picks rate when the rate factor is furthest below neutral', () => {
    expect(
      depositMovementView({
        ...base,
        leaverPriceFactor: 0.5,
        serviceFactor: 0.9,
        trustFactor: 0.95,
      }).pushLine,
    ).toBe('Most leavers are reacting to your rate.');
  });
  it('names the closure outflow when closedPence is positive', () => {
    const view = depositMovementView({ ...base, closedPence: 150_000 });
    expect(view.summaryLine).toBe(
      'Savings: +3 opened, −5 closed. Current: +2 opened, −1 closed. Customers paid in £1,000 and took out £2,000, including £1,500 from closed accounts.',
    );
  });
  it('drops the including-clause when closedPence is zero', () => {
    const view = depositMovementView({ ...base, closedPence: 0 });
    expect(view.summaryLine).toContain('took out £2,000.');
    expect(view.summaryLine).not.toContain('including');
  });
  it('does not attribute leavers when nobody closed an account', () => {
    const view = depositMovementView({
      ...base,
      savingsClosed: 0,
      currentClosed: 0,
      leaverPriceFactor: 0.5,
      serviceFactor: 0.6,
      trustFactor: 0.7,
    });
    expect(view.pushLine).toBe('No customers closed accounts in the last 7 days.');
  });
  it('picks trust when the trust factor is furthest below neutral', () => {
    expect(
      depositMovementView({
        ...base,
        leaverPriceFactor: 0.95,
        serviceFactor: 0.95,
        trustFactor: 0.4,
      }).pushLine,
    ).toBe('Most leavers are reacting to trust.');
  });
});

describe('auto cash panel model', () => {
  it('auto band text shows the figures, the busiest day and a calendar date', () => {
    const text = autoCashRuleStatusText(350_000, 700_000, 312_000, '24/12/26');
    expect(text).toBe(
      'Auto: keeps £3,500 to £7,000 in the vault. Your busiest day in the last 7 was £3,120. Next check 24/12/26.',
    );
  });

  it('auto band text says when nothing is recorded yet', () => {
    expect(autoCashRuleStatusText(300_000, 600_000, 0, '08/01/27')).toContain(
      'No withdrawals recorded in the last 7 days yet.',
    );
  });

  it('auto notice text names the threshold and the top tenth of balances', () => {
    expect(autoNoticeStatusText(200_000)).toBe(
      "Auto: withdrawals over £2,000 need a day's notice (the top tenth of balances).",
    );
  });

  it('section status is the auto text only while auto and on', () => {
    expect(cashRuleAutoStatusOrNull(true, true, 350_000, 700_000, 312_000, '24/12/26')).toContain(
      'Auto: keeps £3,500 to £7,000',
    );
    expect(cashRuleAutoStatusOrNull(false, true, 350_000, 700_000, 312_000, '24/12/26')).toBeNull();
    expect(cashRuleAutoStatusOrNull(true, false, 350_000, 700_000, 312_000, '24/12/26')).toBeNull();
    expect(noticeAutoStatusOrNull(true, true, 200_000)).toContain('Auto: withdrawals over £2,000');
    expect(noticeAutoStatusOrNull(false, true, 200_000)).toBeNull();
  });

  it('offers Use auto only for a manual setting', () => {
    expect(offerUseAuto(false)).toBe(true);
    expect(offerUseAuto(true)).toBe(false);
  });

  it('the tooltip tells the player auto re-reads weekly and how to take over', () => {
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('auto');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('once a week');
  });
});
