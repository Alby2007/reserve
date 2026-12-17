import {
  breakageNoun,
  formatCalendarDate,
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
> & {
  /** The day a collecting customer's withdrawal was booked, when known. */
  bookedDay?: number | null;
};

const FEMININE_FIRST_NAMES: ReadonlySet<string> = new Set([
  'Agnes',
  'Alice',
  'Amelia',
  'Amy',
  'Annie',
  'Beatrice',
  'Bertha',
  'Charlotte',
  'Clara',
  'Daisy',
  'Dorothy',
  'Edith',
  'Eleanor',
  'Elsie',
  'Ethel',
  'Florence',
  'Gertrude',
  'Gladys',
  'Grace',
  'Harriet',
  'Hilda',
  'Iris',
  'Jessica',
  'Katherine',
  'Lily',
  'Margaret',
  'Mary',
  'Nancy',
  'Rose',
  'Ruby',
  'Sarah',
  'Victoria',
]);

const MASCULINE_FIRST_NAMES: ReadonlySet<string> = new Set([
  'Albert',
  'Alfred',
  'Arthur',
  'Benjamin',
  'Bernard',
  'Clifford',
  'Cyril',
  'Daniel',
  'Edward',
  'Ernest',
  'Frank',
  'Frederick',
  'George',
  'Harold',
  'Henry',
  'Herbert',
  'Horace',
  'James',
  'John',
  'Joseph',
  'Leonard',
  'Michael',
  'Oliver',
  'Owen',
  'Peter',
  'Philip',
  'Samuel',
  'Stanley',
  'Thomas',
  'Walter',
  'William',
]);

/** The possessive for a person, from their first name: her, his, or their
 * for a name the register does not classify. Display only — nothing in the
 * simulation reads it. */
export function possessivePronoun(name: string): 'her' | 'his' | 'their' {
  const first = name.split(' ')[0] ?? '';
  if (FEMININE_FIRST_NAMES.has(first)) return 'her';
  if (MASCULINE_FIRST_NAMES.has(first)) return 'his';
  return 'their';
}

/** The one-line errand every visitor shows on hover: why they are here, with
 * the real amount and, for a booked collection, the booking date. */
export function customerPurposeText(customer: CustomerHoverDetails): string {
  const their = possessivePronoun(customer.person.name);
  const product = customer.product === 'current' ? 'current account' : 'savings account';
  const amount = formatMoney(customer.transactionAmount);
  switch (customer.visitType) {
    case 'loan':
      return customer.transactionAmount > 0
        ? `Applying for a ${formatWholeMoney(customer.transactionAmount)} loan`
        : 'Applying for a loan';
    case 'joiner':
      return `Opening a ${product} with ${amount}`;
    case 'leaver':
      return `Closing ${their} ${product} (${amount})`;
    case 'part-move':
      return `Moving ${amount} of ${their} savings to Castlegate`;
    case 'collection': {
      const when =
        customer.bookedDay === undefined || customer.bookedDay === null
          ? ''
          : ` booked on ${formatCalendarDate(customer.bookedDay)}`;
      return customer.transactionType === 'close'
        ? `Collecting ${their} closing balance of ${amount}${when}`
        : `Collecting ${amount}${when}`;
    }
    case 'cash-draw':
      return `Taking out ${amount} cash for the week`;
    case 'cash-payin':
      return `Paying in ${amount} of cash wages`;
    case 'saving-payin':
      return `Paying in ${amount} of savings`;
    case 'drop-in':
      return `Paying in ${amount} of cash`;
    case 'balance-check':
      return `Checking ${their} balance`;
    case 'savings-withdrawal':
      return `Withdrawing ${amount} from savings`;
  }
}

function formatWholeMoney(amount: Money): string {
  return amount % 100 === 0 ? `£${(amount / 100).toLocaleString('en-GB')}` : formatMoney(amount);
}

/**
 * Customer hover text: name and personality, mood for account holders, then
 * the errand, then state. The errand sits directly under the name so it is
 * the first thing a player reads about why someone is here. `routeFailed` is
 * the live-layout verdict — the customer has recorded a routing failure at
 * the branch's current layout revision — surfacing a stranded person
 * honestly rather than leaving them unexplained.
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
  return `${identity}${moodText}
${customerPurposeText(customer)}
${status}`;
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
