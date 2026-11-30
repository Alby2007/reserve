import {
  ACCOUNTS_PER_FILING_CABINET,
  DAYS_PER_YEAR,
  MIN_FIRST_DEPOSIT_PENCE,
  FIRST_DEPOSIT_SPAN_PENCE,
  MIN_HOLDER_TRANSACTION_PENCE,
  HOLDER_TRANSACTION_SPAN_PENCE,
  RESERVE_ANNUAL_RATE_BPS,
  RIVAL_SAVINGS_RATE_BPS,
  TOWN_ACCOUNT_LIMIT,
} from './constants.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { toMoney, type Money } from './money.js';
import { nextPrng } from './prng.js';
import { getRooms, getVaultCapacity } from './rooms.js';
import {
  getDepositsBalance,
  getReservesBalance,
  getVaultCashBalance,
  type Customer,
  type World,
} from './world.js';

export function paymentEntries(world: World, debitAccount: string, amount: number): LedgerEntry[] {
  const cost = toMoney(amount);
  const reserves = Math.min(getReservesBalance(world), amount);
  const entries: LedgerEntry[] = [{ accountId: debitAccount, amount: cost }];
  if (reserves > 0) entries.push({ accountId: ACCOUNT_IDS.reserves, amount: toMoney(-reserves) });
  if (amount - reserves > 0)
    entries.push({ accountId: ACCOUNT_IDS.cash, amount: toMoney(-(amount - reserves)) });
  return entries;
}

export function getAccountCapacity(world: World): number {
  let cabinets = 0;
  for (const room of getRooms(world)) {
    if (room.roomType !== 'office' || !room.valid) continue;
    const keys = new Set(room.tiles.map((tile) => `${tile.x},${tile.y}`));
    cabinets += world.items.filter(
      (item) => item.type === 'filing-cabinet' && keys.has(`${item.x},${item.y}`),
    ).length;
  }
  return Math.min(TOWN_ACCOUNT_LIMIT, cabinets * ACCOUNTS_PER_FILING_CABINET);
}

export function hasUsableVault(world: World): boolean {
  return (
    getRooms(world).some((room) => room.roomType === 'vault' && room.valid) &&
    getVaultCapacity(world) > 0
  );
}

export function enforceVaultCapacity(world: World): void {
  const vaultCash = getVaultCashBalance(world);
  if (vaultCash <= 0) return;
  const excess = vaultCash - getVaultCapacity(world);
  if (excess <= 0) return;
  postTransaction(world.ledger, world.tick, 'Excess vault cash transferred to reserves', [
    { accountId: ACCOUNT_IDS.reserves, amount: toMoney(excess) },
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(-excess) },
  ]);
}

function postInterest(world: World): void {
  const denominator = 10_000 * DAYS_PER_YEAR * 1000;
  const reserveMilli =
    getReservesBalance(world) * RESERVE_ANNUAL_RATE_BPS * 1000 +
    world.reserveInterestCarryMilliPence;
  const reserveInterest = Math.floor(reserveMilli / denominator);
  world.reserveInterestCarryMilliPence = reserveMilli % denominator;
  if (reserveInterest > 0) {
    postTransaction(world.ledger, world.tick, 'Central bank reserve interest', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(reserveInterest) },
      { accountId: ACCOUNT_IDS.interestIncome, amount: toMoney(-reserveInterest) },
    ]);
    world.customerFiguresToday.interestEarned = toMoney(
      world.customerFiguresToday.interestEarned + reserveInterest,
    );
  }
  const deposits = getDepositsBalance(world);
  const savingsMilli =
    deposits * world.savingsRateBps * 1000 + world.savingsInterestCarryMilliPence;
  const savingsInterest = Math.floor(savingsMilli / denominator);
  world.savingsInterestCarryMilliPence = savingsMilli % denominator;
  if (savingsInterest > 0) {
    postTransaction(world.ledger, world.tick, 'Savings interest', [
      { accountId: ACCOUNT_IDS.interestExpense, amount: toMoney(savingsInterest) },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(-savingsInterest) },
    ]);
    for (const account of world.savingsAccounts) {
      const share = deposits === 0 ? 0 : Math.floor((savingsInterest * account.balance) / deposits);
      account.balance = toMoney(account.balance + share);
    }
    world.customerFiguresToday.interestPaid = toMoney(
      world.customerFiguresToday.interestPaid + savingsInterest,
    );
  }
}

