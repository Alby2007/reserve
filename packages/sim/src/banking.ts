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
  EMERGENCY_BORROWING_PENALTY_BPS,
  VAULT_CAPACITY_PER_SAFE_PENCE,
  LIVELIHOOD_SHOCK_RULES,
} from './constants.js';
import { ACCOUNT_IDS, postTransaction, type LedgerEntry } from './ledger.js';
import { noteMissedWithdrawal } from './insolvency.js';
import { noteRegulatorDeposit } from './regulator.js';
import { deskCashAccountId, ensureAssetAccount, getCashBalance } from './world.js';
import { shockCoversDay, type Livelihood } from './livelihoods.js';
import { joinerLogText, leaverLogText, movedLogText, pushLogLine } from './townLog.js';
import { joinerDriver, leaverDriver } from './townAppeal.js';
import { toMoney, type Money } from './money.js';
import { reachableMovementTiles } from './movement.js';
import { nextPrng } from './prng.js';
import { getRooms, itemReachable } from './rooms.js';
import { worldTimeAtTick } from './time.js';
import {
  collectionTransitAccountId,
  getEmergencyBorrowingOwed,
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

/**
 * Median of the branch's recorded completed-day counter withdrawals, in pence.
 * Uses the days available when fewer than seven are recorded; zero with none.
 * Even counts take the lower midpoint, a + floor((b - a) / 2), which is exact
 * integer arithmetic for sorted safe-integer pence. This selector is read only
 * for display, but the history behind it is not: see busyDayWithdrawalsPence.
 */
export function typicalDailyWithdrawalsPence(branch: Branch): Money {
  const recorded = branch.withdrawnHistoryPence;
  if (recorded.length === 0) return toMoney(0);
  const sorted = [...recorded].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return toMoney(sorted[middle] ?? 0);
  const lower = sorted[middle - 1] ?? 0;
  const upper = sorted[middle] ?? 0;
  return toMoney(lower + Math.floor((upper - lower) / 2));
}

/** Suggested notice threshold: the 90th-percentile balance of the bank's open
 * accounts — the balance only the largest tenth of customers exceed — using
 * the nearest-rank method: sort ascending and take the entry at rank
 * ceil(90/100 x N). Rounded down to the £500 step the command requires,
 * floored at £2,000, capped at £1,000,000. With no accounts, £2,000. A
 * threshold scaled to what customers actually hold engages the notice
 * mechanism; one scaled to vault capacity does not. */
export function suggestedNoticeThresholdPence(world: World): Money {
  const balances = world.savingsAccounts.map((account) => account.balance as number);
  if (balances.length === 0) return toMoney(200_000);
  balances.sort((a, b) => a - b);
  const rank = Math.ceil((90 * balances.length) / 100);
  const percentile = balances[rank - 1] ?? 0;
  const rounded = Math.floor(percentile / 50_000) * 50_000;
  return toMoney(Math.min(100_000_000, Math.max(200_000, rounded)));
}

/** Largest recorded completed-day counter withdrawals, in pence. Read by the
 * bank panel's busy-day line and by the standing cash rule in cashShipments,
 * where it sets the floor for how much vault cash the rule keeps or orders —
 * the rule's margin against a heavy day is only honest if this figure is cash
 * actually paid, which the daily limit or balance caps can reduce below what
 * customers asked for. */
export function busyDayWithdrawalsPence(branch: Branch): Money {
  const recorded = branch.withdrawnHistoryPence;
  if (recorded.length === 0) return toMoney(0);
  return toMoney(Math.max(...recorded));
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

  // Emergency borrowing penalty interest: same accrual shape as reserve and
  // saver interest, charged on whatever is owed at midnight. Reserves pay
  // what they can; the uncovered shortfall is capitalised into the amount
  // owed instead of failing or driving reserves negative. The remainder
  // resets while nothing is owed so a repaid episode carries no fractions.
  const emergencyOwed = getEmergencyBorrowingOwed(world);
  if (emergencyOwed === 0) {
    world.emergencyBorrowingInterestRemainder = 0;
  } else {
    const accrual = interestAccrual(
      emergencyOwed,
      RESERVE_ANNUAL_RATE_BPS + EMERGENCY_BORROWING_PENALTY_BPS,
      world.emergencyBorrowingInterestRemainder,
    );
    world.emergencyBorrowingInterestRemainder = accrual.remainder;
    if (accrual.interest > 0) {
      const paid = toMoney(Math.min(getReservesBalance(world), accrual.interest));
      if (paid > 0) {
        postTransaction(world.ledger, world.tick, 'Emergency borrowing interest', [
          { accountId: ACCOUNT_IDS.emergencyBorrowingInterest, amount: paid },
          { accountId: ACCOUNT_IDS.reserves, amount: toMoney(0 - paid) },
        ]);
      }
      const shortfall = toMoney(accrual.interest - paid);
      if (shortfall > 0) {
        postTransaction(world.ledger, world.tick, 'Capitalised emergency borrowing interest', [
          { accountId: ACCOUNT_IDS.emergencyBorrowingInterest, amount: shortfall },
          { accountId: ACCOUNT_IDS.centralBankBorrowing, amount: toMoney(0 - shortfall) },
        ]);
      }
    }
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
  if (worldTimeAtTick(world.tick).minuteOfDay !== 0) return;
  postCurrentAccountFees(world);
  postInterest(world);
  // Collection vans complete their run exactly at midnight: cash in transit
  // since the 8am pickup becomes central-bank reserves. The credit lands
  // after the day's interest accrual - money that spent the day on the road
  // earns nothing for the day it travelled. The 8am shipments themselves live
  // in cashShipments.ts, invoked by step() right after this tick.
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
      world.dailyCashLimit.enabled ||
      world.savingsAccounts.length >= getSavingsAccountMaximum(world)
    ) {
      figures.accountsLost += 1;
      return;
    }
    const product = customer.product ?? 'savings';
    // Every account belongs to a resident — nobody is invented at the
    // counter. A joiner visit without a register entry behind it is a broken
    // visit, not a new person: it ends as a lost opening, like any other
    // turned-away joiner.
    const resident =
      customer.residentId === null
        ? undefined
        : world.town.residents.find((candidate) => candidate.id === customer.residentId);
    if (resident === undefined) {
      figures.accountsLost += 1;
      return;
    }
    // One person holds at most one account per product. It cannot arise from
    // tonight's picks — nobody is picked twice — so a duplicate here means
    // the visit outlived its own account state; the visit ends untouched.
    if (
      world.savingsAccounts.some(
        (account) => account.residentId === resident.id && account.product === product,
      )
    ) {
      return;
    }
    const id = `account-${world.nextSavingsAccountNumber}`;
    world.nextSavingsAccountNumber += 1;
    world.savingsAccounts.push({
      id,
      product,
      openedDay: worldTimeAtTick(world.tick).day,
      residentId: resident.id,
      person: resident.person,
      mood: 70,
      balance: amount,
      interestRemainder: 0,
      cashPaidTodayPence: 0,
      leaving: false,
      lastPartMoveDay: null,
    });
    // A new customer is a Castlegate resident who switches — the flip happens
    // when the first account opens, and opening a second product changes
    // nothing.
    resident.bank = 'you';
    world.town.depositMovementToday[product].opened += 1;
    const joinedDay = worldTimeAtTick(world.tick).day;
    const joinedDriver = joinerDriver(world, product);
    world.town.log = pushLogLine(world.town.log, {
      day: joinedDay,
      kind: 'joined',
      product,
      personName: customer.person.name,
      driver: joinedDriver,
      amountPence: null,
      text: joinerLogText(joinedDay, customer.person.name, product, joinedDriver),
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
    noteRegulatorDeposit(world);
    figures.accountsOpened += 1;
    figures.paidIn = toMoney(figures.paidIn + amount);
    world.town.depositMovementToday[product].paidInPence += amount;
    return;
  }

  const account = world.savingsAccounts.find((candidate) => candidate.id === customer.accountId);
  if (account === undefined) return;
  // Collection visits for closures pay the full balance at collection time,
  // whatever the booking request was — interest keeps accruing overnight.
  if (customer.visitType === 'collection') {
    const booking = branch.withdrawalBookings.find(
      (candidate) => candidate.accountId === account.id,
    );
    if (booking !== undefined && booking.close) {
      customer.transactionType = 'close';
      customer.transactionAmount = account.balance;
    }
  }
  const product = account.product;
  const productName = product === 'savings' ? 'Savings' : 'Current';
  if (customer.transactionType === 'deposit') {
    if (amount === 0) return;
    account.balance = toMoney(account.balance + amount);
    postTransaction(world.ledger, world.tick, `${productName} deposit`, [
      { accountId: settlementCashAccount(world, branch, customer), amount },
      { accountId: depositLedgerAccount(product), amount: toMoney(0 - amount) },
    ]);
    noteRegulatorDeposit(world);
    figures.paidIn = toMoney(figures.paidIn + amount);
    return;
  }

  const isCollection = customer.visitType === 'collection';
  // Never pay out more than the account holds. The amount is fixed when the
  // customer sets off, but the balance can only shrink while they travel — a
  // leaver closure and a routine withdrawal for one account can be in the
  // bank at once, since only routine visits check for that — so what was
  // affordable at the door may no longer be at the counter. A closure pays
  // exactly what is there, even if that is nothing: the visit ends unpaid
  // rather than refused, because the bank is not short of cash — the account
  // is simply empty.
  const owed =
    customer.transactionType === 'close'
      ? account.balance
      : toMoney(Math.min(amount, account.balance));
  // The daily cash limit applies first, before the notice threshold: the
  // capped amount is what the counter can hand over today, so it is the
  // amount the notice decision is made on. Cash already paid to this account
  // today counts against the limit — it is per account, not per visit.
  const dailyLimit = world.dailyCashLimit;
  const limitApplies =
    dailyLimit.enabled &&
    (customer.transactionType === 'withdraw' || customer.transactionType === 'close');
  let servedAmount = owed;
  let limitBit = false;
  if (limitApplies && owed > 0) {
    const remaining = Math.max(0, dailyLimit.limitPence - account.cashPaidTodayPence);
    if (owed > remaining) {
      servedAmount = toMoney(Math.max(0, remaining));
      limitBit = true;
    }
  }
  const notice = branch.noticeThreshold;
  if (
    notice.enabled &&
    !isCollection &&
    servedAmount >= notice.thresholdPence &&
    servedAmount > 0 &&
    branch.withdrawalBookings.every((booking) => booking.accountId !== account.id)
  ) {
    // Large withdrawals need a day's notice: no cash moves today. The visit
    // ends as served, the booking is collected tomorrow, and the town sees
    // an orderly bank rather than a refusal.
    const today = worldTimeAtTick(world.tick).day;
    branch.withdrawalBookings.push({
      id: `booking-${world.nextWithdrawalBookingNumber}`,
      branchId: branch.id,
      accountId: account.id,
      amountPence: servedAmount,
      bookedDay: today,
      collectDay: today + 1,
      close: customer.transactionType === 'close',
    });
    world.nextWithdrawalBookingNumber += 1;
    figures.withdrawalsBooked += 1;
    (world.pendingSimEvents as object[]).push({
      type: 'withdrawal.booked',
      tick: world.tick,
      branchId: branch.id,
      accountId: account.id,
      amountPence: servedAmount,
      collectDay: today + 1,
    });
    customer.transactionAmount = toMoney(0);
    return;
  }

  const cashAccount = settlementCashAccount(world, branch, customer);
  const deskCash = world.ledger.balances[cashAccount] ?? toMoney(0);
  if (deskCash < servedAmount) {
    figures.withdrawalsRefused += 1;
    // A drawer running dry while the vault or reserves hold the money is a
    // logistics problem, not insolvency: only a bank whose total cash cannot
    // cover the withdrawal has missed a payment.
    if (getCashBalance(world) < servedAmount) noteMissedWithdrawal(world);
    // A collection that cannot be paid rolls to the next day; the customer
    // keeps coming back until the cash is there.
    if (isCollection) {
      const booking = branch.withdrawalBookings.find(
        (candidate) => candidate.accountId === account.id,
      );
      if (booking !== undefined) booking.collectDay += 1;
    }
    return;
  }
  if (servedAmount > 0) {
    account.balance = toMoney(account.balance - servedAmount);
    if (customer.visitType === 'part-move') {
      const movedDay = worldTimeAtTick(world.tick).day;
      world.town.log = pushLogLine(world.town.log, {
        day: movedDay,
        kind: 'moved',
        product: account.product,
        personName: account.person.name,
        driver: 'price',
        amountPence: servedAmount,
        text: movedLogText(movedDay, account.person.name),
      });
    }
    postTransaction(
      world.ledger,
      world.tick,
      customer.transactionType === 'close'
        ? `${productName} account closure`
        : `${productName} withdrawal`,
      [
        { accountId: depositLedgerAccount(product), amount: servedAmount },
        { accountId: cashAccount, amount: toMoney(0 - servedAmount) },
      ],
    );
    figures.withdrawn = toMoney(figures.withdrawn + servedAmount);
    world.town.depositMovementToday[product].withdrawnPence += servedAmount;
    if (customer.transactionType === 'close') {
      // Closure payouts are a subset of money taken out, tracked separately so
      // the panel can say how much of the outflow came from closed accounts.
      world.town.depositMovementToday[product].closedPence += servedAmount;
    }
    figures.withdrawalsServed += 1;
    account.cashPaidTodayPence += servedAmount;
    if (isCollection) {
      if (limitBit) {
        // The capped collection pays what the limit allows; the booking
        // keeps the rest and rolls to tomorrow without counting as refused.
        const booking = branch.withdrawalBookings.find(
          (candidate) => candidate.accountId === account.id,
        );
        if (booking !== undefined) {
          booking.amountPence = toMoney(Math.max(0, booking.amountPence - servedAmount));
          booking.collectDay += 1;
        }
      } else {
        branch.withdrawalBookings = branch.withdrawalBookings.filter(
          (booking) => booking.accountId !== account.id,
        );
        (world.pendingSimEvents as object[]).push({
          type: 'withdrawal.collected',
          tick: world.tick,
          branchId: branch.id,
          accountId: account.id,
          amountPence: servedAmount,
        });
      }
    }
    // Same money flow as the world-level figure above — the cash actually
    // paid, not the amount the customer set off to take, which the daily
    // limit or the balance cap may have reduced — attributed to the branch
    // whose counter served the withdrawal. Rolled into the branch's 7-day
    // history at the midnight figures rollover, where the busy-day floor of
    // the standing cash rule reads it: recording the request here would have
    // the rule keep or order cash the counter cannot pay out.
    branch.withdrawnTodayPence = toMoney(branch.withdrawnTodayPence + servedAmount);
  }
  if (limitBit) {
    // Capped, paid, and served — never a refusal. The rest of the request is
    // dropped for a withdrawal; a closure stays open and leaving and its
    // holder comes back on the normal next-day leaver visit for more.
    figures.withdrawalsLimited += 1;
  }
  if (customer.transactionType === 'close' && !(limitBit && account.balance > 0)) {
    const closedDay = worldTimeAtTick(world.tick).day;
    const closedDriver = leaverDriver(world, account);
    world.town.log = pushLogLine(world.town.log, {
      day: closedDay,
      kind: 'left',
      product,
      personName: account.person.name,
      driver: closedDriver,
      // The closing balance, for the measurement's drain attribution; the
      // panel never shows it.
      amountPence: account.balance,
      text: leaverLogText(closedDay, account.person.name, product, closedDriver),
    });
    world.savingsAccounts = world.savingsAccounts.filter(
      (candidate) => candidate.id !== account.id,
    );
    // A resident whose last account with you closes goes back to Castlegate.
    // Closing one of two products changes nothing about their bank.
    const owner = world.town.residents.find((candidate) => candidate.id === account.residentId);
    if (
      owner !== undefined &&
      !world.savingsAccounts.some((candidate) => candidate.residentId === owner.id)
    ) {
      owner.bank = 'castlegate';
    }
    customer.accountId = null;
    figures.accountsClosed += 1;
    world.town.depositMovementToday[product].closed += 1;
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
  livelihood?: Livelihood,
): { type: 'deposit' | 'withdraw'; amount: Money } {
  const pointsAboveRival = (world.savingsRateBps - world.town.rivalSavingsRateBps) / 100;
  let depositChance =
    product === 'savings' ? clampChance(0.55 + pointsAboveRival * 0.1, 0.2, 0.8) : 0.55;
  // Savers draw on their savings when their own livelihood is hit: for the
  // window they are more likely to withdraw rather than deposit, and they
  // draw larger amounts. The draws consumed are unchanged — only the
  // parameters move — so a game without shocks is unaffected.
  const day = worldTimeAtTick(world.tick).day;
  const underPressure =
    livelihood !== undefined &&
    world.livelihoodShocks.shock !== null &&
    world.livelihoodShocks.shock.group === livelihood &&
    shockCoversDay(
      world.livelihoodShocks.shock,
      day,
      LIVELIHOOD_SHOCK_RULES.saverWithdrawalWindowDays,
    );
  if (underPressure) {
    const withdrawalChance = Math.min(
      1,
      (1 - depositChance) * LIVELIHOOD_SHOCK_RULES.saverWithdrawalChanceMultiplier,
    );
    depositChance = 1 - withdrawalChance;
  }
  const type = balance === 0 || nextPrng(world.prng) < depositChance ? 'deposit' : 'withdraw';
  const minimum =
    product === 'savings' ? MIN_HOLDER_TRANSACTION_PENCE : MIN_CURRENT_HOLDER_TRANSACTION_PENCE;
  const span =
    product === 'savings' ? HOLDER_TRANSACTION_SPAN_PENCE : CURRENT_HOLDER_TRANSACTION_SPAN_PENCE;
  const drawn = minimum + Math.floor(nextPrng(world.prng) * span);
  const amount = toMoney(
    type === 'deposit'
      ? drawn
      : Math.min(
          balance,
          underPressure
            ? Math.floor(drawn * LIVELIHOOD_SHOCK_RULES.saverWithdrawalSizeMultiplier)
            : drawn,
        ),
  );
  return { type, amount };
}
