import { describe, expect, it } from 'vitest';

import { toMoney } from '@reserve/sim';

import {
  bankingWarnings,
  formatRateBps,
  nonNegativeIntegerInput,
  wholePoundsToPence,
} from '../packages/game/src/bankingPanel';
import { panelAfterToggle } from '../packages/game/src/panelLayout';
import { counterHoverText, customerHoverText } from '../packages/game/src/previewText';

describe('M4a banking screen helpers', () => {
  it('keeps only one panel open and toggles it closed', () => {
    expect(panelAfterToggle(null, 'bank')).toBe('bank');
    expect(panelAfterToggle('staff', 'bank')).toBe('bank');
    expect(panelAfterToggle('bank', 'bank')).toBeNull();
  });

  it('parses whole-pound cash orders without rounding', () => {
    expect(wholePoundsToPence('250')).toBe(25_000);
    expect(wholePoundsToPence('1.5')).toBeNull();
    expect(wholePoundsToPence('-2')).toBeNull();
    expect(nonNegativeIntegerInput('40')).toBe(40);
    expect(nonNegativeIntegerInput('4.5')).toBeNull();
  });

  it('formats savings rates as percentages', () => {
    expect(formatRateBps(200)).toBe('2.00%');
    expect(formatRateBps(225)).toBe('2.25%');
  });

  it('distinguishes capacity and limit account warnings', () => {
    const base = {
      withdrawalsRefusedToday: 0,
      hasUsableVault: true,
      accountsOpen: 10,
    };
    expect(
      bankingWarnings({
        ...base,
        savingsAccountMaximum: 10,
        filingCabinetCapacity: 10,
      }),
    ).toContain(
      'No room for new accounts: all filing cabinets are full; add another in a valid office.',
    );
    expect(
      bankingWarnings({
        ...base,
        savingsAccountMaximum: 0,
        filingCabinetCapacity: 0,
      }),
    ).toContain('No room for new accounts: needs a filing cabinet in a valid office.');
    expect(
      bankingWarnings({
        ...base,
        savingsAccountMaximum: 10,
        filingCabinetCapacity: 100,
      }),
    ).toContain('No room for new accounts: the account limit is reached.');
  });

  it('warns about refused withdrawals and missing vaults', () => {
    const warnings = bankingWarnings({
      withdrawalsRefusedToday: 2,
      hasUsableVault: false,
      accountsOpen: 0,
      savingsAccountMaximum: 100,
      filingCabinetCapacity: 100,
    });
    expect(warnings[0]).toContain('2 withdrawals refused today');
    expect(warnings[1]).toContain('No usable vault');
  });

  it('shows name, personality, mood, purpose and amount on hover', () => {
    expect(
      customerHoverText(
        {
          status: 'queuing',
          waitedTicks: 3,
          transactionType: 'withdraw',
          transactionAmount: toMoney(12_345),
          visitType: 'savings-withdrawal',
          product: 'savings',
          person: { name: 'Alice Baker', personality: 'impatient', livelihood: 'trades-and-works' },
        },
        'unhappy',
      ),
    ).toBe('Alice Baker — impatient — unhappy\nqueuing 3 min\nWithdrawing £123.45 from savings');
    expect(
      customerHoverText({
        status: 'queuing',
        waitedTicks: 1,
        transactionType: 'withdraw',
        transactionAmount: toMoney(4_200),
        visitType: 'cash-draw',
        product: 'current',
        person: { name: 'Alice Baker', personality: 'impatient', livelihood: 'trades-and-works' },
      }),
    ).toContain('Taking out £42.00 cash for the week');
    expect(
      customerHoverText({
        status: 'queuing',
        waitedTicks: 1,
        transactionType: 'deposit',
        transactionAmount: toMoney(6_500),
        visitType: 'cash-payin',
        product: 'current',
        person: { name: 'Alice Baker', personality: 'impatient', livelihood: 'trades-and-works' },
      }),
    ).toContain('Paying in £65.00 of cash wages');
    expect(
      customerHoverText({
        status: 'walking-in',
        waitedTicks: 0,
        transactionType: 'close',
        transactionAmount: toMoney(10_000),
        visitType: 'leaver',
        product: 'savings',
        person: { name: 'Alice Baker', personality: 'impatient', livelihood: 'trades-and-works' },
      }),
    ).toBe('Alice Baker — impatient\nwalking in\nMoving to Castlegate from a savings account');
    expect(
      customerHoverText({
        status: 'walking-in',
        waitedTicks: 0,
        transactionType: 'open',
        transactionAmount: toMoney(10_000),
        visitType: 'joiner',
        product: 'savings',
        person: { name: 'Bob Carter', personality: 'bargain', livelihood: 'trades-and-works' },
      }),
    ).toBe(
      'Bob Carter — bargain — New customer\nwalking in\nJoining from Castlegate for a savings account',
    );
  });

  it('counter hover appends desk cash against capacity', () => {
    expect(counterHoverText({ usable: true, reasons: [] }, toMoney(85_000), toMoney(200_000))).toBe(
      'Counter — works as a teller counter\nCash £850.00 / £2,000.00',
    );
  });

  it('counter hover shows cash regardless of usability', () => {
    expect(
      counterHoverText({ usable: false, reasons: ['no chair'] }, toMoney(0), toMoney(200_000)),
    ).toBe('Counter — not a teller counter: no chair\nCash £0.00 / £2,000.00');
  });
});
