import { describe, expect, it } from 'vitest';

import { toMoney } from '@reserve/sim';

import {
  bankingWarnings,
  formatRateBps,
  nonNegativeIntegerInput,
  wholePoundsToPence,
} from '../packages/game/src/bankingPanel';
import {
  capOpenPanels,
  panelsAfterOpening,
  visiblePanelCapacity,
} from '../packages/game/src/panelLayout';
import { customerHoverText } from '../packages/game/src/previewText';

describe('M4a banking screen helpers', () => {
  it('fits two panels at 600 px and three when their fixed widths fit', () => {
    expect(visiblePanelCapacity(600)).toBe(2);
    expect(visiblePanelCapacity(751)).toBe(2);
    expect(visiblePanelCapacity(752)).toBe(3);
  });

  it('closes the oldest panel when opening one beyond capacity', () => {
    expect(panelsAfterOpening(['bank', 'staff'], 'today', 2)).toEqual(['staff', 'today']);
    expect(capOpenPanels(['today', 'bank', 'staff'], 2)).toEqual(['bank', 'staff']);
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
      }),
    ).toBe('Customer — queuing 3 min\nWithdrawing £123.45');
    expect(
      customerHoverText({
        status: 'walking-in',
        waitedTicks: 0,
        transactionType: 'close',
        transactionAmount: toMoney(10_000),
      }),
    ).toBe('Customer — walking in\nClosing an account and withdrawing £100.00');
  });
});
