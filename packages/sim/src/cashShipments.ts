import { RUSH_DELIVERY_FEE_PENCE, TRANSIT_FEE_PENCE } from './constants.js';
import {
  autoCashBandPence,
  busyDayWithdrawalsPence,
  suggestedNoticeThresholdPence,
} from './banking.js';
import type {
  CashDeliveredEvent,
  CashPolicyCollectEvent,
  CashPolicyOrderEvent,
  SimEvent,
} from './events.js';
import { ACCOUNT_IDS, postTransaction } from './ledger.js';
import { formatMoney, isMoneyValue, toMoney, type Money } from './money.js';
import { getBranchVaultCashCapacity, paymentEntries } from './banking.js';
import { getDrawerRefillDemandPence } from './tellerCash.js';
import { worldTimeAtTick } from './time.js';
import {
  collectionTransitAccountId,
  ensureAssetAccount,
  rushTransitAccountId,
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

/**
 * The one way shipment cash enters a vault: the amount actually delivered is
 * capped by the vault's free capacity and posted as a vault credit against
 * whatever account funded the shipment (reserves for scheduled orders, the
 * rush-transit account for same-day rush deliveries). Cash beyond the vault's
 * capacity is never moved: for a scheduled order it simply stays where it
 * was, for a rush delivery the caller sweeps it back to reserves - the net
 * ledger effect is identical either way.
 */
export function deliverCashToVault(
  world: World,
  branch: Branch,
  requestedPence: number,
  sourceAccountId: string,
): Money {
  const amount = Math.min(
    requestedPence,
    Math.max(0, getBranchVaultCashCapacity(branch) - getVaultCashBalance(world, branch)),
  );
  if (amount > 0) {
    postTransaction(world.ledger, world.tick, 'Cash order delivery', [
      { accountId: vaultCashAccountId(branch), amount: toMoney(amount) },
      { accountId: sourceAccountId, amount: toMoney(0 - amount) },
    ]);
  }
  return toMoney(amount);
}

/** Ships a scheduled cash order at 08:00; returns the amount actually delivered. */
export function deliverPendingCashOrder(world: World, branch: Branch): Money {
  if (branch.pendingCashOrderPence <= 0) return toMoney(0);
  const amount = Math.min(branch.pendingCashOrderPence, getReservesBalance(world));
  const delivered = deliverCashToVault(world, branch, amount, ACCOUNT_IDS.reserves);
  // The fee is charged when the truck actually ships cash. A delivery that
  // moves nothing - empty reserves or a full vault - is no shipment and
  // charges nothing, exactly mirroring the empty-pickup collection case.
  if (delivered > 0) {
    postTransaction(
      world.ledger,
      world.tick,
      'Transit fee',
      paymentEntries(world, branch, ACCOUNT_IDS.transitFees, TRANSIT_FEE_PENCE),
    );
  }
  branch.pendingCashOrderPence = toMoney(0);
  return delivered;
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
  // Booked withdrawals due today are certain demand: the rule tops up to
  // cover them on top of the band midpoint, still capped by vault capacity
  // and reserves in the same shipment logic below.
  const bookingsDuePence = branch.withdrawalBookings
    .filter((booking) => booking.collectDay <= worldTimeAtTick(world.tick).day)
    .reduce((sum, booking) => sum + booking.amountPence, 0);
  const midpoint = Math.floor((policy.minVaultPence + policy.maxVaultPence) / 2);
  const drawerRefillDemand = getDrawerRefillDemandPence(world, branch);
  const refillAdjustedMidpoint = midpoint + drawerRefillDemand;
  const refillAdjustedMinimum = policy.minVaultPence + drawerRefillDemand;
  const refillAdjustedMaximum = policy.maxVaultPence + drawerRefillDemand;
  // The busy-day guard: rushing cash in is pointless if the 08:00 sweep
  // throws it straight back out. The floor is what a busy day plus today's
  // booked collections would demand; the rule never collects below it and
  // orders up against it. With no withdrawal history and no bookings the
  // floor is zero and every formula below reduces to the unguarded rule.
  const floor = busyDayWithdrawalsPence(branch) + bookingsDuePence;
  const guardedBase = Math.max(refillAdjustedMidpoint, floor);
  if (vaultCash > refillAdjustedMaximum) {
    const collectTarget = toMoney(guardedBase);
    const amount = vaultCash - collectTarget;
    const unguardedAmount = vaultCash - (refillAdjustedMidpoint + bookingsDuePence);
    const guardKept = Math.max(0, Math.min(unguardedAmount, vaultCash) - Math.max(0, amount));
    if (amount <= 0) {
      if (guardKept <= 0) return [];
      // The guard blocked the sweep entirely: say so, honestly, with a
      // zero collection rather than silence.
      const blocked: CashPolicyCollectEvent = {
        type: 'cash.policy-collect',
        tick: world.tick,
        branchId: branch.id,
        amountPence: toMoney(0),
        targetPence: collectTarget,
        guardKeptPence: toMoney(guardKept),
        drawerRefillPence: toMoney(drawerRefillDemand),
      };
      return [blocked];
    }
    if (cashCollectionRejection(world, branch, amount) !== null) return [];
    branch.pendingCashCollectionPence = toMoney(amount);
    const taken = pickUpPendingCashCollection(world, branch);
    const event: CashPolicyCollectEvent = {
      type: 'cash.policy-collect',
      tick: world.tick,
      branchId: branch.id,
      amountPence: taken,
      targetPence: collectTarget,
      guardKeptPence: toMoney(guardKept),
      drawerRefillPence: toMoney(drawerRefillDemand),
    };
    return [event];
  }
  if (vaultCash < Math.max(refillAdjustedMinimum, floor) && branch.pendingCashOrderPence === 0) {
    // floor already contains the day's bookings: adding them again when the
    // floor dominates double-counts certain demand.
    const target = toMoney(Math.max(refillAdjustedMidpoint + bookingsDuePence, floor));
    const need = target - vaultCash;
    const affordable = Math.max(0, getReservesBalance(world) - TRANSIT_FEE_PENCE);
    const amount = Math.min(need, affordable);
    let delivered = toMoney(0);
    if (amount > 0 && cashOrderRejection(world, amount) === null) {
      branch.pendingCashOrderPence = toMoney(amount);
      delivered = deliverPendingCashOrder(world, branch);
    }
    const guardAdded = Math.max(0, guardedBase - refillAdjustedMidpoint);
    const vaultCapacity = getBranchVaultCashCapacity(branch);
    const freeVaultSpace = Math.max(0, vaultCapacity - vaultCash);
    const shortfallReason =
      need - delivered <= 0
        ? null
        : vaultCapacity === 0
          ? 'no-safe'
          : freeVaultSpace <= affordable
            ? 'vault-space'
            : 'reserves';
    const event: CashPolicyOrderEvent = {
      type: 'cash.policy-order',
      tick: world.tick,
      branchId: branch.id,
      requestedPence: toMoney(need),
      orderedPence: delivered,
      shortfallPence: toMoney(need - delivered),
      targetPence: target,
      guardAddedPence: toMoney(guardAdded),
      drawerRefillPence: toMoney(drawerRefillDemand),
      shortfallReason,
    };
    return [event];
  }
  return [];
}

/** Validation for the rush-order command: whole pounds in £100 steps,
 * affordable alongside the fee from reserves alone, one delivery at a time. */
export function cashRushOrderRejection(
  world: World,
  branch: Branch,
  amount: number,
): string | null {
  if (!isMoneyValue(amount) || amount <= 0) {
    return 'rush delivery amount must be a positive integer number of pence';
  }
  if (amount % 10_000 !== 0) {
    return `rush delivery amount must be a multiple of ${formatMoney(toMoney(10_000))}`;
  }
  if (amount + RUSH_DELIVERY_FEE_PENCE > getReservesBalance(world)) {
    return `rush delivery exceeds reserves: ${formatMoney(toMoney(amount))} plus the ${formatMoney(toMoney(RUSH_DELIVERY_FEE_PENCE))} rush fee requested but only ${formatMoney(getReservesBalance(world))} is available`;
  }
  if (branch.rushDelivery !== null) {
    return 'a rush delivery is already in transit for this branch';
  }
  return null;
}

/**
 * Rush deliveries arriving this tick, at any time of day. The vault credit
 * goes through the same deliverCashToVault path as the 08:00 shipments, so
 * capacity is respected identically; whatever the vault cannot hold returns
 * to reserves, matching the net effect of a scheduled order that simply
 * leaves the undeliverable portion where it was. No fee here - the rush fee
 * was charged when the delivery was ordered.
 */
export function processRushDeliveries(world: World): SimEvent[] {
  const events: SimEvent[] = [];
  for (const branch of world.branches) {
    const delivery = branch.rushDelivery;
    if (delivery === null || world.tick < delivery.arrivesAtTick) continue;
    const transitId = rushTransitAccountId(branch);
    const inTransit = world.ledger.balances[transitId] ?? toMoney(0);
    const delivered = deliverCashToVault(world, branch, inTransit, transitId);
    const returned = toMoney(inTransit - delivered);
    if (returned > 0) {
      postTransaction(world.ledger, world.tick, 'Rush delivery excess returned to reserves', [
        { accountId: ACCOUNT_IDS.reserves, amount: returned },
        { accountId: transitId, amount: toMoney(0 - returned) },
      ]);
    }
    branch.rushDelivery = null;
    if (delivered > 0) {
      const event: CashDeliveredEvent = {
        type: 'cash.delivered',
        tick: world.tick,
        branchId: branch.id,
        amountPence: delivered,
        source: 'rush',
      };
      events.push(event);
    }
  }
  return events;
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
    events.push(...applyAutoCashMaintenance(world, branch));
    const manualShipmentDue =
      branch.pendingCashOrderPence > 0 || (branch.pendingCashCollectionPence ?? 0) > 0;
    const delivered = deliverPendingCashOrder(world, branch);
    if (delivered > 0) {
      events.push({
        type: 'cash.delivered',
        tick: world.tick,
        branchId: branch.id,
        amountPence: delivered,
        source: 'order',
      });
    }
    pickUpPendingCashCollection(world, branch);
    // The standing rule is a trading-hours service: before the branch opens
    // it neither orders cash nor charges a transit fee, so a new game never
    // pays for shipments on day one. Manual shipments the player scheduled
    // themselves still execute above. And in auto the rule stays quiet while
    // there is no safe: the player never asked for any of it, and the panel
    // says why nothing is happening. A manual band keeps its feedback — the
    // no-safe order event is the only thing telling that player why their
    // rule does nothing.
    const autoWithoutSafe = branch.cashPolicy.auto && getBranchVaultCashCapacity(branch) === 0;
    if (branch.cashPolicy.enabled && !manualShipmentDue && branch.opened && !autoWithoutSafe) {
      events.push(...applyCashPolicy(world, branch));
    }
  }
  return events;
}

