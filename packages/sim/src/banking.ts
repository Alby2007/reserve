import {
  ACCOUNTS_PER_FILING_CABINET,
  CURRENT_FIRST_DEPOSIT_SPAN_PENCE,
  MIN_CURRENT_FIRST_DEPOSIT_PENCE,
  INTEREST_DENOMINATOR,
  MIN_FIRST_DEPOSIT_PENCE,
  FIRST_DEPOSIT_SPAN_PENCE,
  MIN_HOLDER_TRANSACTION_PENCE,
  HOLDER_TRANSACTION_SPAN_PENCE,
  MIN_CURRENT_HOLDER_TRANSACTION_PENCE,
  CURRENT_HOLDER_TRANSACTION_SPAN_PENCE,
  RESERVE_ANNUAL_RATE_BPS,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  TRANSIT_FEE_PENCE,
} from './constants.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { deskCashAccountId, ensureAssetAccount } from './world.js';
import { toMoney, type Money } from './money.js';
import { reachableMovementTiles } from './movement.js';
import { nextPrng } from './prng.js';
import { getRooms, itemReachable } from './rooms.js';
import { worldTimeAtTick } from './time.js';
import {
  collectionTransitAccountId,
  getReservesBalance,
  getVaultCashBalance,
  vaultCashAccountId,
  type Branch,
  type Customer,
  type DepositProduct,
  type World,
} from './world.js';

export function paymentEntries(
  world: World,
  branch: Branch,
  debitAccount: string,
  amount: number,
): LedgerEntry[] {
  const cost = toMoney(amount);
  const reserves = Math.min(getReservesBalance(world), amount);
  const entries: LedgerEntry[] = [{ accountId: debitAccount, amount: cost }];
  if (reserves > 0) entries.push({ accountId: ACCOUNT_IDS.reserves, amount: toMoney(-reserves) });
  if (amount - reserves > 0) {
    entries.push({
      accountId: vaultCashAccountId(branch),
      amount: toMoney(-(amount - reserves)),
    });
  }
  return entries;
}

export function paymentEntriesAcrossBranches(
  world: World,
  debitAccount: string,
  amount: number,
): LedgerEntry[] {
  const entries: LedgerEntry[] = [{ accountId: debitAccount, amount: toMoney(amount) }];
  let remaining = amount;
  const reserves = Math.min(getReservesBalance(world), remaining);
  if (reserves > 0) {
    entries.push({ accountId: ACCOUNT_IDS.reserves, amount: toMoney(-reserves) });
    remaining -= reserves;
  }
  for (const branch of world.branches) {
    if (remaining <= 0) break;
    const cash = Math.min(getVaultCashBalance(world, branch), remaining);
    if (cash <= 0) continue;
    entries.push({ accountId: vaultCashAccountId(branch), amount: toMoney(-cash) });
    remaining -= cash;
  }
  return entries;
}

interface BankingDerived {
  revision: string;
  vaultCapacity: Money;
  accountCapacity: number;
  hasUsableVault: boolean;
}

const bankingDerivedCache = new WeakMap<World, BankingDerived>();

function key(position: { x: number; y: number }): string {
  return `${position.x},${position.y}`;
}

interface BranchVaultDerived {
  revision: number;
  capacity: Money;
  usable: boolean;
}

const branchVaultCache = new WeakMap<Branch, BranchVaultDerived>();

function deriveBranchVault(branch: Branch): BranchVaultDerived {
  const cached = branchVaultCache.get(branch);
  if (cached?.revision === branch.layoutRevision) return cached;
  const reachable = reachableMovementTiles(branch);
  let capacity = 0;
  let validVault = false;
  for (const room of getRooms(branch)) {
    if (room.roomType !== 'vault' || !room.valid) continue;
    validVault = true;
    const roomKeys = new Set(room.tiles.map(key));
    const reachableSafes = branch.items.filter(
      (item) => item.type === 'safe' && roomKeys.has(key(item)) && itemReachable(item, reachable),
    ).length;
    capacity += reachableSafes * VAULT_CAPACITY_PER_SAFE_PENCE;
  }
  const derived = {
    revision: branch.layoutRevision,
    capacity: toMoney(capacity),
    usable: validVault && capacity > 0,
  };
  branchVaultCache.set(branch, derived);
  return derived;
}

export function getBranchVaultCashCapacity(branch: Branch): Money {
  return deriveBranchVault(branch).capacity;
}

export function getTotalVaultCashCapacity(world: World): Money {
  return toMoney(
    world.branches.reduce((total, branch) => total + getBranchVaultCashCapacity(branch), 0),
  );
}

export function hasUsableVault(branch: Branch): boolean {
  return deriveBranchVault(branch).usable;
}

