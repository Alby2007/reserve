import { CanvasSource, Texture } from 'pixi.js';

/**
 * Whole-person sprite art: parsing, validation and frame textures for the
 * owner's local people sheet. The sheet is an unpadded grid of 64 px cells;
 * each person is four frames side by side in one row: front, back, side,
 * front with a different expression. Picks come from the owner's local,
 * gitignored picks file and are treated as untrusted input.
 */

export type PeopleRole =
  'teller' | 'loan-officer' | 'customer' | 'customer-everyday' | 'customer-smart';

/**
 * Pick roles in file order. `customer` is the legacy single list, kept as the
 * fallback for picks files written before the everyday/smart split; the two
 * customer-* lists are the split the renderer prefers whenever either has
 * entries.
 */
export const PEOPLE_PICK_ROLES: readonly PeopleRole[] = [
  'teller',
  'loan-officer',
  'customer',
  'customer-everyday',
  'customer-smart',
];

/** Frames per person, side by side: front, back, side, alternate-expression front. */
export const PEOPLE_FRAMES_PER_PICK = 4;

export interface PeoplePicks {
  readonly sheet: string;
  readonly cellPx: number;
  readonly frames: number;
  readonly roles: Readonly<Record<PeopleRole, readonly (readonly [number, number])[]>>;
}

/** Four-frame texture sets available for each role, in pick order. */
export interface PeopleArt {
  readonly roles: Readonly<Record<PeopleRole, readonly (readonly Texture[])[]>>;
}

function frameCount(value: unknown): number | null {
  if (Number.isInteger(value) && value === PEOPLE_FRAMES_PER_PICK) return value;
  if (
    Array.isArray(value) &&
    value.length === PEOPLE_FRAMES_PER_PICK &&
    value.every((frame) => typeof frame === 'string')
  ) {
    return value.length;
  }
  return null;
}

function isCellPair(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isInteger(value[0]) &&
    Number.isInteger(value[1]) &&
    (value[0] as number) >= 0 &&
    (value[1] as number) >= 0
  );
}

/**
 * Parse and validate the picks file. Returns null when the file is missing or
 * malformed at the top level; individual out-of-shape or out-of-bounds entries
 * are dropped with a single console warning per file. Bounds are checked
 * against the sheet grid so all four frames of a kept pick are inside it.
 */
export function parsePeoplePicks(text: string | null, sheetCells = 32): PeoplePicks | null {
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Record<string, unknown>;
  if (typeof candidate['sheet'] !== 'string') return null;
  if (typeof candidate['cellPx'] !== 'number' || candidate['cellPx'] <= 0) return null;
  const frames = frameCount(candidate['frames']);
  if (frames === null) return null;
  if (typeof candidate['roles'] !== 'object' || candidate['roles'] === null) return null;
  const rolesIn = candidate['roles'] as Record<string, unknown>;
  const roles: Record<PeopleRole, readonly (readonly [number, number])[]> = {
    teller: [],
    'loan-officer': [],
    customer: [],
    'customer-everyday': [],
    'customer-smart': [],
  };
  let dropped = 0;
  for (const role of PEOPLE_PICK_ROLES) {
    const list = rolesIn[role];
    if (!Array.isArray(list)) continue;
    const kept: (readonly [number, number])[] = [];
    for (const entry of list) {
      if (isCellPair(entry) && entry[0] + frames <= sheetCells && entry[1] < sheetCells) {
        kept.push(entry);
      } else {
        dropped += 1;
      }
    }
    roles[role] = kept;
  }
  if (dropped > 0) {
    console.warn(`people picks: ignored ${dropped} malformed or out-of-bounds entries`);
  }
  return {
    sheet: candidate['sheet'],
    cellPx: candidate['cellPx'],
    frames,
    roles,
  };
}

/**
 * Module-level cache of people frame textures. Like the floor cells, each
 * frame is copied into its own canvas-backed texture with mipmaps so minified
 * rendering never bleeds neighbouring frames. Textures are shared and never
 * destroyed; sprites reference them and come and go.
 */
const frameTextureCache = new Map<string, Texture>();

export function peopleFrameTexture(
  sheet: HTMLImageElement,
  cellPx: number,
  col: number,
  row: number,
  frame: number,
): Texture {
  const key = `${col},${row},${frame}`;
  let texture = frameTextureCache.get(key);
  if (texture === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = cellPx;
    canvas.height = cellPx;
    const context = canvas.getContext('2d');
    if (context !== null) {
      context.drawImage(
        sheet,
        (col + frame) * cellPx,
        row * cellPx,
        cellPx,
        cellPx,
        0,
        0,
        cellPx,
        cellPx,
      );
    }
    texture = new Texture({
      source: new CanvasSource({
        resource: canvas,
        autoGenerateMipmaps: true,
        scaleMode: 'nearest',
      }),
    });
    frameTextureCache.set(key, texture);
  }
  return texture;
}

/** The four frame textures of one pick, in sheet order. */
export function peoplePickFrames(
  sheet: HTMLImageElement,
  picks: PeoplePicks,
  pick: readonly [number, number],
): readonly Texture[] {
  const frames: Texture[] = [];
  for (let frame = 0; frame < picks.frames; frame += 1) {
    frames.push(peopleFrameTexture(sheet, picks.cellPx, pick[0], pick[1], frame));
  }
  return frames;
}
