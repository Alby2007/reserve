import { describe, expect, it } from 'vitest';

import { idleVaultCashDailyCostPence } from '../packages/game/src/bankPanelModel';

describe('idleVaultCashDailyCostPence', () => {
  it('prices idle vault cash at the forgone reserve rate', () => {
    // £100,000 parked in the vault forgoes 2% a year over 28 days: ~7,143 pence.
    expect(idleVaultCashDailyCostPence(10_000_000)).toBe(7143);
  });

  it('is zero for an empty vault and rounds to whole pence', () => {
    expect(idleVaultCashDailyCostPence(0)).toBe(0);
    // £50 → 5,000 pence × 2% / 28 ≈ 3.57 pence per day.
    expect(idleVaultCashDailyCostPence(5_000)).toBe(4);
  });
});
