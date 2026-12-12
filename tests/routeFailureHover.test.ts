import { describe, expect, it } from 'vitest';

import { customerHoverText } from '../packages/game/src/previewText';
import { toMoney, type Customer } from '@reserve/sim';

function strandedApplicant(): Pick<
  Customer,
  | 'status'
  | 'waitedTicks'
  | 'transactionType'
  | 'transactionAmount'
  | 'visitType'
  | 'product'
  | 'person'
> {
  return {
    status: 'walking-in',
    waitedTicks: 0,
    transactionType: 'open',
    transactionAmount: toMoney(0),
    visitType: 'loan',
    product: 'savings',
    person: { name: 'Test Person', personality: 'ordinary' , livelihood: 'trades-and-works' },
  };
}

describe('route-failure hover surfacing', () => {
  it('says when a walking-in customer cannot find a route', () => {
    const text = customerHoverText(strandedApplicant(), undefined, true);
    expect(text).toContain('walking in — cannot find a route');
    expect(text).toContain('Applying for a loan');
  });

  it('stays silent when the route is fine or the customer is leaving', () => {
    expect(customerHoverText(strandedApplicant(), undefined, false)).not.toContain(
      'cannot find a route',
    );
    const leaving = { ...strandedApplicant(), status: 'leaving' as const };
    expect(customerHoverText(leaving, undefined, true)).not.toContain('cannot find a route');
  });
});
