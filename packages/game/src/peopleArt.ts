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

/**
 * Sheets a pick may name, with their real pixel sizes for bounds checks. This
 * is the people-pick-relevant subset of the dev server's served list in
 * localArtPlugin — a pick naming anything else is dropped, because the game
 * could never load it. Sizes are measured from the sheets themselves; the
 * sprite sheets are not on a uniform grid, so pixel positions are the only
 * honest addressing.
 */
export const PEOPLE_PICK_SHEETS: Readonly<Record<string, { widthPx: number; heightPx: number }>> = {
  'people.png': { widthPx: 2048, heightPx: 2048 },
  'objects.png': { widthPx: 2048, heightPx: 2048 },
  'objectsTexture_d11.png': { widthPx: 2048, heightPx: 2048 },
  'objects_d11_2.png': { widthPx: 4096, heightPx: 4096 },
  'tilesetpadded.png': { widthPx: 4608, heightPx: 4608 },
};

/**
 * One person's four frames. The legacy form is a `[column, row]` cell pair in
 * the file's own sheet (`people.png` in practice); the pixel form names its
 * sheet and the top-left pixel of the front frame, for sheets whose rows do
 * not sit on the 64 px grid. Both forms keep the same layout: four frames of
 * cellPx side by side in one row.
 */
export type PeoplePickCell = readonly [number, number];
export interface PeoplePickPixel {
  readonly sheet: string;
  readonly x: number;
  readonly y: number;
}
export type PeoplePick = PeoplePickCell | PeoplePickPixel;

export interface PeoplePicks {
  readonly sheet: string;
  readonly cellPx: number;
  readonly frames: number;
  readonly roles: Readonly<Record<PeopleRole, readonly PeoplePick[]>>;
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

function isPixelPick(value: unknown): value is PeoplePickPixel {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['sheet'] === 'string' &&
    Number.isInteger(candidate['x']) &&
    Number.isInteger(candidate['y']) &&
    (candidate['x'] as number) >= 0 &&
    (candidate['y'] as number) >= 0
  );
}

/**
 * A pixel pick keeps only when its sheet is one the dev server can serve and
 * all four frames fit inside it. Bounds use the sheet's real pixel size: the
 * rows picks come from are not on any cell grid, so a cell-style check would
 * be meaningless.
 */
function pixelPickInBounds(pick: PeoplePickPixel, cellPx: number, frames: number): boolean {
  const sheet = PEOPLE_PICK_SHEETS[pick.sheet];
  if (sheet === undefined) return false;
  return pick.x + frames * cellPx <= sheet.widthPx && pick.y + cellPx <= sheet.heightPx;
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
  const cellPx = candidate['cellPx'];
  const frames = frameCount(candidate['frames']);
  if (frames === null) return null;
  if (typeof candidate['roles'] !== 'object' || candidate['roles'] === null) return null;
  const rolesIn = candidate['roles'] as Record<string, unknown>;
  const roles: Record<PeopleRole, readonly PeoplePick[]> = {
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
    const kept: PeoplePick[] = [];
    for (const entry of list) {
      if (isCellPair(entry) && entry[0] + frames <= sheetCells && entry[1] < sheetCells) {
        kept.push(entry);
      } else if (isPixelPick(entry) && pixelPickInBounds(entry, cellPx, frames)) {
        kept.push({ sheet: entry.sheet, x: entry.x, y: entry.y });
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

/**
 * Where one pick's front frame actually lives, in pixels, whichever form the
 * pick took in the file. Cell picks address the file's own sheet — `people.png`
 * in practice, and the sheet the game loads cell picks from regardless of what
 * the file declares.
 */
export function peoplePickSource(
  picks: PeoplePicks,
  pick: PeoplePick,
): { sheet: string; xPx: number; yPx: number } {
  if (!('sheet' in pick)) {
    return { sheet: picks.sheet, xPx: pick[0] * picks.cellPx, yPx: pick[1] * picks.cellPx };
  }
  return { sheet: pick.sheet, xPx: pick.x, yPx: pick.y };
}

/**
 * One frame of one pick as its own canvas-backed texture. The cache key is
 * the sheet plus the pixel position plus the frame, so picks from different
 * sheets never share a texture even at identical coordinates, and the same
 * pick always reuses one.
 */
export function peopleFrameTexture(
  sheetKey: string,
  sheet: HTMLImageElement,
  cellPx: number,
  xPx: number,
  yPx: number,
  frame: number,
): Texture {
  const key = `${sheetKey}:${xPx},${yPx},${frame}`;
  let texture = frameTextureCache.get(key);
  if (texture === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = cellPx;
    canvas.height = cellPx;
    const context = canvas.getContext('2d');
    if (context !== null) {
      context.drawImage(sheet, xPx + frame * cellPx, yPx, cellPx, cellPx, 0, 0, cellPx, cellPx);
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

/**
 * The four frame textures of one pick, in sheet order, drawn from whichever
 * sheet the pick names. A pick whose sheet failed to load yields blank
 * textures rather than throwing — the same degradation as a missing sheet
 * always was, one level down.
 */
export function peoplePickFrames(
  sheets: Readonly<Record<string, HTMLImageElement | null>>,
  picks: PeoplePicks,
  pick: PeoplePick,
): readonly Texture[] {
  const source = peoplePickSource(picks, pick);
  const image = sheets[source.sheet] ?? null;
  const frames: Texture[] = [];
  for (let frame = 0; frame < picks.frames; frame += 1) {
    if (image === null) {
      frames.push(Texture.EMPTY);
    } else {
      frames.push(
        peopleFrameTexture(source.sheet, image, picks.cellPx, source.xPx, source.yPx, frame),
      );
    }
  }
  return frames;
}
