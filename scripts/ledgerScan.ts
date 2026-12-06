import { ACCOUNT_IDS, type LedgerTransaction } from '@reserve/sim';

export interface LoanRepaymentPosting {
  loanId: string;
  principal: number;
  interest: number;
}

export interface LoanWriteOffPosting {
  loanId: string;
  amount: number;
}

export interface LoanRecoveryPosting {
  loanId: string;
  amount: number;
}

export interface LedgerPostingSummary {
  wages: number;
  transitFees: number;
  loanRepayments: LoanRepaymentPosting[];
  loanWriteOffs: LoanWriteOffPosting[];
  loanRecoveries: LoanRecoveryPosting[];
}

export function transactionNumber(id: string): number {
  return Number(id.slice('tx-'.length));
}

export function transactionsSince(
  transactions: readonly LedgerTransaction[],
  lastTransactionNumber: number,
): { fresh: LedgerTransaction[]; nextLastTransactionNumber: number } {
  const fresh: LedgerTransaction[] = [];
  let nextLastTransactionNumber = lastTransactionNumber;
  for (let index = transactions.length - 1; index >= 0; index -= 1) {
    const transaction = transactions[index];
    if (transaction === undefined) break;
    const number = transactionNumber(transaction.id);
    if (number <= lastTransactionNumber) break;
    fresh.unshift(transaction);
    nextLastTransactionNumber = Math.max(nextLastTransactionNumber, number);
  }
  return { fresh, nextLastTransactionNumber };
}

function loanId(description: string, prefix: string): string | null {
  if (!description.startsWith(prefix)) return null;
  const id = description.slice(prefix.length);
  return /^loan-\d+$/.test(id) ? id : null;
}

export function summarizeLedgerTransactions(
  transactions: readonly LedgerTransaction[],
): LedgerPostingSummary {
  const summary: LedgerPostingSummary = {
    wages: 0,
    transitFees: 0,
    loanRepayments: [],
    loanWriteOffs: [],
    loanRecoveries: [],
  };
  for (const transaction of transactions) {
    for (const entry of transaction.entries) {
      if (entry.accountId === ACCOUNT_IDS.wages) summary.wages += entry.amount;
      if (entry.accountId === ACCOUNT_IDS.transitFees) summary.transitFees += entry.amount;
    }

    const repaymentLoanId = loanId(transaction.description, 'Loan repayment ');
    if (repaymentLoanId !== null) {
      let principal = 0;
      let interest = 0;
      for (const entry of transaction.entries) {
        if (entry.accountId === ACCOUNT_IDS.loans) principal += 0 - entry.amount;
        if (entry.accountId === ACCOUNT_IDS.loanInterestIncome) interest += 0 - entry.amount;
      }
      summary.loanRepayments.push({ loanId: repaymentLoanId, principal, interest });
      continue;
    }

    const writeOffLoanId = loanId(transaction.description, 'Loan written off ');
    if (writeOffLoanId !== null) {
      let amount = 0;
      for (const entry of transaction.entries) {
        if (entry.accountId === ACCOUNT_IDS.loanLosses) amount += entry.amount;
      }
      summary.loanWriteOffs.push({ loanId: writeOffLoanId, amount });
      continue;
    }

    const recoveryLoanId = loanId(transaction.description, 'Loan recovery ');
    if (recoveryLoanId !== null) {
      let amount = 0;
      for (const entry of transaction.entries) {
        if (entry.accountId === ACCOUNT_IDS.recoveries) amount += 0 - entry.amount;
      }
      summary.loanRecoveries.push({ loanId: recoveryLoanId, amount });
    }
  }
  return summary;
}
