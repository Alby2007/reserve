import { describe, expect, it } from 'vitest';

import { toMoney } from '@reserve/sim';
import {
  clampedHoverCardLeft,
  daysLeftUrgent,
  personInitials,
  reconcileStaffCandidateSelection,
  selectionToggles,
  staffArrivalText,
  staffPortraitSpriteArea,
  staffStatBars,
  STAFF_RARITY_COLOURS,
  STAFF_RARITY_LABELS,
  type StaffMenuPool,
} from '../packages/game/src/staffMenuModel';

function poolWithCandidate(id = 'candidate-1'): StaffMenuPool {
  return {
    teller: [
      {
        slotIndex: 0,
        candidate: {
          id,
          name: 'Alex',
          role: 'teller',
          look: 3,
          rarity: 'skilled',
          ratings: { speed: 70, friendliness: 60 },
          dailyWagePence: toMoney(9000),
          daysUntilLeave: 5,
        },
        daysUntilRefill: null,
      },
      { slotIndex: 1, candidate: null, daysUntilRefill: 2 },
      { slotIndex: 2, candidate: null, daysUntilRefill: null },
    ],
    'loan-officer': [],
  };
}

describe('staff menu view model', () => {
  it('capitalises rarities and uses the decided plain UI colours', () => {
    expect(STAFF_RARITY_LABELS).toEqual({
      common: 'Common',
      skilled: 'Skilled',
      rare: 'Rare',
      legendary: 'Legendary',
    });
    expect(STAFF_RARITY_COLOURS.common).toBe('#8a9199');
    expect(STAFF_RARITY_COLOURS.skilled).toBe('#32a852');
    expect(STAFF_RARITY_COLOURS.rare).toBe('#3b82f6');
    expect(STAFF_RARITY_COLOURS.legendary).toBe('#d9a91f');
  });

  it('provides ordered labelled stat bars with the exact plain-language descriptions', () => {
    expect(staffStatBars('loan-officer', { accuracy: 80, speed: 55 })).toEqual([
      {
        key: 'accuracy',
        label: 'Accuracy',
        value: 80,
        description: 'How often their read of an applicant matches the truth.',
      },
      {
        key: 'speed',
        label: 'Speed',
        value: 55,
        description: 'How quickly they finish interviews.',
      },
    ]);
    expect(staffStatBars('teller', { speed: 61, friendliness: 72 })).toEqual([
      {
        key: 'speed',
        label: 'Speed',
        value: 61,
        description: 'How quickly they serve customers.',
      },
      {
        key: 'friendliness',
        label: 'Friendliness',
        value: 72,
        description:
          'Customers queuing wait longer before giving up when friendly tellers are on shift.',
      },
    ]);
  });

  it('keeps a live exact-slot selection and clears it after hire, pass, expiry or departure', () => {
    const selection = { role: 'teller' as const, slotIndex: 0, candidateId: 'candidate-1' };
    expect(reconcileStaffCandidateSelection(selection, poolWithCandidate())).toEqual(selection);
    for (const changed of [
      poolWithCandidate('candidate-2'),
      {
        ...poolWithCandidate(),
        teller: [{ slotIndex: 0, candidate: null, daysUntilRefill: 2 }],
      },
    ] as StaffMenuPool[]) {
      expect(reconcileStaffCandidateSelection(selection, changed)).toBeNull();
    }
    expect(
      reconcileStaffCandidateSelection({ ...selection, slotIndex: 1 }, poolWithCandidate()),
    ).toBeNull();
  });

  it('toggles the same portrait off and selects a different portrait on', () => {
    const first = { role: 'teller' as const, slotIndex: 0, candidateId: 'candidate-1' };
    expect(selectionToggles(first, first)).toBeNull();
    const second = { role: 'teller' as const, slotIndex: 1, candidateId: 'candidate-2' };
    expect(selectionToggles(first, second)).toEqual(second);
    expect(selectionToggles(null, second)).toEqual(second);
  });

  it('uses one uniform centred inset for large and small portrait boxes', () => {
    expect(staffPortraitSpriteArea(76)).toEqual({ insetPx: 4.56, contentPx: 66.88 });
    expect(staffPortraitSpriteArea(36)).toEqual({ insetPx: 2.16, contentPx: 31.68 });
    expect(staffPortraitSpriteArea(76).contentPx / 76).toBeCloseTo(0.88);
    expect(staffPortraitSpriteArea(36).contentPx / 36).toBeCloseTo(0.88);
  });

  it('uses the singular for a one-day staff candidate refill', () => {
    expect(staffArrivalText(0)).toBe('Arriving in 0 days');
    expect(staffArrivalText(1)).toBe('Arriving in 1 day');
    expect(staffArrivalText(2)).toBe('Arriving in 2 days');
  });

  it('emphasises two or fewer days left and extracts initials for flat fallback portraits', () => {
    expect(daysLeftUrgent(3)).toBe(false);
    expect(daysLeftUrgent(2)).toBe(true);
    expect(daysLeftUrgent(0)).toBe(true);
    expect(personInitials('Alex Morgan')).toBe('AM');
    expect(personInitials('Alexandra')).toBe('A');
    expect(personInitials(' ')).toBe('?');
  });

  it('clamps hover cards inside the viewport', () => {
    expect(clampedHoverCardLeft(100, 200, 960)).toBe(100);
    expect(clampedHoverCardLeft(-20, 200, 960)).toBe(8);
    expect(clampedHoverCardLeft(800, 200, 960)).toBe(752);
  });
});
