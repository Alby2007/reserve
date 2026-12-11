import { describe, expect, it } from 'vitest';
import { LOAN_MIN_AMOUNT_PENCE, toMoney } from '@reserve/sim';
import {
  inMarketBorrowersText,
  loanCapWipeOutWarning,
  applicationResultLabel,
  countLoansByRisk,
  freeToLendPence,
  lendingWarnings,
  strictnessAcceptsLine,
} from '../packages/game/src/lendingPanel';

describe('freeToLendPence', () => {
  it('subtracts pending cash order and minimum reserve from reserves', () => {
    expect(freeToLendPence(100_000_00, 20_000_00, 10_000_00)).toBe(70_000_00);
  });

  it('never goes below zero', () => {
    expect(freeToLendPence(5_000_00, 20_000_00, 10_000_00)).toBe(0);
  });

  it('is zero when everything is committed', () => {
    expect(freeToLendPence(30_000_00, 20_000_00, 10_000_00)).toBe(0);
  });
});

describe('lendingWarnings', () => {
  it('warns when there is no loan officer', () => {
    const warnings = lendingWarnings({
      hasLoanOfficer: false,
      hasUsableLoanDesk: true,
      freeToLendPence: 1_000_000_00,
    });
    expect(warnings.some((w) => w.includes('No loan officer'))).toBe(true);
  });

  it('warns when there is no usable loan desk', () => {
    const warnings = lendingWarnings({
      hasLoanOfficer: true,
      hasUsableLoanDesk: false,
      freeToLendPence: 1_000_000_00,
    });
    expect(warnings.some((w) => w.includes('No usable loan desk'))).toBe(true);
  });

  it('warns when free to lend is below the smallest loan', () => {
    const warnings = lendingWarnings({
      hasLoanOfficer: true,
      hasUsableLoanDesk: true,
      freeToLendPence: LOAN_MIN_AMOUNT_PENCE - 1,
    });
    expect(warnings.some((w) => w.includes('every application will be declined'))).toBe(true);
  });

  it('warns at zero exactly', () => {
    const warnings = lendingWarnings({
      hasLoanOfficer: true,
      hasUsableLoanDesk: true,
      freeToLendPence: 0,
    });
    expect(warnings.some((w) => w.includes('every application will be declined'))).toBe(true);
  });

  it('is empty when everything is fine', () => {
    expect(
      lendingWarnings({
        hasLoanOfficer: true,
        hasUsableLoanDesk: true,
        freeToLendPence: LOAN_MIN_AMOUNT_PENCE,
      }),
    ).toEqual([]);
  });
});

describe('loanCapWipeOutWarning', () => {
  const caps = { low: toMoney(100_000), medium: toMoney(200_000), high: toMoney(300_000) };

  it('checks only the bands each strictness accepts', () => {
    expect(loanCapWipeOutWarning(caps, 'strict', toMoney(150_000))).toBeNull();
    expect(loanCapWipeOutWarning(caps, 'normal', toMoney(150_000))).toBe(
      'One bad loan at this cap could wipe out your own money.',
    );
    expect(loanCapWipeOutWarning(caps, 'loose', toMoney(250_000))).toBe(
      'One bad loan at this cap could wipe out your own money.',
    );
  });

  it('uses strict inequality and hides the warning at zero or negative own money', () => {
    expect(loanCapWipeOutWarning(caps, 'strict', toMoney(100_000))).toBeNull();
    expect(loanCapWipeOutWarning(caps, 'strict', toMoney(0))).toBeNull();
    expect(loanCapWipeOutWarning(caps, 'strict', toMoney(-1))).toBeNull();
  });
});

describe('strictnessAcceptsLine', () => {
  it('describes strict', () => {
    expect(strictnessAcceptsLine('strict')).toBe('accepts low risk only');
  });

  it('describes normal', () => {
    expect(strictnessAcceptsLine('normal')).toBe('accepts low and medium risk');
  });

  it('describes loose', () => {
    expect(strictnessAcceptsLine('loose')).toBe('accepts all risks');
  });
});

describe('applicationResultLabel', () => {
  it('labels approved applications', () => {
    expect(applicationResultLabel('approved', null)).toBe('Approved');
  });

  it('labels risk declines', () => {
    expect(applicationResultLabel('declined', 'risk')).toBe('Declined: too risky');
  });

  it('labels reserve declines', () => {
    expect(applicationResultLabel('declined', 'reserves')).toBe('Declined: not enough reserves');
  });
});

describe('inMarketBorrowersText', () => {
  it('formats the in-market borrower count', () => {
    expect(inMarketBorrowersText(142, 318)).toBe('142 borrowers in market, of 318 in town');
    expect(inMarketBorrowersText(0, 300)).toBe('0 borrowers in market, of 300 in town');
  });
});

describe('countLoansByRisk', () => {
  it('counts loans per risk band', () => {
    const counts = countLoansByRisk([
      { assessment: 'low' },
      { assessment: 'low' },
      { assessment: 'high' },
      { assessment: 'medium' },
    ]);
    expect(counts).toEqual({ low: 2, medium: 1, high: 1 });
  });

  it('counts nothing when empty', () => {
    expect(countLoansByRisk([])).toEqual({ low: 0, medium: 0, high: 0 });
  });
});