function deriveBanking(world: World): BankingDerived {
  const revision = world.branches
    .map((branch) => `${branch.id}:${branch.layoutRevision}`)
    .join('|');
  const cached = bankingDerivedCache.get(world);
  if (cached?.revision === revision) return cached;

  let vaultCapacity = 0;
  let filingCabinets = 0;
  let validVault = false;

  for (const branch of world.branches) {
    const reachable = reachableMovementTiles(branch);
    for (const room of getRooms(branch)) {
      const roomKeys = new Set(room.tiles.map(key));
      if (room.roomType === 'office' && room.valid) {
        filingCabinets += branch.items.filter(
          (item) => item.type === 'filing-cabinet' && roomKeys.has(key(item)),
        ).length;
      }
      if (room.roomType === 'vault' && room.valid) {
        validVault = true;
        const reachableSafes = branch.items.filter(
          (item) =>
            item.type === 'safe' && roomKeys.has(key(item)) && itemReachable(item, reachable),
        ).length;
        vaultCapacity += reachableSafes * VAULT_CAPACITY_PER_SAFE_PENCE;
      }
    }
  }

  const capacity = toMoney(vaultCapacity);
  const derived = {
    revision,
    vaultCapacity: capacity,
    accountCapacity: filingCabinets * ACCOUNTS_PER_FILING_CABINET,
    hasUsableVault: validVault && capacity > 0,
  };
  bankingDerivedCache.set(world, derived);
  return derived;
}

export function getAccountCapacity(world: World): number {
  return deriveBanking(world).accountCapacity;
}

export function getVaultCashCapacity(world: World): Money {
  return deriveBanking(world).vaultCapacity;
}

export function getSavingsAccountMaximum(world: World): number {
  const playerLimit = world.savingsAccountLimit ?? Number.MAX_SAFE_INTEGER;
  return Math.min(getAccountCapacity(world), playerLimit, world.town.population);
}

export function enforceVaultCapacity(world: World): void {
  for (const branch of world.branches) {
    const vaultCash = getVaultCashBalance(world, branch);
    if (vaultCash <= 0) continue;
    const excess = vaultCash - getBranchVaultCashCapacity(branch);
    if (excess <= 0) continue;
    postTransaction(world.ledger, world.tick, 'Excess vault cash transferred to reserves', [
      { accountId: ACCOUNT_IDS.reserves, amount: toMoney(excess) },
      { accountId: vaultCashAccountId(branch), amount: toMoney(-excess) },
    ]);
  }
}

const interestDenominator = BigInt(INTEREST_DENOMINATOR);

function interestAccrual(
  balance: Money,
  rateBps: number,
  remainder: number,
): { interest: Money; remainder: number } {
  const numerator = BigInt(balance) * BigInt(rateBps) + BigInt(remainder);
  return {
    interest: toMoney(Number(numerator / interestDenominator)),
    remainder: Number(numerator % interestDenominator),
  };
}

function postInterest(world: World): void {
  const reserveAccrual = interestAccrual(
    getReservesBalance(world),
    RESERVE_ANNUAL_RATE_BPS,
    world.reserveInterestRemainder,
  );
  if (reserveAccrual.interest > 0) {
    postTransaction(world.ledger, world.tick, 'Central bank reserve interest', [
      { accountId: ACCOUNT_IDS.reserves, amount: reserveAccrual.interest },
      { accountId: ACCOUNT_IDS.interestIncome, amount: toMoney(0 - reserveAccrual.interest) },
    ]);
    world.customerFiguresToday.interestEarned = toMoney(
      world.customerFiguresToday.interestEarned + reserveAccrual.interest,
    );
  }
  world.reserveInterestRemainder = reserveAccrual.remainder;

  const credits = world.savingsAccounts
    .filter((account) => account.product === 'savings')
    .map((account) => ({
      account,
      accrual: interestAccrual(account.balance, world.savingsRateBps, account.interestRemainder),
    }));
  const savingsInterest = toMoney(
    credits.reduce((total, credit) => total + credit.accrual.interest, 0),
  );
  if (savingsInterest > 0) {
    postTransaction(world.ledger, world.tick, 'Savings interest', [
      { accountId: ACCOUNT_IDS.interestExpense, amount: savingsInterest },
      { accountId: ACCOUNT_IDS.deposits, amount: toMoney(0 - savingsInterest) },
    ]);
    world.customerFiguresToday.interestPaid = toMoney(
      world.customerFiguresToday.interestPaid + savingsInterest,
    );
  }
  for (const credit of credits) {
    credit.account.balance = toMoney(credit.account.balance + credit.accrual.interest);
    credit.account.interestRemainder = credit.accrual.remainder;
  }
}