/** The weekly auto re-read, run in the 08:00 cash cycle before the rule so
 * the new band applies that same morning. While the band is in auto it is
 * recomputed from the branch's busy-day withdrawals; while notices are in
 * auto the threshold is re-read from the 90th-percentile balance. The two
 * are independent. The band can come down as well as go up when a big day
 * rolls out of the seven-day window. A capacity-zero branch (no safe) is
 * skipped entirely - auto does nothing there and the panel says why. One
 * event per actual band change; a quiet week emits nothing, and notices
 * never emit. Unopened branches are skipped: their day will come. */
export function applyAutoCashMaintenance(world: World, branch: Branch): SimEvent[] {
  const events: SimEvent[] = [];
  const day = worldTimeAtTick(world.tick).day;
  if (day % 7 !== 1) return events;
  if (!branch.opened) return events;
  if (branch.cashPolicy.enabled && branch.cashPolicy.auto) {
    if (getBranchVaultCashCapacity(branch) > 0) {
      const band = autoCashBandPence(branch);
      if (
        band.minVaultPence !== branch.cashPolicy.minVaultPence ||
        band.maxVaultPence !== branch.cashPolicy.maxVaultPence
      ) {
        branch.cashPolicy.minVaultPence = band.minVaultPence;
        branch.cashPolicy.maxVaultPence = band.maxVaultPence;
        events.push({
          type: 'cash.policy-auto-band',
          tick: world.tick,
          branchId: branch.id,
          minVaultPence: band.minVaultPence,
          maxVaultPence: band.maxVaultPence,
          busiestDayPence: busyDayWithdrawalsPence(branch),
        });
      }
    }
  }
  if (branch.noticeThreshold.enabled && branch.noticeThreshold.auto) {
    branch.noticeThreshold.thresholdPence = suggestedNoticeThresholdPence(world);
  }
  return events;
}
