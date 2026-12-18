// Pure display-only selectors for the deposit-insight panel blocks: what
// unlent deposits cost, and why deposits are moving. Nothing here reads or
// writes behaviour; every function is a pure read of world state.

import { RESERVE_ANNUAL_RATE_BPS } from './constants.js';
import { interestYearDays } from './oneClock.js';
import { ACCOUNT_IDS } from './ledger.js';
import { toMoney } from './money.js';
import { productPricePart, townServiceSummary } from './townAppeal.js';
import { trustAppealFactor } from './trust.js';
import {
  carriedCashAccountId,
  collectionTransitAccountId,
  getDrawerCashBalance,
  getReservesBalance,
  getTotalVaultCashBalance,
  rushTransitAccountId,
  type DepositProduct,
  type World,
} from './world.js';

export function savingsBalancePence(world: World): number {
  return world.savingsAccounts
    .filter((account) => account.product === 'savings')
    .reduce((total, account) => total + account.balance, 0);
}

export function currentBalancePence(world: World): number {
  return world.savingsAccounts
    .filter((account) => account.product === 'current')
    .reduce((total, account) => total + account.balance, 0);
}

export function totalDepositsPence(world: World): number {
  return savingsBalancePence(world) + currentBalancePence(world);
}

/** Balance-weighted average deposit cost in basis points. Current accounts
 * pay no interest, so the average is the savings rate diluted by the current
 * balance. Integer arithmetic, truncated division. */
export function averageDepositRateBps(world: World): number {
  const total = totalDepositsPence(world);
  if (total === 0) return 0;
  return Math.floor((savingsBalancePence(world) * world.savingsRateBps) / total);
}

export function loansOutstandingPence(world: World): number {
  return world.ledger.balances[ACCOUNT_IDS.loans] ?? toMoney(0);
}

export function unlentDepositsPence(world: World): number {
  return Math.max(0, totalDepositsPence(world) - loansOutstandingPence(world));
}

/** Where the unlent deposit pile is sitting for display: reserve-account money
 * earns the reserve rate, while cash outside the reserve account earns nothing. Amounts
 * are capped at the unlent pile; they are an explanatory allocation, not a
 * behavioural claim about tagged money. */
export function unlentDepositStoragePence(world: World): {
  reservesPence: number;
  idleCashPence: number;
} {
  const unlent = unlentDepositsPence(world);
  const reservesPence = Math.min(unlent, getReservesBalance(world));
  const cashOutsideReservesPence =
    getTotalVaultCashBalance(world) +
    world.branches.reduce((total, branch) => {
      const drawerCash = getDrawerCashBalance(world, branch);
      const carriedCash = branch.staff.reduce(
        (carried, staff) => carried + (world.ledger.balances[carriedCashAccountId(staff.id)] ?? 0),
        0,
      );
      const transitCash =
        (world.ledger.balances[collectionTransitAccountId(branch)] ?? 0) +
        (world.ledger.balances[rushTransitAccountId(branch)] ?? 0);
      return total + drawerCash + carriedCash + transitCash;
    }, 0);
  return {
    reservesPence,
    idleCashPence: Math.min(unlent - reservesPence, cashOutsideReservesPence),
  };
}

/** Daily carry of the unlent deposit pile in pence, rounded toward zero.
 * Positive means a cost. Deposit interest is paid on the whole unlent pile;
 * only the portion actually sitting in the reserve account earns the reserve
 * rate. Vault and drawer cash earns nothing. */
export function dailyCarryPence(world: World): number {
  const unlent = unlentDepositsPence(world);
  if (unlent === 0) return 0;
  const depositCost = Math.trunc(
    (unlent * averageDepositRateBps(world)) / 10_000 / interestYearDays(),
  );
  const reserveEarnings = Math.trunc(
    (unlentDepositStoragePence(world).reservesPence * RESERVE_ANNUAL_RATE_BPS) /
      10_000 /
      interestYearDays(),
  );
  return depositCost - reserveEarnings;
}

/** The appeal decomposition exactly as the town computes it, reusing the same
 * exported functions — never reimplemented. All three factors are
 * multiplicative with neutral 1. */
export function depositAppealBreakdown(
  world: World,
  product: DepositProduct,
): {
  priceFactor: number;
  serviceFactor: number;
  trustFactor: number;
  unhappyShare: number;
  averageWaitMinutes: number;
} {
  const service = townServiceSummary(world.town.serviceHistory);
  return {
    priceFactor: productPricePart(world, product),
    serviceFactor: service.service,
    trustFactor: trustAppealFactor(world.town.trust),
    unhappyShare: service.unhappyShare,
    averageWaitMinutes: service.averageWaitMinutes,
  };
}

/** 7-day totals per product from the display-only movement history. */
export function depositMovementTotals(
  world: World,
  product: DepositProduct,
): {
  opened: number;
  closed: number;
  paidInPence: number;
  withdrawnPence: number;
  closedPence: number;
} {
  const entries = world.town.depositMovementHistory.filter((entry) => entry.product === product);
  return {
    opened: entries.reduce((total, entry) => total + entry.opened, 0),
    closed: entries.reduce((total, entry) => total + entry.closed, 0),
    paidInPence: entries.reduce((total, entry) => total + entry.paidInPence, 0),
    withdrawnPence: entries.reduce((total, entry) => total + entry.withdrawnPence, 0),
    closedPence: entries.reduce((total, entry) => total + entry.closedPence, 0),
  };
}
