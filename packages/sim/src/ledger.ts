import { LEDGER_TRANSACTION_HISTORY_LIMIT } from './constants.js';
import { isMoneyValue, toMoney, type Money } from './money.js';

export const ACCOUNT_IDS = {
  shareCapital: 'share-capital',
  miscellaneousExpense: 'miscellaneous-expense',
  premises: 'premises',
  land: 'land',
  writeOffs: 'write-offs',
  equipment: 'equipment',
  wages: 'wages',
  reserves: 'central-bank-reserves',
  deposits: 'savings-deposits',
  currentDeposits: 'current-deposits',
  feeIncome: 'fee-income',
  interestIncome: 'interest-income',
  interestExpense: 'interest-expense',
  loans: 'loans',
  loanInterestIncome: 'loan-interest-income',
  loanLosses: 'loan-losses',
  recoveries: 'recoveries',
  transitFees: 'transit-fees',
  centralBankBorrowing: 'central-bank-borrowing',
  emergencyBorrowingInterest: 'emergency-borrowing-interest',
  loansSeized: 'loans-seized',
} as const;

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

export interface LedgerAccount {
  type: AccountType;
}

export interface LedgerEntry {
  accountId: string;
  /** Positive is a debit; negative is a credit. */
  amount: Money;
}

export interface LedgerTransaction {
  id: string;
  tick: number;
  description: string;
  entries: LedgerEntry[];
}

export interface LedgerState {
  accounts: Record<string, LedgerAccount>;
  balances: Record<string, Money>;
  transactions: LedgerTransaction[];
  nextTransactionNumber: number;
}

export type PostTransactionResult =
  { ok: true; transaction: LedgerTransaction } | { ok: false; reason: string };

const ZERO_PENCE = toMoney(0);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

export function createInitialLedger(): LedgerState {
  return {
    accounts: {
      [ACCOUNT_IDS.shareCapital]: { type: 'equity' },
      [ACCOUNT_IDS.miscellaneousExpense]: { type: 'expense' },
      [ACCOUNT_IDS.premises]: { type: 'asset' },
      [ACCOUNT_IDS.land]: { type: 'asset' },
      [ACCOUNT_IDS.writeOffs]: { type: 'expense' },
      [ACCOUNT_IDS.equipment]: { type: 'asset' },
      [ACCOUNT_IDS.wages]: { type: 'expense' },
      [ACCOUNT_IDS.interestExpense]: { type: 'expense' },
      [ACCOUNT_IDS.interestIncome]: { type: 'income' },
      [ACCOUNT_IDS.deposits]: { type: 'liability' },
      [ACCOUNT_IDS.currentDeposits]: { type: 'liability' },
      [ACCOUNT_IDS.feeIncome]: { type: 'income' },
      [ACCOUNT_IDS.reserves]: { type: 'asset' },
      [ACCOUNT_IDS.loans]: { type: 'asset' },
      [ACCOUNT_IDS.loanInterestIncome]: { type: 'income' },
      [ACCOUNT_IDS.loanLosses]: { type: 'expense' },
      [ACCOUNT_IDS.recoveries]: { type: 'income' },
      [ACCOUNT_IDS.transitFees]: { type: 'expense' },
      [ACCOUNT_IDS.centralBankBorrowing]: { type: 'liability' },
      [ACCOUNT_IDS.emergencyBorrowingInterest]: { type: 'expense' },
      [ACCOUNT_IDS.loansSeized]: { type: 'expense' },
    },
    balances: {
      [ACCOUNT_IDS.shareCapital]: ZERO_PENCE,
      [ACCOUNT_IDS.miscellaneousExpense]: ZERO_PENCE,
      [ACCOUNT_IDS.premises]: ZERO_PENCE,
      [ACCOUNT_IDS.land]: ZERO_PENCE,
      [ACCOUNT_IDS.writeOffs]: ZERO_PENCE,
      [ACCOUNT_IDS.equipment]: ZERO_PENCE,
      [ACCOUNT_IDS.wages]: ZERO_PENCE,
      [ACCOUNT_IDS.interestExpense]: ZERO_PENCE,
      [ACCOUNT_IDS.interestIncome]: ZERO_PENCE,
      [ACCOUNT_IDS.deposits]: ZERO_PENCE,
      [ACCOUNT_IDS.currentDeposits]: ZERO_PENCE,
      [ACCOUNT_IDS.feeIncome]: ZERO_PENCE,
      [ACCOUNT_IDS.reserves]: ZERO_PENCE,
      [ACCOUNT_IDS.loans]: ZERO_PENCE,
      [ACCOUNT_IDS.loanInterestIncome]: ZERO_PENCE,
      [ACCOUNT_IDS.loanLosses]: ZERO_PENCE,
      [ACCOUNT_IDS.recoveries]: ZERO_PENCE,
      [ACCOUNT_IDS.transitFees]: ZERO_PENCE,
      [ACCOUNT_IDS.centralBankBorrowing]: ZERO_PENCE,
      [ACCOUNT_IDS.emergencyBorrowingInterest]: ZERO_PENCE,
      [ACCOUNT_IDS.loansSeized]: ZERO_PENCE,
    },
    transactions: [],
    nextTransactionNumber: 1,
  };
}

