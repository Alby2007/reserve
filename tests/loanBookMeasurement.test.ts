import { describe, expect, it } from 'vitest';

import { toMoney, type ActiveLoan, type LedgerTransaction } from '@reserve/sim';

import { operatingProfitForDailyLines } from '../scripts/economyShared.ts';
import { summarizeLedgerTransactions, transactionsSince } from '../scripts/ledgerScan.ts';
import {
  adaptiveStrictnessDecision,
  applyLoanRecoveryToRecord,
  applyLoanRepaymentToRecord,
  applyLoanWriteOffToRecord,
  cohortComplete,
  createCohortLoanRecord,
  depositAwareRateDecision,
  idleCashForDepositAware,
  summarizeCohortLoans,
} from '../scripts/loanBookShared.ts';

function loanFixture(): ActiveLoan {
  return {
    id: 'loan-1',
    amount: toMoney(1_000),
    outstanding: toMoney(1_000),
    rateBps: 700,
    termDays: 4,
    assessment: 'medium',
    pricingBand: 'medium',
    approvedDay: 10,
    interestRemainder: 0,
    stressValue: 0.99,
    troubleDayOfTerm: 4,
    baseDefaultChance: 0.02,
    recoveryMeans: 0.5,
    recoveryNoise: 0.5,
    recoveryDelayDays: 7,
    daysElapsed: 0,
    principalRepaid: toMoney(0),
    borrowerId: 'borrower-1',
  };
}

describe('operating profit measurement', () => {
  it('treats recoveries as income rather than a cost or an omission', () => {
    const day = {
      day: 1,
      reserveInterest: 10,
      loanInterest: 100,
      fees: 5,
      interestPaid: 20,
      wages: 30,
      transitFees: 2,
      writtenOff: 40,
      recovered: 12,
    };
    expect(operatingProfitForDailyLines([day])).toBe(35);
    expect(operatingProfitForDailyLines([{ ...day, recovered: 0 }])).toBe(23);
  });
});

describe('loan cohort bookkeeping', () => {
  it('accumulates interest and principal and marks repayment on the final term day', () => {
    const record = createCohortLoanRecord(loanFixture());
    applyLoanRepaymentToRecord(record, 250, 10);
    applyLoanRepaymentToRecord(record, 250, 10);
    expect(record.outcome).toBe('active');
    applyLoanRepaymentToRecord(record, 500, 8);
    expect(record).toMatchObject({
      outcome: 'repaid',
      interestReceived: 28,
      principalRepaid: 1_000,
      outcomeDayOfTerm: 3,
      outcomeDay: 13,
    });
  });

  it('marks a write-off on the day after the number of completed payments', () => {
    const record = createCohortLoanRecord(loanFixture());
    applyLoanRepaymentToRecord(record, 250, 10);
    applyLoanWriteOffToRecord(record, 750);
    expect(record).toMatchObject({
      outcome: 'defaulted',
      amountWrittenOff: 750,
      outcomeDayOfTerm: 2,
      outcomeDay: 12,
    });
  });

  it('waits for a default recovery before completion and includes it in unit economics', () => {
    const loan = {
      ...loanFixture(),
      stressValue: 0,
      troubleDayOfTerm: 2,
      recoveryMeans: 0.5,
      recoveryNoise: 0.5,
      recoveryDelayDays: 9,
    };
    const record = createCohortLoanRecord(loan);
    applyLoanRepaymentToRecord(record, 250, 0);
    applyLoanWriteOffToRecord(record, 750);
    expect(record.recoveryDueDay).toBe(21);
    expect(cohortComplete([record])).toBe(false);
    applyLoanRecoveryToRecord(record, 150, 21, 'steady');
    expect(record).toMatchObject({
      amountRecovered: 150,
      recoveryPostedDay: 21,
      recoveryEconomyCondition: 'steady',
      recoveryResolved: true,
    });
    expect(cohortComplete([record])).toBe(true);
    const summary = summarizeCohortLoans([record]);
    expect(summary).toMatchObject({
      lossPer100: 75,
      recoveryPer100: 15,
      netLossPer100: 60,
      netBeforeRecoveriesPer100: -75,
      netPer100: -60,
    });
  });

  it('summarises only cohort-window loans and reports per-100 unit economics', () => {
    const inWindow = createCohortLoanRecord(loanFixture());
    applyLoanRepaymentToRecord(inWindow, 1_000, 40);
    const outside = createCohortLoanRecord({ ...loanFixture(), id: 'loan-2', approvedDay: 30 });
    expect(cohortComplete([inWindow, outside])).toBe(true);
    const summary = summarizeCohortLoans([inWindow]);
    expect(summary).toMatchObject({
      loansApproved: 1,
      totalLent: 1_000,
      meanTermDays: 4,
      defaultsByCount: 0,
      interestPer100: 4,
      lossPer100: 0,
      netPer100: 4,
    });
  });
});

