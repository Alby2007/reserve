import { formatMoney, toMoney, type SimEvent } from '@reserve/sim';

type CashPolicyEvent = Extract<SimEvent, { type: 'cash.policy-collect' | 'cash.policy-order' }>;

type CashPolicyAutoBandEvent = Extract<SimEvent, { type: 'cash.policy-auto-band' }>;

/** The once-per-change log line when the weekly auto check moves the band.
 * Quiet weeks emit no event, so no message ever repeats itself. */
export function cashPolicyAutoBandMessage(event: CashPolicyAutoBandEvent): string {
  return `Standing cash rule: band moved to ${formatMoney(event.minVaultPence)} to ${formatMoney(event.maxVaultPence)} (busiest day ${formatMoney(event.busiestDayPence)}).`;
}

function targetText(event: CashPolicyEvent): string {
  const targetAfterDrawers = toMoney(event.targetPence - event.drawerRefillPence);
  if (event.drawerRefillPence > 0) {
    return `Vault target is ${formatMoney(targetAfterDrawers)} after drawers take ${formatMoney(event.drawerRefillPence)}.`;
  }
  return `Vault target is ${formatMoney(targetAfterDrawers)}.`;
}

export function cashPolicyEventMessage(event: CashPolicyEvent): string {
  if (event.type === 'cash.policy-collect') {
    return `Standing cash rule: collected ${formatMoney(event.amountPence)} to reserves. ${targetText(event)}`;
  }
  const target = targetText(event);
  if (event.shortfallPence <= 0) {
    return `Standing cash rule: ordered ${formatMoney(event.orderedPence)}. ${target}`;
  }
  if (event.shortfallReason === 'vault-space') {
    return `Standing cash rule: the vault can't hold that much. Ordered ${formatMoney(event.orderedPence)} of the ${formatMoney(event.requestedPence)} needed. ${target}`;
  }
  if (event.shortfallReason === 'no-safe') {
    return `Standing cash rule: there is no safe. Ordered ${formatMoney(event.orderedPence)} of the ${formatMoney(event.requestedPence)} needed. ${target}`;
  }
  return `Standing cash rule: reserves could only cover ${formatMoney(event.orderedPence)} of the ${formatMoney(event.requestedPence)} needed. ${target}`;
}
