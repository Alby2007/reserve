import {
  breakageNoun,
  formatMoney,
  type Customer,
  type Money,
  type MoodBand,
  type WorkstationBreakage,
} from '@reserve/sim';

type CustomerHoverDetails = Pick<
  Customer,
  | 'status'
  | 'waitedTicks'
  | 'transactionType'
  | 'transactionAmount'
  | 'visitType'
  | 'product'
  | 'person'
>;

export function customerPurposeText(customer: CustomerHoverDetails): string {
  if (customer.visitType === 'loan') return 'Applying for a loan';
  const product = customer.product === 'current' ? 'current account' : 'savings account';
  if (customer.visitType === 'joiner') return `Joining from Castlegate for a ${product}`;
  if (customer.visitType === 'leaver') return `Moving to Castlegate from a ${product}`;
  const amount = formatMoney(customer.transactionAmount);
  if (customer.visitType === 'cash-draw') return `Taking out ${amount} cash for the week`;
  if (customer.visitType === 'cash-payin') return `Paying in ${amount} of cash wages`;
  if (customer.visitType === 'savings-withdrawal') return `Withdrawing ${amount} from savings`;
  if (customer.transactionType === 'open') return `Opening a ${product} with ${amount}`;
  if (customer.transactionType === 'deposit') return `Paying ${amount} into a ${product}`;
  if (customer.transactionType === 'withdraw') return `Withdrawing ${amount} from a ${product}`;
  return `Closing a ${product} and withdrawing ${amount}`;
}

/**
 * Customer hover text: name and personality, mood for account holders, then
 * state and purpose. `routeFailed` is the live-layout verdict — the customer
 * has recorded a routing failure at the branch's current layout revision —
 * surfacing a stranded person honestly rather than leaving them unexplained.
 */
export function customerHoverText(
  customer: CustomerHoverDetails,
  mood?: MoodBand,
  routeFailed = false,
): string {
  const identity =
    customer.visitType === 'joiner'
      ? `${customer.person.name} — ${customer.person.personality} — New customer`
      : `${customer.person.name} — ${customer.person.personality}`;
  const moodText = mood === undefined ? '' : ` — ${mood}`;
  let status: string;
  if (customer.status === 'walking-in') status = 'walking in';
  else if (customer.status === 'being-served') status = 'being served';
  else if (customer.status === 'leaving') status = 'leaving';
  else status = `queuing ${customer.waitedTicks} min`;
  if (routeFailed && customer.status !== 'leaving') status += ' — cannot find a route';
  return `${identity}${moodText}\n${status}\n${customerPurposeText(customer)}`;
}

/** Combines person hover information with the build cost, refund or rejection preview. */
export function combinePersonAndCommandPreview(
  personText: string | undefined,
  commandText: string,
): string {
  return personText === undefined ? commandText : `${personText}\n${commandText}`;
}

/**
 * Teller counter hover text: the usability verdict, then the desk's cash
 * position against its capacity — information, not a validity signal, so the
 * cash line appends regardless of whether the counter currently works. A
 * counter whose ledger account was never posted reads zero, which is the
 * honest answer for fresh counters and pre-logistics saves alike.
 */
export function counterHoverText(
  status: { usable: boolean; reasons: readonly string[] },
  cashPence: Money,
  capacityPence: Money,
): string {
  const verdict = status.usable
    ? 'Counter — works as a teller counter'
    : `Counter — not a teller counter: ${status.reasons.join('; ')}`;
  return `${verdict}\nCash ${formatMoney(cashPence)} / ${formatMoney(capacityPence)}`;
}

/**
 * The cursor warning for a command that would stop a working counter or loan
 * desk: noun and count, then the reason. The reason is the last of the status
 * function's list — the most specific, actionable one; structural entries like
 * "banking hall is not valid" lead the list when they cascade, but they only
 * surface here when they are the sole explanation.
 */
export function breakageWarningText(breakages: readonly WorkstationBreakage[]): string {
  const first = breakages[0];
  if (first === undefined) return '';
  const reason = first.reasons[first.reasons.length - 1] ?? 'not reachable';
  const noun = breakageNoun(breakages);
  if (breakages.length === 1) return `Stops a ${noun} working: ${reason}`;
  return `Stops ${breakages.length} ${noun} working: ${reason}`;
}
