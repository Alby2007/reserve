import { TRANSIT_FEE_PENCE } from './constants.js';
import type { CashPolicyCollectEvent, CashPolicyOrderEvent, SimEvent } from './events.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { formatMoney, isMoneyValue, toMoney, type Money } from './money.js';
import { getBranchVaultCashCapacity, paymentEntries } from './banking.js';
import { worldTimeAtTick } from './time.js';
import {
  collectionTransitAccountId,
  ensureAssetAccount,
  getReservesBalance,
  getVaultCashBalance,
  vaultCashAccountId,
  type Branch,
  type World,
} from './world.js';

/**
 * Cash shipments between the vault and central-bank reserves. Manual
 * cash.order / cash.collect commands schedule a pending amount that the 08:00
 * cycle ships; the standing cash rule writes the same pending fields and lets
 * the same functions execute them, so policy and manual shipments share one
 * code path, one transit account and one fee.
 */

export function cashOrderRejection(world: World, amount: number): string | null {
  if (!isMoneyValue(amount) || amount < 0) {
    return 'cash order amount must be a non-negative integer number of pence';
  }
  // The fee rides the same rail as the principal: scheduling commits both, so
  // affordability is measured against amount + fee - a shipment the bank
  // cannot afford to execute cannot be scheduled.
  if (amount > 0 && amount + TRANSIT_FEE_PENCE > getReservesBalance(world)) {
    return `cash order exceeds reserves: ${formatMoney(toMoney(amount))} plus the ${formatMoney(toMoney(TRANSIT_FEE_PENCE))} transit fee requested but only ${formatMoney(getReservesBalance(world))} is available`;
  }
  return null;
}

export function cashCollectionRejection(
  world: World,
  branch: Branch,
  amount: number,
): string | null {
  if (!isMoneyValue(amount) || amount < 0) {
    return 'cash collection amount must be a non-negative integer number of pence';
  }
  // Mirror of the order validation against its own source: the vault is the
  // collection's source, and the fee rides the same rail. Vault cash moves
  // before pickup and the pickup honestly takes what exists - the scheduling
  // check is a sanity rail, not a guarantee.
  if (amount > 0 && amount > getVaultCashBalance(world, branch)) {
    return `cash collection exceeds vault cash: ${formatMoney(toMoney(amount))} requested but only ${formatMoney(getVaultCashBalance(world, branch))} is in the vault`;
  }
  return null;
}

/** Ships a scheduled cash order at 08:00; returns the amount actually delivered. */
export function deliverPendingCashOrder(world: World, branch: Branch): Money {
  if (branch.pendingCashOrderPence <= 0) return toMoney(0);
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
  return toMoney(amount);
}

/** Picks up a scheduled cash collection at 08:00; returns the amount actually taken. */
export function pickUpPendingCashCollection(world: World, branch: Branch): Money {
  const scheduledCollection = branch.pendingCashCollectionPence ?? toMoney(0);
  if (scheduledCollection <= 0) return toMoney(0);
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
  return taken;
}

/**
 * The standing cash rule: at 08:00 a branch whose vault cash sits above its
 * maximum sends the excess down to the band midpoint, and a branch below its
 * minimum orders up to the midpoint, capped by what reserves can cover after
 * the transit fee. Shipments reuse the pending-order/collection rail, so the
 * transit account, fee and midnight credit are identical to manual shipments.
 */
export function applyCashPolicy(world: World, branch: Branch): SimEvent[] {
  const policy = branch.cashPolicy;
  const vaultCash = getVaultCashBalance(world, branch);
  const target = toMoney(Math.floor((policy.minVaultPence + policy.maxVaultPence) / 2));
  if (vaultCash > policy.maxVaultPence) {
    const amount = vaultCash - target;
    if (cashCollectionRejection(world, branch, amount) !== null) return [];
    branch.pendingCashCollectionPence = toMoney(amount);
    const taken = pickUpPendingCashCollection(world, branch);
    const event: CashPolicyCollectEvent = {
      type: 'cash.policy-collect',
      tick: world.tick,
      branchId: branch.id,
      amountPence: taken,
      targetPence: target,
    };
    return [event];
  }
  if (vaultCash < policy.minVaultPence && branch.pendingCashOrderPence === 0) {
    const need = target - vaultCash;
    const affordable = Math.max(0, getReservesBalance(world) - TRANSIT_FEE_PENCE);
    const amount = Math.min(need, affordable);
    let delivered = toMoney(0);
    if (amount > 0 && cashOrderRejection(world, amount) === null) {
      branch.pendingCashOrderPence = toMoney(amount);
      delivered = deliverPendingCashOrder(world, branch);
    }
    const event: CashPolicyOrderEvent = {
      type: 'cash.policy-order',
      tick: world.tick,
      branchId: branch.id,
      requestedPence: toMoney(need),
      orderedPence: delivered,
      shortfallPence: toMoney(need - delivered),
      targetPence: target,
    };
    return [event];
  }
  return [];
}

/**
 * The 08:00 cash cycle: each branch ships any manually scheduled order and
 * collection first; the standing rule then acts only when no manual shipment
 * was due, so a player order always wins the morning's single shipment slot.
 */
export function processCashCycle(world: World): SimEvent[] {
  const events: SimEvent[] = [];
  if (worldTimeAtTick(world.tick).minuteOfDay !== 8 * 60) return events;
  for (const branch of world.branches) {
    const manualShipmentDue =
      branch.pendingCashOrderPence > 0 || (branch.pendingCashCollectionPence ?? 0) > 0;
    deliverPendingCashOrder(world, branch);
    pickUpPendingCashCollection(world, branch);
    if (branch.cashPolicy.enabled && !manualShipmentDue) {
      events.push(...applyCashPolicy(world, branch));
    }
  }
  return events;
}