describe('adaptive play rules', () => {
  it('tightens one notch when write-offs exceed half of loan interest', () => {
    expect(
      adaptiveStrictnessDecision({
        strictness: 'loose',
        writeOffsLast14Days: 501,
        loanInterestLast14Days: 1_000,
        defaultsLast14Days: 1,
        loanTurnedAwayLast14Days: 0,
        daysSinceStrictnessChange: 7,
      }),
    ).toBe('normal');
  });

  it('respects the strictness cooldown and loosens only with turned-away arrivals and no defaults', () => {
    const base = {
      strictness: 'normal' as const,
      writeOffsLast14Days: 0,
      loanInterestLast14Days: 1_000,
      defaultsLast14Days: 0,
      loanTurnedAwayLast14Days: 2,
    };
    expect(adaptiveStrictnessDecision({ ...base, daysSinceStrictnessChange: 6 })).toBeNull();
    expect(adaptiveStrictnessDecision({ ...base, daysSinceStrictnessChange: 7 })).toBe('loose');
  });

  it('moves saver and loan rates in the documented deposit-aware cases', () => {
    const input = {
      deposits: 10_000,
      vaultCash: 5_000,
      reserves: 1_007_000,
      pendingCashOrder: 0,
      savingsRateBps: 200,
      loanRateBps: 825,
      inMarketBorrowers: 0,
      daysSinceSavingsRateChange: 7,
      daysSinceLoanRateChange: 7,
    };
    expect(idleCashForDepositAware(input)).toBe(12_000);
    expect(depositAwareRateDecision(input)).toEqual({ savingsRateBps: 175, loanRateBps: 800 });
    expect(depositAwareRateDecision({ ...input, inMarketBorrowers: 25, loanRateBps: 700 })).toEqual(
      { savingsRateBps: 175, loanRateBps: 725 },
    );
  });
});

describe('ledger transaction scanning', () => {
  const transactions: LedgerTransaction[] = [
    {
      id: 'tx-1',
      tick: 0,
      description: 'unrelated',
      entries: [],
    },
    {
      id: 'tx-2',
      tick: 1,
      description: 'Loan repayment loan-7',
      entries: [
        { accountId: 'central-bank-reserves', amount: toMoney(110) },
        { accountId: 'loans', amount: toMoney(-100) },
        { accountId: 'loan-interest-income', amount: toMoney(-10) },
      ],
    },
    {
      id: 'tx-3',
      tick: 2,
      description: 'Loan written off loan-8',
      entries: [
        { accountId: 'loan-losses', amount: toMoney(250) },
        { accountId: 'loans', amount: toMoney(-250) },
      ],
    },
    {
      id: 'tx-4',
      tick: 3,
      description: 'Loan recovery loan-8',
      entries: [
        { accountId: 'central-bank-reserves', amount: toMoney(75) },
        { accountId: 'recoveries', amount: toMoney(-75) },
      ],
    },
  ];

  it('returns only transactions after the remembered transaction number', () => {
    expect(transactionsSince(transactions, 1).fresh.map((transaction) => transaction.id)).toEqual([
      'tx-2',
      'tx-3',
      'tx-4',
    ]);
    expect(transactionsSince(transactions, 2).fresh.map((transaction) => transaction.id)).toEqual([
      'tx-3',
      'tx-4',
    ]);
  });

  it('extracts loan repayment and write-off amounts without sim fixtures', () => {
    const summary = summarizeLedgerTransactions(transactions);
    expect(summary.loanRepayments).toEqual([{ loanId: 'loan-7', principal: 100, interest: 10 }]);
    expect(summary.loanWriteOffs).toEqual([{ loanId: 'loan-8', amount: 250 }]);
    expect(summary.loanRecoveries).toEqual([{ loanId: 'loan-8', amount: 75 }]);
  });
});
