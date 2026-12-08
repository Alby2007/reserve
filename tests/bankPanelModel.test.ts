import { describe, expect, it } from 'vitest';

import {
  cashPolicyApplyEnabled,
  cashPolicyFormDiffers,
  cashPolicyFormStatus,
  idleVaultCashDailyCostPence,
  shouldSyncCashPolicyForm,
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

// Vault capacity £100,000 throughout; stored band min £0, max £100,000.
const CAPACITY = 10_000_000;

describe('cashPolicyFormStatus', () => {
  it('reads off when the rule is off in the sim and the form is unchanged', () => {
    expect(cashPolicyFormStatus(false, '0', '100000', false, 0, CAPACITY, CAPACITY)).toEqual({
      kind: 'off',
      text: 'Rule is off.',
    });
  });

  it('states the sim band when the rule is on and the form is unchanged', () => {
    expect(
      cashPolicyFormStatus(true, '10000', '80000', true, 1_000_000, 8_000_000, CAPACITY),
    ).toEqual({ kind: 'on', text: 'On. Keeps the vault between £10,000 and £80,000.' });
  });

  it('says not applied when the form differs from the sim, in either direction', () => {
    expect(cashPolicyFormStatus(true, '0', '100000', false, 0, CAPACITY, CAPACITY).kind).toBe(
      'not-applied',
    );
    expect(cashPolicyFormStatus(false, '0', '90000', false, 0, CAPACITY, CAPACITY).kind).toBe(
      'not-applied',
    );
  });

  it('surfaces invalid input as an error message', () => {
    const status = cashPolicyFormStatus(false, 'abc', '100000', false, 0, CAPACITY, CAPACITY);
    expect(status).toEqual({ kind: 'error', message: 'Enter whole numbers of pounds.' });
    const inverted = cashPolicyFormStatus(false, '90000', '10000', false, 0, CAPACITY, CAPACITY);
    expect(inverted).toEqual({ kind: 'error', message: 'Minimum must not be above the maximum.' });
  });
});

describe('cashPolicyApplyEnabled', () => {
  it('is enabled only when the inputs are valid and differ from the sim', () => {
    // Unchanged form: disabled.
    expect(cashPolicyApplyEnabled(false, '0', '100000', false, 0, CAPACITY, CAPACITY)).toBe(false);
    // Valid change: enabled.
    expect(cashPolicyApplyEnabled(true, '0', '100000', false, 0, CAPACITY, CAPACITY)).toBe(true);
    expect(cashPolicyApplyEnabled(false, '0', '90000', false, 0, CAPACITY, CAPACITY)).toBe(true);
    // Invalid input: disabled even though it differs.
    expect(cashPolicyApplyEnabled(false, 'abc', '100000', false, 0, CAPACITY, CAPACITY)).toBe(
      false,
    );
    expect(cashPolicyApplyEnabled(false, '90000', '10000', false, 0, CAPACITY, CAPACITY)).toBe(
      false,
    );
    // Enabling above capacity: disabled.
    expect(cashPolicyApplyEnabled(true, '0', '200000', false, 0, CAPACITY, CAPACITY)).toBe(false);
  });
});

describe('shouldSyncCashPolicyForm', () => {
  it('re-syncs when clean and keeps unapplied edits on a plain refresh', () => {
    expect(shouldSyncCashPolicyForm(false, false)).toBe(true);
    expect(shouldSyncCashPolicyForm(false, true)).toBe(false);
  });

  it('always re-syncs when the stored policy itself changed', () => {
    expect(shouldSyncCashPolicyForm(true, false)).toBe(true);
    expect(shouldSyncCashPolicyForm(true, true)).toBe(true);
  });
});

describe('cashPolicyFormDiffers', () => {
  it('compares the form against the effective band, treating invalid input as dirty', () => {
    expect(cashPolicyFormDiffers(false, '0', '100000', false, 0, CAPACITY)).toBe(false);
    expect(cashPolicyFormDiffers(true, '0', '100000', false, 0, CAPACITY)).toBe(true);
    expect(cashPolicyFormDiffers(false, '', '100000', false, 0, CAPACITY)).toBe(true);
  });
});

describe('STANDING_CASH_RULE_TOOLTIP', () => {
  it('contains the key facts', () => {
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('08:00');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('above the maximum');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('below the minimum');
    expect(STANDING_CASH_RULE_TOOLTIP).toContain('£30');
  });
});