function depositLedgerAccount(product: DepositProduct): string {
  return product === 'savings' ? ACCOUNT_IDS.deposits : ACCOUNT_IDS.currentDeposits;
}

function postCurrentAccountFees(world: World): void {
  const day = worldTimeAtTick(world.tick).day;
  for (const account of world.savingsAccounts) {
    if (account.product !== 'current') continue;
    const daysSinceOpening = day - account.openedDay;
    if (daysSinceOpening <= 0 || daysSinceOpening % 7 !== 0) continue;
    const amount = toMoney(Math.min(world.currentAccountFeePence, account.balance));
    if (amount === 0) continue;
    account.balance = toMoney(account.balance - amount);
    postTransaction(world.ledger, world.tick, 'Current account weekly fee', [
      { accountId: ACCOUNT_IDS.currentDeposits, amount },
      { accountId: ACCOUNT_IDS.feeIncome, amount: toMoney(0 - amount) },
    ]);
    world.customerFiguresToday.feesCollected = toMoney(
      world.customerFiguresToday.feesCollected + amount,
    );
  }
}

export function processBankingTick(world: World): void {
  const minute = worldTimeAtTick(world.tick).minuteOfDay;
  if (minute === 0) {
    postCurrentAccountFees(world);
    postInterest(world);
    // Collection vans complete their run exactly at midnight: cash in transit
    // since the 8am pickup becomes central-bank reserves. The credit lands
    // after the day's interest accrual - money that spent the day on the road
    // earns nothing for the day it travelled.
    for (const branch of world.branches) {
      const transitId = collectionTransitAccountId(branch);
      const inTransit = world.ledger.balances[transitId] ?? toMoney(0);
      if (inTransit > 0) {
        postTransaction(world.ledger, world.tick, 'Cash collection credited', [
          { accountId: ACCOUNT_IDS.reserves, amount: inTransit },
          { accountId: transitId, amount: toMoney(0 - inTransit) },
        ]);
      }
    }
  }
  if (minute !== 8 * 60) return;
  for (const branch of world.branches) {
    if (branch.pendingCashOrderPence > 0) {
      const amount = Math.min(
        branch.pendingCashOrderPence,
        getReservesBalance(world),
        Math.max(0, getBranchVaultCashCapacity(branch) - getVaultCashBalance(world, branch)),
      );
      // The fee is charged when the truck actually ships cash. A delivery that
      // moves nothing - empty reserves or a full vault - is no shipment and
      // charges nothing, exactly mirroring the empty-pickup collection case.
      if (amount > 0) {
        postTransaction(world.ledger, world.tick, 'Cash order delivery', [
          { accountId: vaultCashAccountId(branch), amount: toMoney(amount) },
          { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - amount) },
        ]);
        postTransaction(
          world.ledger,
          world.tick,
          'Transit fee',
          paymentEntries(world, branch, ACCOUNT_IDS.transitFees, TRANSIT_FEE_PENCE),
        );
      }
      branch.pendingCashOrderPence = toMoney(0);
    }
    const scheduledCollection = branch.pendingCashCollectionPence ?? toMoney(0);
    if (scheduledCollection > 0) {
      // The truck takes what exists, up to the scheduled amount: overnight
      // withdrawals honestly shrink the shipment. An empty vault means no
      // shipment at all - nothing moves and no fee is charged, since the
      // service purchased is cash transit and no cash transited.
      const taken = toMoney(Math.min(scheduledCollection, getVaultCashBalance(world, branch)));
      if (taken > 0) {
        const transitId = collectionTransitAccountId(branch);
        ensureAssetAccount(world, transitId);
        postTransaction(world.ledger, world.tick, 'Cash collection pickup', [
          { accountId: transitId, amount: taken },
          { accountId: vaultCashAccountId(branch), amount: toMoney(0 - taken) },
        ]);
        postTransaction(
          world.ledger,
          world.tick,
          'Transit fee',
          paymentEntries(world, branch, ACCOUNT_IDS.transitFees, TRANSIT_FEE_PENCE),
        );
      }
      branch.pendingCashCollectionPence = toMoney(0);
    }
  }
}

/**
 * Where a customer transaction physically settles: the serving counter's desk
 * cash account. Counterless direct settlement — a unit-test-only path, since
 * production completion always happens at a counter — falls back to the
 * vault, matching pre-physicalisation semantics.
 */
function settlementCashAccount(world: World, branch: Branch, customer: Customer): string {
  if (customer.counterId != null) {
    const account = deskCashAccountId(customer.counterId);
    ensureAssetAccount(world, account);
    return account;
  }
  return vaultCashAccountId(branch);
}

