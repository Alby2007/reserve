import { describe, expect, it } from 'vitest';
import { cashPolicyEventMessage } from '../packages/game/src/cashPolicyMessage';

const baseOrder = {
  type: 'cash.policy-order' as const,
  tick: 0,
  branchId: 'branch-1',
  requestedPence: 2050000,
  orderedPence: 1000000,
  shortfallPence: 1050000,
  targetPence: 3050000,
  guardAddedPence: 0,
  drawerRefillPence: 1650000,
};

describe('standing cash rule messages', () => {
  it('keeps the reserves-short wording', () => {
    expect(cashPolicyEventMessage({ ...baseOrder, shortfallReason: 'reserves' })).toBe(
      'Standing cash rule: reserves could only cover £10,000.00 of the £20,500.00 needed. Vault target is £14,000.00 after drawers take £16,500.00.',
    );
  });

  it('says when vault space is the limit', () => {
    expect(cashPolicyEventMessage({ ...baseOrder, shortfallReason: 'vault-space' })).toContain(
      "the vault can't hold that much",
    );
  });

  it('says when there is no safe', () => {
    expect(
      cashPolicyEventMessage({ ...baseOrder, orderedPence: 0, shortfallReason: 'no-safe' }),
    ).toContain('there is no safe');
  });

  it('states the after-drawer-fill target on a complete order', () => {
    expect(
      cashPolicyEventMessage({
        ...baseOrder,
        orderedPence: 2050000,
        shortfallPence: 0,
        shortfallReason: null,
      }),
    ).toBe(
      'Standing cash rule: ordered £20,500.00. Vault target is £14,000.00 after drawers take £16,500.00.',
    );
  });
});
