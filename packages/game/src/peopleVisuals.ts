/**
 * Pure people-rendering decisions: deterministic look selection, movement
 * facing and frame choice. Kept free of Pixi and DOM APIs so the rules are
 * directly testable in the node test environment.
 */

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
  visitType: 'joiner' | 'leaver' | 'holder' | 'loan' | 'collection' | null,
): number {
  if (kind === 'staff') return staffRole === 'loan-officer' ? 0x7c3aed : 0x2563eb;
  return visitType === 'loan' ? 0x10b981 : 0xf97316;
}
