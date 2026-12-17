import { describe, expect, it } from 'vitest';

import { parsePeoplePicks } from '../packages/game/src/peopleArt';
import {
  cosmeticPeopleLookIndex,
  customerLookSelection,
  dressesSmart,
  isEverydaySmart,
  stablePeopleLookIndex,
} from '../packages/game/src/peopleVisuals';

// Every coordinate in these fixtures is invented for validation testing; none
// is copied from the owner's local picks file.
const SPLIT_PICKS = JSON.stringify({
  sheet: 'invented-sheet.png',
  cellPx: 64,
  frames: 4,
  roles: {
    teller: [[3, 5]],
    'loan-officer': [[7, 9]],
    customer: [
      [11, 13],
      [15, 17],
    ],
    'customer-everyday': [
      [0, 0],
      [4, 0],
      [8, 0],
    ],
    'customer-smart': [
      [12, 0],
      [16, 0],
    ],
  },
});

const LEGACY_PICKS = JSON.stringify({
  sheet: 'invented-sheet.png',
  cellPx: 64,
  frames: 4,
  roles: {
    teller: [[3, 5]],
    'loan-officer': [[7, 9]],
    customer: [
      [11, 13],
      [15, 17],
    ],
  },
});

const COUNTS = { everyday: 13, smart: 6, legacy: 33 };

describe('split customer pick parsing', () => {
  it('parses and validates the customer-everyday and customer-smart roles', () => {
    const parsed = parsePeoplePicks(SPLIT_PICKS);
    expect(parsed?.roles['customer-everyday']).toEqual([
      [0, 0],
      [4, 0],
      [8, 0],
    ]);
    expect(parsed?.roles['customer-smart']).toEqual([
      [12, 0],
      [16, 0],
    ]);
    expect(parsed?.roles.customer).toHaveLength(2);
  });

  it('bounds-checks the new roles exactly like the existing ones', () => {
    const parsed = parsePeoplePicks(
      JSON.stringify({
        sheet: 'invented-sheet.png',
        cellPx: 64,
        frames: 4,
        roles: {
          'customer-everyday': [
            [28, 0],
            [29, 0],
          ],
          'customer-smart': [[0, 32]],
        },
      }),
    );
    expect(parsed?.roles['customer-everyday']).toEqual([[28, 0]]);
    expect(parsed?.roles['customer-smart']).toEqual([]);
  });

  it('treats the split roles as empty for an old file with only the legacy list', () => {
    const parsed = parsePeoplePicks(LEGACY_PICKS);
    expect(parsed?.roles.customer).toHaveLength(2);
    expect(parsed?.roles['customer-everyday']).toEqual([]);
    expect(parsed?.roles['customer-smart']).toEqual([]);
  });
});

describe('customer dress rule ratios', () => {
  const NAMES = Array.from({ length: 20_000 }, (_, index) => `Generated Person ${index}`);

  it('dresses about 1 in 11 everyday visitors smart, within one point', () => {
    const smart = NAMES.filter((name) => dressesSmart(name, 'joiner')).length / NAMES.length;
    expect(smart).toBeGreaterThan(0.081);
    expect(smart).toBeLessThan(0.101);
  });

  it('dresses about 2 in 3 loan applicants smart, within two points', () => {
    const smart = NAMES.filter((name) => dressesSmart(name, 'loan')).length / NAMES.length;
    expect(smart).toBeGreaterThan(0.647);
    expect(smart).toBeLessThan(0.687);
  });
});

