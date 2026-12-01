import { describe, expect, it } from 'vitest';

import { toMoney } from '@reserve/sim';

import {
  bankingWarnings,
  formatRateBps,
  nonNegativeIntegerInput,
  wholePoundsToPence,
} from '../packages/game/src/bankingPanel';
import { panelAfterToggle } from '../packages/game/src/panelLayout';
import { customerHoverText } from '../packages/game/src/previewText';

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

  it('shows customer purpose and amount on hover', () => {
    expect(
      customerHoverText({
        status: 'queuing',
        waitedTicks: 3,
        transactionType: 'withdraw',
        transactionAmount: toMoney(12_345),
        visitType: 'holder',
        product: 'savings',
      }),
    ).toBe('Customer — queuing 3 min\nWithdrawing £123.45 from a savings account');
    expect(
      customerHoverText({
        status: 'walking-in',
        waitedTicks: 0,
        transactionType: 'close',
        transactionAmount: toMoney(10_000),
        visitType: 'holder',
        product: 'savings',
      }),
    ).toBe('Customer — walking in\nClosing a savings account and withdrawing £100.00');
  });
});
