import { formatMoney, type Customer } from '@reserve/sim';

type CustomerHoverDetails = Pick<
  Customer,
  'status' | 'waitedTicks' | 'transactionType' | 'transactionAmount' | 'visitType' | 'product'
>;

export function customerPurposeText(customer: CustomerHoverDetails): string {
  if (customer.visitType === 'loan') return 'Applying for a loan';
  const product = customer.product === 'current' ? 'current account' : 'savings account';
  if (customer.visitType === 'joiner') return `Joining from Castlegate for a ${product}`;
  if (customer.visitType === 'leaver') return `Moving to Castlegate from a ${product}`;
  const amount = formatMoney(customer.transactionAmount);
  if (customer.transactionType === 'open') return `Opening a ${product} with ${amount}`;
  if (customer.transactionType === 'deposit') return `Paying ${amount} into a ${product}`;
  if (customer.transactionType === 'withdraw') return `Withdrawing ${amount} from a ${product}`;
  return `Closing a ${product} and withdrawing ${amount}`;
}

/** Customer hover text: their current state, what they came to do, and the amount. */
export function customerHoverText(customer: CustomerHoverDetails): string {
  let status: string;
  if (customer.status === 'walking-in') status = 'Customer — walking in';
  else if (customer.status === 'being-served') status = 'Customer — being served';
  else if (customer.status === 'leaving') status = 'Customer — leaving';
  else status = `Customer — queuing ${customer.waitedTicks} min`;
  return `${status}\n${customerPurposeText(customer)}`;
}

/** Combines person hover information with the build cost, refund or rejection preview. */
export function combinePersonAndCommandPreview(
  personText: string | undefined,
  commandText: string,
): string {
  return personText === undefined ? commandText : `${personText}\n${commandText}`;
}