export function completeCustomerTransaction(
  world: World,
  branch: Branch,
  customer: Customer,
): void {
  const figures = world.customerFiguresToday;
  const amount = customer.transactionAmount;
  if (customer.transactionType === 'none') return;
  if (amount < 0) return;
  if (customer.transactionType === 'open') {
    if (amount === 0) return;
    if (
      !hasUsableVault(branch) ||
      world.savingsAccounts.length >= getSavingsAccountMaximum(world)
    ) {
      figures.accountsLost += 1;
      return;
    }
    const product = customer.product ?? 'savings';
    const id = `account-${world.nextSavingsAccountNumber}`;
    world.nextSavingsAccountNumber += 1;
    world.savingsAccounts.push({
      id,
      product,
      openedDay: worldTimeAtTick(world.tick).day,
      person: customer.person,
      mood: 70,
      balance: amount,
      interestRemainder: 0,
      leaving: false,
    });
    customer.accountId = id;
    postTransaction(
      world.ledger,
      world.tick,
      `${product === 'savings' ? 'Savings' : 'Current'} account opening deposit`,
      [
        { accountId: settlementCashAccount(world, branch, customer), amount },
        { accountId: depositLedgerAccount(product), amount: toMoney(0 - amount) },
      ],
    );
    figures.accountsOpened += 1;
    figures.paidIn = toMoney(figures.paidIn + amount);
    return;
  }

  const account = world.savingsAccounts.find((candidate) => candidate.id === customer.accountId);
  if (account === undefined) return;
  const product = account.product;
  const productName = product === 'savings' ? 'Savings' : 'Current';
  if (customer.transactionType === 'deposit') {
    if (amount === 0) return;
    account.balance = toMoney(account.balance + amount);
    postTransaction(world.ledger, world.tick, `${productName} deposit`, [
      { accountId: settlementCashAccount(world, branch, customer), amount },
      { accountId: depositLedgerAccount(product), amount: toMoney(0 - amount) },
    ]);
    figures.paidIn = toMoney(figures.paidIn + amount);
    return;
  }

  const cashAccount = settlementCashAccount(world, branch, customer);
  const deskCash = world.ledger.balances[cashAccount] ?? toMoney(0);
  if (deskCash < amount) {
    figures.withdrawalsRefused += 1;
    return;
  }
  if (amount > 0) {
    account.balance = toMoney(account.balance - amount);
    postTransaction(
      world.ledger,
      world.tick,
      customer.transactionType === 'close'
        ? `${productName} account closure`
        : `${productName} withdrawal`,
      [
        { accountId: depositLedgerAccount(product), amount },
        { accountId: cashAccount, amount: toMoney(0 - amount) },
      ],
    );
    figures.withdrawn = toMoney(figures.withdrawn + amount);
  }
  if (customer.transactionType === 'close') {
    world.savingsAccounts = world.savingsAccounts.filter(
      (candidate) => candidate.id !== account.id,
    );
    customer.accountId = null;
    figures.accountsClosed += 1;
  }
}

export function firstDepositAmount(world: World, product: DepositProduct): Money {
  const minimum = product === 'savings' ? MIN_FIRST_DEPOSIT_PENCE : MIN_CURRENT_FIRST_DEPOSIT_PENCE;
  const span = product === 'savings' ? FIRST_DEPOSIT_SPAN_PENCE : CURRENT_FIRST_DEPOSIT_SPAN_PENCE;
  return toMoney(minimum + Math.floor(nextPrng(world.prng) * span));
}

function clampChance(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function holderTransaction(
  world: World,
  balance: Money,
  product: DepositProduct,
): { type: 'deposit' | 'withdraw'; amount: Money } {
  const pointsAboveRival = (world.savingsRateBps - world.town.rivalSavingsRateBps) / 100;
  const depositChance =
    product === 'savings' ? clampChance(0.55 + pointsAboveRival * 0.1, 0.2, 0.8) : 0.55;
  const type = balance === 0 || nextPrng(world.prng) < depositChance ? 'deposit' : 'withdraw';
  const minimum =
    product === 'savings' ? MIN_HOLDER_TRANSACTION_PENCE : MIN_CURRENT_HOLDER_TRANSACTION_PENCE;
  const span =
    product === 'savings' ? HOLDER_TRANSACTION_SPAN_PENCE : CURRENT_HOLDER_TRANSACTION_SPAN_PENCE;
  const amount = toMoney(
    type === 'deposit'
      ? minimum + Math.floor(nextPrng(world.prng) * span)
      : Math.min(balance, minimum + Math.floor(nextPrng(world.prng) * span)),
  );
  return { type, amount };
}
