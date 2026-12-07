import { describe, expect, it } from 'vitest';

import {
  cashPolicyHintText,
  cashPolicyInputError,
  cashPolicyInputsDirty,
  cashPolicyMidpointPence,
  cashPolicyStatusText,
  cashPolicyToggleOn,
  idleVaultCashDailyCostPence,
  STANDING_CASH_RULE_TOOLTIP,
} from '../packages/game/src/bankPanelModel';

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

describe('cashPolicyMidpointPence', () => {
  it('is the floor of the band midpoint, including odd pence', () => {
    expect(cashPolicyMidpointPence(0, 10_000_000)).toBe(5_000_000);
    expect(cashPolicyMidpointPence(1, 10_000_000)).toBe(5_000_000);
    expect(cashPolicyMidpointPence(0, 999_999)).toBe(499_999);
  });

  it('equals the band edge when minimum equals maximum', () => {
    expect(cashPolicyMidpointPence(400_000, 400_000)).toBe(400_000);
  });
});

describe('cashPolicyHintText', () => {
  it('formats capacity and midpoint with thousands separators', () => {
    expect(cashPolicyHintText(0, 10_000_000, 10_000_000)).toBe(
      'Vault holds up to £100,000. After a shipment the vault lands on £50,000.',
    );
  });

  it('tracks the midpoint as the inputs change', () => {
    expect(cashPolicyHintText(200_000, 800_000, 10_000_000)).toBe(
      'Vault holds up to £100,000. After a shipment the vault lands on £5,000.',
    );
    expect(cashPolicyHintText(400_000, 400_000, 10_000_000)).toContain('lands on £4,000.');
  });
});

describe('cashPolicyStatusText', () => {
  it('reads off when disabled regardless of the band', () => {
    expect(cashPolicyStatusText(false, 0, 10_000_000)).toBe('Rule is off.');
  });

  it('states the band when enabled', () => {
    expect(cashPolicyStatusText(true, 0, 10_000_000)).toBe(
      'On. Keeps the vault between £0 and £100,000.',
    );
  });
});

describe('cashPolicyInputError', () => {
  it('rejects non-numeric input, min above max, and max above capacity when enabling', () => {
    expect(cashPolicyInputError('abc', '100', 10_000_000, true)).toBe(
      'Enter whole numbers of pounds.',
    );
    expect(cashPolicyInputError('200', '100', 10_000_000, true)).toBe(
      'Minimum must not be above the maximum.',
    );
    expect(cashPolicyInputError('0', '200000', 10_000_000, true)).toBe(
      'Maximum is above the vault capacity of £100,000.',
    );
  });

  it('ignores capacity while the rule is off and accepts valid input', () => {
    expect(cashPolicyInputError('0', '200000', 10_000_000, false)).toBeNull();
    expect(cashPolicyInputError('0', '100000', 10_000_000, true)).toBeNull();
  });
});

describe('cashPolicyInputsDirty', () => {
  it('is dirty only when valid and changed from the stored band', () => {
    expect(cashPolicyInputsDirty('0', '100000', 0, 10_000_000)).toBe(false);
    expect(cashPolicyInputsDirty('0', '90000', 0, 10_000_000)).toBe(true);
    expect(cashPolicyInputsDirty('1000', '100000', 0, 10_000_000)).toBe(true);
    expect(cashPolicyInputsDirty('abc', '100000', 0, 10_000_000)).toBe(false);
  });
});

describe('cashPolicyToggleOn', () => {
  it('follows the snapshot policy, not local form state', () => {
    expect(cashPolicyToggleOn(true)).toBe(true);
    expect(cashPolicyToggleOn(false)).toBe(false);
  });
});

describe('STANDING_CASH_RULE_TOOLTIP', () => {
  it('contains the key facts', () => {
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('08:00');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('midpoint');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('£30');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('yours goes first');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('reserves below your lending minimum');
  });
});