describe('customer look stability and dress rule', () => {
  it('gives the same person the same look across visits even though visit ids differ', () => {
    const first = customerLookSelection('Alice Example', 'joiner', 'customer-101', COUNTS);
    const second = customerLookSelection('Alice Example', 'joiner', 'customer-458', COUNTS);
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
  });

  it('keeps the same everyday look across every non-loan visit type', () => {
    const name = 'Generated Person 1'; // not an everyday-smart person
    expect(isEverydaySmart(name)).toBe(false);
    const joiner = customerLookSelection(name, 'joiner', 'customer-1', COUNTS);
    const leaver = customerLookSelection(name, 'leaver', 'customer-2', COUNTS);
    const holder = customerLookSelection(name, 'cash-draw', 'customer-3', COUNTS);
    const collection = customerLookSelection(name, 'collection', 'customer-4', COUNTS);
    expect(joiner?.role).toBe('customer-everyday');
    expect(leaver).toEqual(joiner);
    expect(holder).toEqual(joiner);
    expect(collection).toEqual(joiner);
  });

  it('keeps the same smart look on every loan visit', () => {
    const name = 'Generated Person 0'; // dresses smart for loans without being everyday-smart
    expect(isEverydaySmart(name)).toBe(false);
    expect(dressesSmart(name, 'loan')).toBe(true);
    const first = customerLookSelection(name, 'loan', 'customer-7', COUNTS);
    const second = customerLookSelection(name, 'loan', 'customer-999', COUNTS);
    expect(first?.role).toBe('customer-smart');
    expect(second).toEqual(first);
  });

  it('always dresses everyday-smart people smart on loan visits too', () => {
    const everydaySmartNames = Array.from(
      { length: 200 },
      (_, index) => `Generated Person ${index}`,
    ).filter((name) => isEverydaySmart(name));
    expect(everydaySmartNames.length).toBeGreaterThan(0);
    for (const name of everydaySmartNames) {
      expect(dressesSmart(name, 'loan')).toBe(true);
      expect(customerLookSelection(name, 'loan', 'customer-1', COUNTS)?.role).toBe(
        'customer-smart',
      );
    }
  });

  it('never dresses a customer smart twice differently: look index is stable within each list', () => {
    const name = 'Generated Person 5';
    const casual = customerLookSelection(name, 'joiner', 'customer-1', COUNTS);
    const smartLook = customerLookSelection(name, 'loan', 'customer-1', COUNTS);
    if (casual?.role === 'customer-everyday') {
      expect(casual.index).toBeLessThan(COUNTS.everyday);
    }
    if (smartLook?.role === 'customer-smart') {
      expect(smartLook.index).toBeLessThan(COUNTS.smart);
    }
  });
});

describe('customer look list fallback', () => {
  it('uses the smart list for everyone when the everyday list is empty', () => {
    const counts = { everyday: 0, smart: 4, legacy: 33 };
    for (const visitType of ['joiner', 'loan', 'collection'] as const) {
      const selection = customerLookSelection('Alice Example', visitType, 'customer-1', counts);
      expect(selection?.role).toBe('customer-smart');
      expect(selection?.index).toBeLessThan(4);
    }
  });

  it('uses the everyday list for everyone when the smart list is empty', () => {
    const counts = { everyday: 5, smart: 0, legacy: 33 };
    for (const visitType of ['joiner', 'loan', 'collection'] as const) {
      const selection = customerLookSelection('Alice Example', visitType, 'customer-1', counts);
      expect(selection?.role).toBe('customer-everyday');
      expect(selection?.index).toBeLessThan(5);
    }
  });

  it('falls back to the legacy id-hash behaviour exactly when both split lists are empty', () => {
    const counts = { everyday: 0, smart: 0, legacy: 33 };
    for (const id of ['customer-1', 'customer-17', 'customer-458']) {
      const selection = customerLookSelection('Alice Example', 'joiner', id, counts);
      expect(selection).toEqual({ role: 'customer', index: stablePeopleLookIndex(id, 33) });
    }
    // The historic per-visit instability of the legacy path is preserved exactly.
    const legacyEmpty = customerLookSelection('Alice Example', 'joiner', 'customer-1', {
      everyday: 0,
      smart: 0,
      legacy: 0,
    });
    expect(legacyEmpty).toBeNull();
  });
});

describe('staff looks unchanged', () => {
  it('keeps staff on the sim-owned cosmetic look modulo the role pick count', () => {
    // Teller role has 4 picks and loan-officer 5 in the owner's file; these
    // pins are the pre-split selection arithmetic, unchanged by this feature.
    expect(cosmeticPeopleLookIndex(0, 4)).toBe(0);
    expect(cosmeticPeopleLookIndex(3, 4)).toBe(3);
    expect(cosmeticPeopleLookIndex(4, 4)).toBe(0);
    expect(cosmeticPeopleLookIndex(7, 4)).toBe(3);
    expect(cosmeticPeopleLookIndex(2, 5)).toBe(2);
    expect(cosmeticPeopleLookIndex(9, 5)).toBe(4);
    expect(cosmeticPeopleLookIndex(12, 5)).toBe(2);
  });
});
