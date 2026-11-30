import { describe, expect, it } from 'vitest';

import { bankingWarnings, clearAccountLimit } from '../packages/game/src/bankingPanel';
import { isEditableKeyTarget } from '../packages/game/src/keyboardTargets';
import { measuredPanelBottom, panelAfterToggle } from '../packages/game/src/panelLayout';
import { roomPanelSide } from '../packages/game/src/roomPanelModel';

describe('M4b input shortcuts', () => {
  it('ignores keys typed into editable controls', () => {
    expect(isEditableKeyTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableKeyTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
  });

  it('still handles keys from non-editable targets', () => {
    expect(isEditableKeyTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyTarget({ tagName: 'CANVAS' } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyTarget(null)).toBe(false);
  });
});

describe('M4b panel layout', () => {
  it('keeps only one of Staff, Today and Bank open at a time', () => {
    expect(panelAfterToggle(null, 'staff')).toBe('staff');
    expect(panelAfterToggle('staff', 'today')).toBe('today');
    expect(panelAfterToggle('today', 'bank')).toBe('bank');
    expect(panelAfterToggle('bank', 'bank')).toBeNull();
  });

  it('ends panels above the toolbar using its measured height', () => {
    expect(measuredPanelBottom(84)).toBe('92px');
    expect(measuredPanelBottom(40)).toBe('48px');
  });

  it('forces the room panel to the left while a HUD panel is open', () => {
    expect(roomPanelSide(100, 1000, 264, true)).toBe('left');
    expect(roomPanelSide(100, 1000, 264)).toBe('right');
  });
});

describe('M4b banking panel fixes', () => {
  const base = {
    withdrawalsRefusedToday: 0,
    hasUsableVault: true,
    accountsOpen: 100,
  };

  it('says to add another filing cabinet when all are full', () => {
    const warnings = bankingWarnings({
      ...base,
      savingsAccountMaximum: 100,
      filingCabinetCapacity: 100,
    });
    expect(warnings).toContain(
      'No room for new accounts: all filing cabinets are full; add another in a valid office.',
    );
  });

  it('says a filing cabinet is needed only when there is no capacity at all', () => {
    const warnings = bankingWarnings({
      ...base,
      accountsOpen: 0,
      savingsAccountMaximum: 0,
      filingCabinetCapacity: 0,
    });
    expect(warnings).toContain(
      'No room for new accounts: needs a filing cabinet in a valid office.',
    );
  });

  it('clears the account limit box when No limit is chosen', () => {
    const calls: Array<number | null> = [];
    const inputs: string[] = [];
    clearAccountLimit({ setSavingsAccountLimit: (limit) => calls.push(limit) }, (value) =>
      inputs.push(value),
    );
    expect(calls).toEqual([null]);
    expect(inputs).toEqual(['']);
  });
});