export function processBankingTick(world: World): void {
  const minute = world.tick % 1440;
  if (minute === 0) postInterest(world);
  if (minute === 8 * 60 && world.pendingCashOrderPence > 0) {
    const amount = Math.min(
      world.pendingCashOrderPence,
      getReservesBalance(world),
      getVaultCapacity(world) - getVaultCashBalance(world),
    );
    if (amount > 0)
      postTransaction(world.ledger, world.tick, 'Cash order delivery', [
        { accountId: ACCOUNT_IDS.cash, amount: toMoney(amount) },
        { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
      ]);
    world.pendingCashOrderPence = toMoney(0);
  }
  enforceVaultCapacity(world);
}

export function completeCustomerTransaction(world: World, customer: Customer): void {
  const figures = world.customerFiguresToday;
  const amount = customer.transactionAmount;
  if (amount <= 0) return;
  if (customer.transactionType === 'open') {
    const id = `account-${world.nextSavingsAccountNumber}`;
    world.nextSavingsAccountNumber += 1;
    world.savingsAccounts.push({ id, balance: amount });
    customer.accountId = id;
    postTransaction(world.ledger, world.tick, 'Savings account opening deposit', [
      { accountId: ACCOUNT_IDS.cash, amount },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - amount) },
    ]);
    figures.accountsOpened += 1;
    figures.paidIn = toMoney(figures.paidIn + amount);
    return;
  }
  const account = world.savingsAccounts.find((candidate) => candidate.id === customer.accountId);
  if (account === undefined) return;
  if (customer.transactionType === 'deposit') {
    account.balance = toMoney(account.balance + amount);
    postTransaction(world.ledger, world.tick, 'Savings deposit', [
      { accountId: ACCOUNT_IDS.cash, amount },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - amount) },
    ]);
    figures.paidIn = toMoney(figures.paidIn + amount);
    return;
  }
  if (getVaultCashBalance(world) < amount) {
    figures.withdrawalsRefused += 1;
    return;
  }
  account.balance = toMoney(account.balance - amount);
  postTransaction(world.ledger, world.tick, 'Savings withdrawal', [
    { accountId: ACCOUNT_IDS.deposits, amount },
    { accountId: ACCOUNT_IDS.cash, amount: toMoney(0 - amount) },
  ]);
  figures.withdrawn = toMoney(figures.withdrawn + amount);
  if (customer.transactionType === 'close') {
    world.savingsAccounts = world.savingsAccounts.filter(
      (candidate) => candidate.id !== account.id,
    );
    figures.accountsClosed += 1;
  }
}

export function applicantAmount(world: World): Money {
  return toMoney(
    MIN_FIRST_DEPOSIT_PENCE + Math.floor(nextPrng(world.prng) * FIRST_DEPOSIT_SPAN_PENCE),
  );
}

export function holderTransaction(
  world: World,
  balance: Money,
): { type: 'deposit' | 'withdraw'; amount: Money } {
  const amount = toMoney(
    Math.min(
      balance,
      MIN_HOLDER_TRANSACTION_PENCE +
        Math.floor(nextPrng(world.prng) * HOLDER_TRANSACTION_SPAN_PENCE),
    ),
  );
  const withdrawBias = world.savingsRateBps < RIVAL_SAVINGS_RATE_BPS ? 0.55 : 0.45;
  return { type: nextPrng(world.prng) < withdrawBias ? 'withdraw' : 'deposit', amount };
}
