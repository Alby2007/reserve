/**
 * Pure people-rendering decisions: deterministic look selection, movement
 * facing and frame choice. Kept free of Pixi and DOM APIs so the rules are
 * directly testable in the node test environment.
 */

export type CustomerVisitType =
  | 'joiner'
  | 'leaver'
  | 'cash-draw'
  | 'cash-payin'
  | 'savings-withdrawal'
  | 'saving-payin'
  | 'drop-in'
  | 'balance-check'
  | 'loan'
  | 'collection'
  | 'part-move';

export type PersonFacing = 'north' | 'east' | 'south' | 'west';

/** Direction the source sheet's one side frame looks toward, confirmed visually in the preview. */
export const PEOPLE_SIDE_FRAME_FACES: 'left' | 'right' = 'left';

/** Stable unsigned integer hash of a person id; deterministic across runs, saves and platforms. */
export function stablePersonHash(id: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Pick one look deterministically for a person id. Returns null when the role has no looks. */
export function stablePeopleLookIndex(id: string, lookCount: number): number | null {
  if (!Number.isInteger(lookCount) || lookCount <= 0) return null;
  return stablePersonHash(id) % lookCount;
}

/** Map a stored cosmetic look integer to one available sprite pick. */
export function cosmeticPeopleLookIndex(look: number, lookCount: number): number | null {
  if (!Number.isSafeInteger(look) || look < 0 || !Number.isInteger(lookCount) || lookCount <= 0) {
    return null;
  }
  return look % lookCount;
}

/**
 * Customer dress-code ratios, kept in one place. Intended population shares:
 * CUSTOMER_ALWAYS_SMART_MODULO 11 makes about 1/11 (~9%) of people dress smart
 * every day (hash % 11 === 0); on loan visits the rest dress smart when
 * hash % 30 < 19, so loan applicants are smart in
 * 1/11 + (10/11) x (19/30) = exactly 2/3 (~67%) of cases — everyday bank
 * visitors roughly 10:1 casual, loan applicants roughly 2:1 smart.
 */
export const CUSTOMER_ALWAYS_SMART_MODULO = 11;
export const CUSTOMER_LOAN_SMART_NUMERATOR = 19;
export const CUSTOMER_LOAN_SMART_MODULO = 30;

/** Whether this person wears smart clothes even for everyday errands. */
export function isEverydaySmart(name: string): boolean {
  return stablePersonHash(name + '|dress') % CUSTOMER_ALWAYS_SMART_MODULO === 0;
}

/**
 * Whether the person dresses smart for this visit. Non-loan visits use the
 * everyday rule; loan applicants dress up for the meeting unless they are
 * already everyday-smart — the two rules use different hash keys so the loan
 * decision is not a fixed echo of the everyday one.
 */
export function dressesSmart(name: string, visitType: CustomerVisitType): boolean {
  if (visitType === 'loan') {
    return (
      isEverydaySmart(name) ||
      stablePersonHash(name + '|loan') % CUSTOMER_LOAN_SMART_MODULO < CUSTOMER_LOAN_SMART_NUMERATOR
    );
  }
  return isEverydaySmart(name);
}

export type CustomerLookRole = 'customer-everyday' | 'customer-smart' | 'customer';

export interface CustomerLookSelection {
  readonly role: CustomerLookRole;
  readonly index: number;
}

/**
 * Which sprite list a customer draws from and which entry they get. Keyed by
 * the population person's name — never the per-visit customer id — so one
 * person keeps the same everyday look on every casual visit and the same
 * smart look on every loan visit. List fallback: when neither split list has
 * entries the legacy single `customer` list is used with the historic
 * id-hash selection, byte-for-byte the pre-split behaviour; when exactly one
 * split list has entries it dresses every customer regardless of the rule.
 */
export function customerLookSelection(
  name: string,
  visitType: CustomerVisitType,
  id: string,
  counts: { everyday: number; smart: number; legacy: number },
): CustomerLookSelection | null {
  if (counts.everyday <= 0 && counts.smart <= 0) {
    const index = stablePeopleLookIndex(id, counts.legacy);
    return index === null ? null : { role: 'customer', index };
  }
  if (counts.everyday <= 0) {
    return { role: 'customer-smart', index: stablePersonHash(name + '|look') % counts.smart };
  }
  if (counts.smart <= 0) {
    return { role: 'customer-everyday', index: stablePersonHash(name + '|look') % counts.everyday };
  }
  const role: CustomerLookRole = dressesSmart(name, visitType)
    ? 'customer-smart'
    : 'customer-everyday';
  const count = role === 'customer-smart' ? counts.smart : counts.everyday;
  return { role, index: stablePersonHash(name + '|look') % count };
}

/**
 * Facing from one interpolated movement transition. Horizontal movement wins
 * for completeness, though simulation paths are cardinal; no movement keeps
 * the previous facing, as required for standing people.
 */
export function facingFromMotion(
  previous: PersonFacing,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): PersonFacing {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (dx > 0) return 'east';
  if (dx < 0) return 'west';
  if (dy > 0) return 'south';
  if (dy < 0) return 'north';
  return previous;
}

/** Direction a seated worker looks across a workstation whose front faces `facing`. */
export function oppositePersonFacing(facing: PersonFacing): PersonFacing {
  if (facing === 'north') return 'south';
  if (facing === 'south') return 'north';
  if (facing === 'east') return 'west';
  return 'east';
}

/** Multiplier on the prior tile-width fitting for whole-person sprites. */
export const PEOPLE_SPRITE_SCALE = 1.4;

export interface PeopleFrameChoice {
  /** 0 front, 1 back, 2 side. The alternate-expression front is preview-only. */
  readonly frameIndex: 0 | 1 | 2;
  /** Whether the side frame is mirrored horizontally for this facing. */
  readonly mirrored: boolean;
}

export interface PeopleSpriteLayout {
  /** Uniform texture scale; the x scale is negated separately when mirrored. */
  readonly scale: number;
  /** Tile-local sprite x position after compensation for negative-scale mirroring. */
  readonly x: number;
  /** Tile-local sprite y position, bottom-aligning the source cell with the tile. */
  readonly y: number;
  readonly mirrored: boolean;
}

/**
 * Tile-local people-sprite geometry. The enlarged cell is centred on the tile
 * and bottom-aligned so feet remain at their existing tile position while the
 * figure grows upward and sideways. Mirrored side frames compensate for Pixi's
 * negative scale extending left from the position, keeping both directions in
 * the same tile column.
 */
export function peopleSpriteLayout(
  choice: PeopleFrameChoice,
  textureWidthPx: number,
  textureHeightPx: number,
  tileSizePx: number,
  scaleMultiplier = PEOPLE_SPRITE_SCALE,
): PeopleSpriteLayout {
  const scale = (tileSizePx / textureWidthPx) * scaleMultiplier;
  const widthPx = textureWidthPx * scale;
  const heightPx = textureHeightPx * scale;
  const unmirroredX = (tileSizePx - widthPx) / 2;
  return {
    scale,
    x: choice.mirrored ? unmirroredX + widthPx : unmirroredX,
    y: tileSizePx - heightPx,
    mirrored: choice.mirrored,
  };
}

/** Frame and mirroring for a facing, given the sheet side frame's confirmed direction. */
export function peopleFrameForFacing(
  facing: PersonFacing,
  sideFrameFaces: 'left' | 'right' = PEOPLE_SIDE_FRAME_FACES,
): PeopleFrameChoice {
  if (facing === 'south') return { frameIndex: 0, mirrored: false };
  if (facing === 'north') return { frameIndex: 1, mirrored: false };
  if (facing === 'west') return { frameIndex: 2, mirrored: sideFrameFaces === 'right' };
  return { frameIndex: 2, mirrored: sideFrameFaces === 'left' };
}

/** The semantic colour the old whole-person circle carried, now used for the feet badge. */
export function personBadgeColour(
  kind: 'staff' | 'customer',
  staffRole: 'teller' | 'loan-officer' | null,
  visitType: CustomerVisitType | null,
): number {
  if (kind === 'staff') return staffRole === 'loan-officer' ? 0x7c3aed : 0x2563eb;
  return visitType === 'loan' ? 0x10b981 : 0xf97316;
}