function balanceOf(ledger: LedgerState, accountId: string): Money {
  return ledger.balances[accountId] ?? ZERO_PENCE;
}

function validateEntries(
  ledger: LedgerState,
  entries: readonly LedgerEntry[],
): { ok: true; deltas: Map<string, bigint> } | { ok: false; reason: string } {
  if (entries.length < 2) {
    return { ok: false, reason: 'transaction must contain at least two entries' };
  }

  const deltas = new Map<string, bigint>();
  let sum = 0n;

  for (const entry of entries) {
    if (!(entry.accountId in ledger.accounts)) {
      return { ok: false, reason: `unknown account: ${entry.accountId}` };
    }

    if (!isMoneyValue(entry.amount)) {
      return {
        ok: false,
        reason: `amount for ${entry.accountId} must be a safe integer number of pence`,
      };
    }

    const amount = BigInt(entry.amount);
    sum += amount;
    deltas.set(entry.accountId, (deltas.get(entry.accountId) ?? 0n) + amount);
  }

  if (sum !== 0n) {
    return { ok: false, reason: 'transaction entries do not sum to zero' };
  }

  return { ok: true, deltas };
}

/**
 * Validates and atomically posts a double-entry transaction.
 * Positive amounts are debits and negative amounts are credits.
 */
export function postTransaction(
  ledger: LedgerState,
  tick: number,
  description: string,
  entries: readonly LedgerEntry[],
): PostTransactionResult {
  if (!Number.isSafeInteger(tick) || tick < 0) {
    return { ok: false, reason: 'transaction tick must be a non-negative safe integer' };
  }

  if (description.length === 0) {
    return { ok: false, reason: 'transaction description must not be empty' };
  }

  if (
    !Number.isSafeInteger(ledger.nextTransactionNumber) ||
    ledger.nextTransactionNumber < 1 ||
    ledger.nextTransactionNumber >= Number.MAX_SAFE_INTEGER
  ) {
    return { ok: false, reason: 'transaction number is outside the safe integer range' };
  }

  const validation = validateEntries(ledger, entries);
  if (!validation.ok) {
    return validation;
  }

  const nextBalances = new Map<string, Money>();

  for (const [accountId, delta] of validation.deltas) {
    const nextBalance = BigInt(balanceOf(ledger, accountId)) + delta;
    if (nextBalance > MAX_SAFE_BIGINT || nextBalance < MIN_SAFE_BIGINT) {
      return {
        ok: false,
        reason: `resulting balance for ${accountId} is not a safe integer`,
      };
    }

    nextBalances.set(accountId, toMoney(Number(nextBalance)));
  }

  for (const [accountId, nextBalance] of nextBalances) {
    if (accountId.startsWith('cash-') && nextBalance < 0) {
      return { ok: false, reason: 'transaction would make cash negative' };
    }
  }
  const nextReservesBalance = nextBalances.get(ACCOUNT_IDS.reserves);
  if (nextReservesBalance !== undefined && nextReservesBalance < 0) {
    return { ok: false, reason: 'transaction would make reserves negative' };
  }

  for (const [accountId, balance] of nextBalances) {
    ledger.balances[accountId] = balance;
  }

  const transaction: LedgerTransaction = {
    id: `tx-${ledger.nextTransactionNumber}`,
    tick,
    description,
    entries: entries.map((entry) => ({ accountId: entry.accountId, amount: entry.amount })),
  };

  ledger.nextTransactionNumber += 1;
  ledger.transactions.push(transaction);

  const excessTransactions = ledger.transactions.length - LEDGER_TRANSACTION_HISTORY_LIMIT;
  if (excessTransactions > 0) {
    ledger.transactions.splice(0, excessTransactions);
  }

  return { ok: true, transaction };
}
