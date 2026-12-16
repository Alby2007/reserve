import { describe, expect, it } from 'vitest';
import { LOAN_MIN_AMOUNT_PENCE, toMoney } from '@reserve/sim';
import {
  inMarketBorrowersText,
  loanCapWipeOutWarning,
  applicationMemoryDeclineDay,
  applicationResultLabel,
  countLoansByRisk,
  freeToLendPence,
  lendingWarnings,
  rivalLendingToYouText,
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

  it('labels memory declines with the day of the rating the bank remembered', () => {
    expect(applicationResultLabel('declined', 'risk', 40)).toBe(
      'Declined: rated high risk on 09/02/26',
    );
  });
});

describe('applicationMemoryDeclineDay', () => {
  const borrowerWithMemory = {
    assessments: [
      { day: 40, risk: 'high' as const, lender: 'you' as const },
      { day: 52, risk: 'medium' as const, lender: 'you' as const },
    ],
  };

  function application(overrides: Record<string, unknown>) {
    return {
      result: 'declined' as const,
      reason: 'risk' as const,
      assessment: 'medium' as const,
      day: 55,
      borrowerId: 'borrower-1',
      ...overrides,
    };
  }

  it('gives the memory day when a medium-read borrower was declined on a remembered high', () => {
    expect(applicationMemoryDeclineDay(application({}), borrowerWithMemory)).toBe(40);
  });

  it('reads only your file when reconstructing the bank memory behind a decline', () => {
    const sharedMemory = {
      assessments: [
        { day: 40, risk: 'high' as const, lender: 'you' as const },
        { day: 41, risk: 'high' as const, lender: 'castlegate' as const },
      ],
    };
    expect(applicationMemoryDeclineDay(application({}), sharedMemory)).toBe(40);
    // By day 131 your high has expired but Castlegate's day-41 high is still
    // inside the window: leaking the other bank's file would produce 41 here.
    expect(applicationMemoryDeclineDay(application({ day: 131 }), sharedMemory)).toBeNull();
  });

  it('is null when the interview itself read high — the decline needs no memory to explain it', () => {
    expect(
      applicationMemoryDeclineDay(application({ assessment: 'high' }), borrowerWithMemory),
    ).toBeNull();
  });

  it('is null for approvals, reserve declines and walk-ins with no borrower record', () => {
    expect(
      applicationMemoryDeclineDay(application({ result: 'approved' }), borrowerWithMemory),
    ).toBeNull();
    expect(
      applicationMemoryDeclineDay(application({ reason: 'reserves' }), borrowerWithMemory),
    ).toBeNull();
    expect(
      applicationMemoryDeclineDay(application({ borrowerId: null }), borrowerWithMemory),
    ).toBeNull();
  });

  it('is null when the only high rating is outside the memory window', () => {
    // Day 55 application, high on day 40 is inside; the same application on
    // day 131+ puts it 91+ days back — memory expired, so the reconstruction
    // says memory played no part. (A decline then would need another cause.)
    expect(applicationMemoryDeclineDay(application({ day: 130 }), borrowerWithMemory)).toBe(40);
    expect(applicationMemoryDeclineDay(application({ day: 131 }), borrowerWithMemory)).toBeNull();
  });

  it('ignores assessments recorded after the application day', () => {
    const lateMemory = {
      assessments: [{ day: 60, risk: 'high' as const, lender: 'you' as const }],
    };
    expect(applicationMemoryDeclineDay(application({ day: 55 }), lateMemory)).toBeNull();
  });
});

describe('inMarketBorrowersText', () => {
  it('formats the in-market borrower count', () => {
    expect(inMarketBorrowersText(142, 318)).toBe(
      '142 borrowers in market, of 318 who would ever borrow',
    );
    expect(inMarketBorrowersText(0, 300)).toBe(
      '0 borrowers in market, of 300 who would ever borrow',
    );
  });
});

describe('rivalLendingToYouText', () => {
  it('formats Castlegate lending to your customers with plural and singular loans', () => {
    expect(rivalLendingToYouText(5, toMoney(28_400_00))).toBe(
      'Castlegate lends to your customers: 5 loans, £28,400.00',
    );
    expect(rivalLendingToYouText(1, toMoney(1_000_00))).toBe(
      'Castlegate lends to your customers: 1 loan, £1,000.00',
    );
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
