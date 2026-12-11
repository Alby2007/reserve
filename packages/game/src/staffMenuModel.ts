import type { Money, StaffRatings, StaffRarity, StaffRole } from '@reserve/sim';

/** Pure view-model rules for the staff candidate menu. */

/** Uniform inset on each side of a staff portrait box: an 88% centred sprite area. */
export const STAFF_PORTRAIT_INSET_FRACTION = 0.06;

/** Centre every sprite cell at the same fraction of its frame, never per-sprite fitting. */
export function staffPortraitSpriteArea(boxSizePx: number): { insetPx: number; contentPx: number } {
  const insetPx = boxSizePx * STAFF_PORTRAIT_INSET_FRACTION;
  return { insetPx, contentPx: boxSizePx - insetPx * 2 };
}

export const STAFF_RARITY_LABELS: Record<StaffRarity, string> = {
  common: 'Common',
  skilled: 'Skilled',
  rare: 'Rare',
  legendary: 'Legendary',
};

export const STAFF_RARITY_COLOURS: Record<StaffRarity, string> = {
  common: '#8a9199',
  skilled: '#32a852',
  rare: '#3b82f6',
  legendary: '#d9a91f',
};

const STAT_DEFINITIONS: Record<
  StaffRole,
  readonly { key: string; label: string; description: string }[]
> = {
  'loan-officer': [
    {
      key: 'accuracy',
      label: 'Accuracy',
      description: 'How often their read of an applicant matches the truth.',
    },
    { key: 'speed', label: 'Speed', description: 'How quickly they finish interviews.' },
  ],
  teller: [
    { key: 'speed', label: 'Speed', description: 'How quickly they serve customers.' },
    {
      key: 'friendliness',
      label: 'Friendliness',
      description:
        'Customers queuing wait longer before giving up when friendly tellers are on shift.',
    },
  ],
};

export interface StaffStatBar {
  key: string;
  label: string;
  value: number;
  description: string;
}

export function staffStatBars(role: StaffRole, ratings: StaffRatings): StaffStatBar[] {
  const values = ratings as unknown as Record<string, number>;
  return STAT_DEFINITIONS[role].map((definition) => ({
    ...definition,
    value: values[definition.key] ?? 0,
  }));
}

export interface StaffMenuCandidate {
  id: string;
  name: string;
  role: StaffRole;
  look: number;
  rarity: StaffRarity;
  ratings: StaffRatings;
  dailyWagePence: Money;
  daysUntilLeave: number;
}

export interface StaffMenuSlot {
  slotIndex: number;
  candidate: StaffMenuCandidate | null;
  daysUntilRefill: number | null;
}

export type StaffMenuPool = Record<StaffRole, readonly StaffMenuSlot[]>;

export interface StaffCandidateSelection {
  role: StaffRole;
  slotIndex: number;
  candidateId: string;
}

/** Keep a selection only while the exact candidate still occupies the exact slot. */
export function reconcileStaffCandidateSelection(
  selection: StaffCandidateSelection | null,
  pool: StaffMenuPool,
): StaffCandidateSelection | null {
  if (selection === null) return null;
  const slot = pool[selection.role][selection.slotIndex];
  return slot?.candidate?.id === selection.candidateId ? selection : null;
}

export function selectionToggles(
  current: StaffCandidateSelection | null,
  next: StaffCandidateSelection,
): StaffCandidateSelection | null {
  return current?.candidateId === next.candidateId ? null : next;
}

/** Expiry emphasis starts when two or fewer whole days remain. */
export function daysLeftUrgent(daysUntilLeave: number): boolean {
  return daysUntilLeave <= 2;
}

export function staffArrivalText(daysUntilRefill: number): string {
  return `Arriving in ${daysUntilRefill} ${daysUntilRefill === 1 ? 'day' : 'days'}`;
}

export function personInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return initials.length > 0 ? initials : '?';
}

/** Clamp an absolutely positioned hover card into the viewport with a small margin. */
export function clampedHoverCardLeft(
  desiredLeft: number,
  cardWidth: number,
  viewportWidth: number,
  margin = 8,
): number {
  const maximum = Math.max(margin, viewportWidth - cardWidth - margin);
  return Math.min(Math.max(margin, desiredLeft), maximum);
}
