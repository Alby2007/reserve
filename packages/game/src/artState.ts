import type { ItemFacing } from '@reserve/sim';
import { CanvasSource, Texture } from 'pixi.js';

import {
  tilesetCellSource,
  TILESET_CELL_ART_PX,
  WALL_AUTOTILE_CELLS,
  type MaterialEntry,
} from './artFormat';
import { findObjectSprite, floorBlockFor, loadArtCatalog, type ArtCatalog } from './artCatalog';
import {
  PEOPLE_PICK_ROLES,
  peoplePickFrames,
  peoplePickSource,
  type PeopleArt,
  type PeopleRole,
} from './peopleArt';

/**
 * Shared art state for the game: the loaded catalog, the owner's material
 * choices and the on/off toggle. Everything degrades to flat colours with one
 * console warning when anything is unavailable.
 */

export interface ArtChoices {
  ground: string;
  indoor: string;
  wall: string;
}

const DEFAULT_CHOICES: ArtChoices = { ground: 'Dirt', indoor: 'WoodenFloor', wall: 'BrickWall' };
const CHOICE_KEY = 'reserve.artChoices';
const ENABLED_KEY = 'reserve.artEnabled';

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage unavailable: choices simply do not persist.
  }
}

export function readArtChoices(): ArtChoices {
  const stored = readJson(CHOICE_KEY);
  if (
    typeof stored === 'object' &&
    stored !== null &&
    typeof (stored as ArtChoices).ground === 'string' &&
    typeof (stored as ArtChoices).indoor === 'string' &&
    typeof (stored as ArtChoices).wall === 'string'
  ) {
    return stored as ArtChoices;
  }
  return { ...DEFAULT_CHOICES };
}

export function writeArtChoices(choices: ArtChoices): void {
  writeJson(CHOICE_KEY, choices);
}

export function readArtEnabled(): boolean {
  const stored = readJson(ENABLED_KEY);
  return stored !== false;
}

export function writeArtEnabled(enabled: boolean): void {
  writeJson(ENABLED_KEY, enabled);
}

interface FloorArt {
  readonly cells: readonly (readonly Texture[])[];
  readonly width: number;
  readonly height: number;
  /** RandomArea materials scatter cells by position hash; aligned ones use modulo. */
  readonly scattered: boolean;
}

interface WallArt {
  readonly cells: Readonly<Record<number, Texture>>;
}

interface DoorArt {
  /** Leaf for a door in a horizontal wall line (wall neighbours east/west). */
  readonly horizontal: Texture;
  /** Leaf for a door in a vertical wall line (wall neighbours north/south). */
  readonly vertical: Texture;
  /** Swung-open leaf for a horizontal wall line, drawn while someone passes through. */
  /** Swung-open leaf for a vertical wall line, drawn while someone passes through. */
}

export interface ItemArt {
  /** Square 64x64 frames fitting the tile exactly. */
  readonly chair: Readonly<Record<ItemFacing, Texture>> | null;
  /** Two tiles wide across its facing; turned so the front faces the desk's facing. */
  readonly desk: Readonly<Record<ItemFacing, Texture>> | null;
  /** Taller than one tile (64x96 source): drawn bottom-aligned, overlapping northwards. */
  readonly filingCabinet: Readonly<Record<ItemFacing, Texture>> | null;
  /** Same portrait 64x96 aspect as the filing cabinet: bottom-aligned, overlapping northwards. */
  readonly safe: Readonly<Record<ItemFacing, Texture>> | null;
  /** Squashed into the 1x1 footprint; carved front edge faces the customer side. */
  readonly tellerCounter: Readonly<Record<ItemFacing, Texture>> | null;
}

/**
 * Decorative road pieces: seven columns west-to-east as PA assembles its
 * standard road, all extracted from the padded tileset. Sheet provenance:
 * concrete pavement with the kerb edge facing east sits at cells (13,6),
 * (14,6), (12,7), (13,7) and (14,7) — texture variants of one piece, the only
 * kerb orientation on the sheet, so the east pavement mirrors it; the asphalt
 * family occupies (15-19, 6-7) with plain variants at (15,6), (16,6), (15,7)
 * and (16,7), the solid white edge line west-edged at (17,6) and east-edged
 * at (18,6), and the dashed centreline at (19,6) (one dash per tile, tiling
 * vertically down the road's length).
 */
export interface RoadArt {
  /**
   * Kerb-edged concrete pavement, kerb facing east (towards the road). One
   * uniform slab down the whole length — PA's pavement is uniformly
   * repetitive, and scattering the sheet's variants flipped the inner
   * bevel/shading orientation per row, which read as jittery mismatched
   * slabs across the two-column boundary.
   */
  readonly pavementWest: Texture;
  /** Asphalt carrying the solid white edge line on its west edge. */
  readonly edgeLineWest: Texture;
  /** Plain asphalt variants for the lane columns. */
  readonly asphalt: readonly Texture[];
  /** Asphalt carrying the dashed white centreline. */
  readonly centreline: Texture;
  /** Asphalt carrying the solid white edge line on its east edge. */
  readonly edgeLineEast: Texture;
  /**
   * Plain concrete slab without any kerb channel — cell (10,6), used for
   * both east pavement columns. A sheet-wide scan found no kerbed piece
   * sharing the plain slab's vertical shading geometry (best correlation
   * 0.69 against the 0.95 bar): the kerbed family's slab interiors carry a
   * bright bevel at rows 60-61 where every plain slab carries a dark shadow
   * (~111 vs ~148 brightness), which read as a vertical offset across the
   * column boundary. The east kerb piece is dropped rather than shipping a
   * mismatched pair; both east columns are the same continuous slab.
   */
  readonly pavementPlain: Texture;
}

export interface GameArt {
  readonly items: ItemArt;
  readonly ground: FloorArt | null;
  readonly indoor: FloorArt | null;
  readonly wall: WallArt | null;
  readonly door: DoorArt | null;
  readonly vaultDoor: DoorArt | null;
  readonly road: RoadArt | null;
  readonly people: PeopleArt | null;
  readonly warnings: readonly string[];
}

const warned = new Set<string>();

function warnOnce(message: string): void {
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(`[art] ${message}`);
  }
}

/** Arguments for copying one padded-tileset cell into its own 64x64 canvas. */
export function cellCopyArgs(
  cellX: number,
  cellY: number,
): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } {
  const source = tilesetCellSource(cellX, cellY);
  return {
    sx: source.x,
    sy: source.y,
    sw: TILESET_CELL_ART_PX,
    sh: TILESET_CELL_ART_PX,
    dw: TILESET_CELL_ART_PX,
    dh: TILESET_CELL_ART_PX,
  };
}

/**
 * Module-level cache of per-cell textures. Each cell is copied into its own
 * canvas-backed texture with mipmaps: a frame into the sheet cannot survive
 * mipmapping at far zoom (the 4 px padding bleeds), and pixi's local texture
 * space ignores frames when filling shapes. Textures are shared and never
 * destroyed; sprites come and go but always reference these.
 */
const cellTextureCache = new Map<string, Texture>();

function cellTexture(sheet: HTMLImageElement, cellX: number, cellY: number): Texture {
  const key = `${cellX},${cellY}`;
  let texture = cellTextureCache.get(key);
  if (texture === undefined) {
    const args = cellCopyArgs(cellX, cellY);
    const canvas = document.createElement('canvas');
    canvas.width = args.dw;
    canvas.height = args.dh;
    const context = canvas.getContext('2d');
    if (context !== null) {
      context.drawImage(sheet, args.sx, args.sy, args.sw, args.sh, 0, 0, args.dw, args.dh);
    }
    texture = new Texture({
      source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }),
    });
    cellTextureCache.set(key, texture);
  }
  return texture;
}

function buildFloorArt(
  catalog: ArtCatalog,
  name: string,
  sheet: HTMLImageElement,
): FloorArt | null {
  const result = floorBlockFor(catalog, name);
  if (!('block' in result)) {
    warnOnce(result.error);
    return null;
  }
  const material = catalog.materials.find((candidate) => candidate.name === name);
  const scattered = material?.spriteType === 'RandomArea';
  const rows: Texture[][] = [];
  for (let y = 0; y < result.block.height; y += 1) {
    const row: Texture[] = [];
    for (let x = 0; x < result.block.width; x += 1) {
      row.push(cellTexture(sheet, result.block.cellX + x, result.block.cellY + y));
    }
    rows.push(row);
  }
  return { cells: rows, width: result.block.width, height: result.block.height, scattered };
}

function buildWallArt(catalog: ArtCatalog, name: string, sheet: HTMLImageElement): WallArt | null {
  const material = catalog.materials.find((candidate) => candidate.name === name);
  const sprite0 = material?.sprites[0];
  if (material === undefined || sprite0 === undefined) {
    warnOnce(`wall material ${name} not in the list files`);
    return null;
  }
  const cells: Record<number, Texture> = {};
  for (const [maskText, cell] of Object.entries(WALL_AUTOTILE_CELLS)) {
    const mask = Number(maskText);
    cells[mask] = cellTexture(sheet, sprite0.cellX + cell.col, sprite0.cellY + cell.row);
  }
  return { cells };
}

/**
 * Copy an object-sheet rectangle into its own canvas texture. Object sprites
 * are unpadded direct rectangles, unlike the padded tileset cells.
 */
function objectTexture(
  image: HTMLImageElement,
  rect: {
    x: number;
    y: number;
    w: number;
    h: number;
  },
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = rect.w;
  canvas.height = rect.h;
  const context = canvas.getContext('2d');
  if (context !== null) {
    context.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  }
  return new Texture({
    source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }),
  });
}

/**
 * Frame offsets within the Door RotateType 6 family, in whole frame widths
 * measured back from the registered toolbar frame. PA's spritebank registers
 * the toolbar sprite; the directional family is laid out in a row ahead of it
 * as south, gap, north, gap, west, gap, east (gaps hold diagonal swing frames),
 * so east sits one frame width before the toolbar frame and south seven.
 */
export const DOOR_FRAME_OFFSETS = {
  /** East frame: flat horizontal leaf, correct for doors in horizontal wall lines. */
  horizontal: 1,
  /**
   * South frame: purpose-drawn thin vertical leaf with mid-height handle plates,
   * correct for doors in vertical wall lines. Chosen over the west frame (offset 3),
   * which carries additional face-on lock hardware inconsistent with the edge-on
   * leaf PA shows in vertical walls.
   */
  vertical: 7,
  /**
   * Diagonal swing frame from the gap between the east and west frames: the leaf
   * mid-swing, used as the open state for horizontal wall lines.
   */
  /**
   * Diagonal swing frame from the gap between the north and south frames: the
   * leaf mid-swing the other way, used as the open state for vertical wall lines.
   */
} as const;

interface SheetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The source rect of a directional door frame, or null when the frame would
 * fall outside the sheet. `offset` is a count of whole frame widths backwards
 * from the registered (toolbar) frame.
 */
export function doorFrameRect(
  registered: SheetRect,
  offset: number,
): { x: number; y: number; w: number; h: number } | null {
  const x = registered.x - offset * registered.w;
  if (x < 0) {
    return null;
  }
  return { x, y: registered.y, w: registered.w, h: registered.h };
}

/**
 * Door leaf art from the object sheets. PA ships a RotateType 6 directional
 * family for the door: purpose-drawn frames per wall orientation with diagonal
 * swing frames in the gaps, followed by the registered toolbar sprite. The game
 * draws the leaf lying flat along its wall line, sliding sideways into the
 * neighbouring wall tile as it opens, so the horizontal and vertical leaves are
 * extracted as separate frames from that family — no rotation, because the
 * front-on flat leaf carries no thickness or projection and no rotation of it
 * reads correctly in a wall line.
 */
function buildDoorArt(catalog: ArtCatalog): DoorArt | null {
  const resolution = findObjectSprite(catalog, 'Door');
  const image = resolution === null ? null : catalog.sheets[resolution.sheet];
  if (resolution === null || image === null || !resolution.insideSheet) {
    warnOnce('door sprite not available; doors draw flat');
    return null;
  }
  const horizontalRect = doorFrameRect(resolution.rect, DOOR_FRAME_OFFSETS.horizontal);
  const verticalRect = doorFrameRect(resolution.rect, DOOR_FRAME_OFFSETS.vertical);
  if (horizontalRect === null || verticalRect === null) {
    warnOnce('door orientation frames not available; doors draw flat');
    return null;
  }
  return {
    horizontal: objectTexture(image, horizontalRect),
    vertical: objectTexture(image, verticalRect),
  };
}

/** Turn a texture by quarter turns clockwise into a new canvas texture. */
/** Mirror a texture horizontally into a new canvas texture — PA's east frames. */
function mirrored(texture: Texture): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = texture.width;
  canvas.height = texture.height;
  const context = canvas.getContext('2d');
  if (context !== null) {
    context.translate(texture.width, 0);
    context.scale(-1, 1);
    context.drawImage(texture.source.resource as CanvasImageSource, 0, 0);
  }
  return Texture.from(canvas);
}

interface FrameSpec {
  /** Pixel offset from the registered frame's position within the sheet row. */
  readonly dx: number;
  readonly dy: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Teller counter (PA FancyDesk/OakDesk sprite, RotateType 1: contiguous
 * south/north frames in the row, west bottom-aligned with reversed dimensions,
 * east mirrored from west). Registered south frame x832 y1984 (128x64 px);
 * north one frame-width forward; west two frame-widths forward and one
 * frame-height up. The frames are 2 tiles wide and squeeze into the 1x1
 * footprint at draw time.
 */
export const TELLER_COUNTER_FRAMES = {
  south: { dx: 0, dy: 0, w: 128, h: 64 },
  north: { dx: 128, dy: 0, w: 128, h: 64 },
  west: { dx: 256, dy: -64, w: 64, h: 128 },
} as const;

/**
 * Filing cabinet (RotateType 3: contiguous south/north/west frames with the
 * same 64x96 dimensions, east mirrored from west). Registered south frame
 * x320 y1312; each following frame one frame-width forward.
 */
export const FILING_CABINET_FRAMES = {
  south: { dx: 0, dy: 0, w: 64, h: 96 },
  north: { dx: 64, dy: 0, w: 64, h: 96 },
  west: { dx: 128, dy: 0, w: 64, h: 96 },
} as const;

/**
 * Vault safe (PA GuardLocker sprite, objects.spritebank units 42,17 sized
 * 2x3, RotateType 3: contiguous south/north/west frames with the same 64x96
 * dimensions, east mirrored from west). Registered south frame x1344 y544 —
 * the vented locker front with the handle at its edge — with the plain back
 * one frame-width forward and the thin edge-on side profile two forward; the
 * side content sits at the frame's east edge, so mirroring puts it against
 * the west edge for the east facing, matching the filing cabinet's family
 * exactly. Verified against the sheet: the frame after west is empty.
 */
export const SAFE_FRAMES = {
  south: { dx: 0, dy: 0, w: 64, h: 96 },
  north: { dx: 64, dy: 0, w: 64, h: 96 },
  west: { dx: 128, dy: 0, w: 64, h: 96 },
} as const;

/**
 * Office chair (PA OfficeChair sprite, RotateType 1: contiguous south/north/west
 * frames in the row, east mirrored from west). Registered south frame x0 y1280
 * (64x64 px); each following frame one frame-width forward. Square frames.
 */
export const OFFICE_CHAIR_FRAMES = {
  south: { dx: 0, dy: 0, w: 64, h: 64 },
  north: { dx: 64, dy: 0, w: 64, h: 64 },
  west: { dx: 128, dy: 0, w: 64, h: 64 },
} as const;

/**
 * Office desk (PA OfficeDesk sprite, RotateType 1, same family layout as the
 * OakDesk): registered south frame x0 y1344 (128x64 px); north one frame-width
 * forward; west two frame-widths forward and one frame-height up with reversed
 * dimensions, bottom-aligned. East mirrored from west.
 */
export const OFFICE_DESK_FRAMES = {
  south: { dx: 0, dy: 0, w: 128, h: 64 },
  north: { dx: 128, dy: 0, w: 128, h: 64 },
  west: { dx: 256, dy: -64, w: 64, h: 128 },
} as const;

/**
 * The texture for one directional frame, or null when the registered sprite is
 * unavailable or the frame would fall outside the sheet.
 */
export function familyFrame(catalog: ArtCatalog, name: string, frame: FrameSpec): Texture | null {
  const resolution = findObjectSprite(catalog, name);
  const image = resolution === null ? null : catalog.sheets[resolution.sheet];
  if (resolution === null || image === null || !resolution.insideSheet) {
    return null;
  }
  const x = resolution.rect.x + frame.dx;
  const y = resolution.rect.y + frame.dy;
  if (x < 0 || y < 0 || x + frame.w > image.width || y + frame.h > image.height) {
    return null;
  }
  return objectTexture(image, { x, y, w: frame.w, h: frame.h });
}

function facingFrames(
  catalog: ArtCatalog,
  name: string,
  frames: { south: FrameSpec; north: FrameSpec; west: FrameSpec },
): Record<ItemFacing, Texture> | null {
  const south = familyFrame(catalog, name, frames.south);
  const north = familyFrame(catalog, name, frames.north);
  const west = familyFrame(catalog, name, frames.west);
  if (south === null || north === null || west === null) {
    return null;
  }
  return { south, north, west, east: mirrored(west) };
}

/**
 * Solitary door (RotateType 11, undocumented but empirically the same family
 * pattern as the wooden door): the registered frame is the flat front-on
 * riveted face — the horizontal-wall leaf — and the next frame forward in the
 * row is the thin vertical edge-on leaf.
 */
export const SOLITARY_DOOR_FRAMES = {
  horizontal: { dx: 0, dy: 0, w: 64, h: 64 },
  vertical: { dx: 64, dy: 0, w: 64, h: 64 },
} as const;

function buildVaultDoorArt(catalog: ArtCatalog): DoorArt | null {
  const horizontal = familyFrame(catalog, 'SolitaryDoor', SOLITARY_DOOR_FRAMES.horizontal);
  const vertical = familyFrame(catalog, 'SolitaryDoor', SOLITARY_DOOR_FRAMES.vertical);
  if (horizontal === null || vertical === null) {
    warnOnce('solitary door frames not available; vault doors draw flat');
    return null;
  }
  return { horizontal, vertical };
}

function buildItemArt(catalog: ArtCatalog): ItemArt {
  const chair = facingFrames(catalog, 'OfficeChair', OFFICE_CHAIR_FRAMES);
  const desk = facingFrames(catalog, 'OfficeDesk', OFFICE_DESK_FRAMES);
  const filingCabinet = facingFrames(catalog, 'FilingCabinet', FILING_CABINET_FRAMES);
  const safe = facingFrames(catalog, 'GuardLocker', SAFE_FRAMES);
  const tellerCounter = facingFrames(catalog, 'OakDesk', TELLER_COUNTER_FRAMES);
  if (chair === null) {
    warnOnce('OfficeChair frames not available; item draws flat');
  }
  if (desk === null) {
    warnOnce('OfficeDesk frames not available; item draws flat');
  }
  if (filingCabinet === null) {
    warnOnce('FilingCabinet frames not available; item draws flat');
  }
  if (safe === null) {
    warnOnce('GuardLocker frames not available; safe draws flat');
  }
  if (tellerCounter === null) {
    warnOnce('OakDesk frames not available; teller counter draws flat');
  }
  return {
    chair,
    desk,
    filingCabinet,
    safe,
    tellerCounter,
  };
}

/**
 * Whole-person texture sets keyed by gameplay role. Missing art is not an
 * error: the renderer keeps the legacy flat circles, with one warning rather
 * than a warning per person or frame.
 */
function buildPeopleArt(catalog: ArtCatalog): PeopleArt | null {
  const sheets = catalog.peopleSheets;
  const picks = catalog.peoplePicks;
  if (picks === null || Object.values(sheets).every((image) => image === null)) {
    warnOnce('people sheet or picks not available; people draw as flat circles');
    return null;
  }
  const roles: Record<PeopleRole, readonly (readonly Texture[])[]> = {
    teller: [],
    'loan-officer': [],
    customer: [],
    'customer-everyday': [],
    'customer-smart': [],
  };
  for (const role of PEOPLE_PICK_ROLES) {
    // A pick whose own sheet failed to load is dropped rather than drawn as a
    // blank texture: an invisible person is worse than no sprite at all, and
    // with every pick of a role gone the established fallbacks apply.
    roles[role] = picks.roles[role]
      .filter((pick) => sheets[peoplePickSource(picks, pick).sheet] != null)
      .map((pick) => peoplePickFrames(sheets, picks, pick));
  }
  if (PEOPLE_PICK_ROLES.every((role) => roles[role].length === 0)) {
    warnOnce('no valid people picks available; people draw as flat circles');
    return null;
  }
  return { roles };
}

/**
 * Padded-tileset cells for the decorative road, in the sheet's own layout —
 * see the RoadArt provenance comment. Pavement pieces are single cells used
 * uniformly down the length: brightness-profile analysis shows the sheet's
 * pavement variants differ in vertical shading orientation, and scattering
 * them per row read as vertically misaligned slabs. Kerb cell (12,7) is the
 * one kerbed variant whose inner bevel rows match the plain family
 * (cross-correlation 0.77, the best plain/kerbed pair); the other kerbed
 * variants carry their bright bevel near the bottom instead of the top.
 */
export const ROAD_CELLS = {
  kerbPavement: [12, 7],
  edgeLineWest: [17, 6],
  asphalt: [
    [15, 6],
    [16, 6],
    [15, 7],
    [16, 7],
  ],
  centreline: [19, 6],
  edgeLineEast: [18, 6],
  plainPavement: [10, 6],
} as const;

/** Extract the decorative road pieces from the padded tileset sheet. */
export function buildRoadArt(sheet: HTMLImageElement): RoadArt {
  const kerb = cellTexture(sheet, ROAD_CELLS.kerbPavement[0], ROAD_CELLS.kerbPavement[1]);
  return {
    pavementWest: kerb,
    edgeLineWest: cellTexture(sheet, ROAD_CELLS.edgeLineWest[0], ROAD_CELLS.edgeLineWest[1]),
    asphalt: ROAD_CELLS.asphalt.map(([cx, cy]) => cellTexture(sheet, cx, cy)),
    centreline: cellTexture(sheet, ROAD_CELLS.centreline[0], ROAD_CELLS.centreline[1]),
    edgeLineEast: cellTexture(sheet, ROAD_CELLS.edgeLineEast[0], ROAD_CELLS.edgeLineEast[1]),
    pavementPlain: cellTexture(sheet, ROAD_CELLS.plainPavement[0], ROAD_CELLS.plainPavement[1]),
  };
}

/** Build pixi textures for the chosen materials from a loaded catalog. */
export function loadGameArt(catalog: ArtCatalog, choices: ArtChoices): GameArt {
  const warnings: string[] = [];
  const door = buildDoorArt(catalog);
  const vaultDoor = buildVaultDoorArt(catalog);
  const items = buildItemArt(catalog);
  const people = buildPeopleArt(catalog);
  if (catalog.tileset === null) {
    warnOnce('tilesetpadded.png not loaded; drawing flat colours');
    return {
      items,
      ground: null,
      indoor: null,
      wall: null,
      door,
      vaultDoor,
      road: null,
      people,
      warnings,
    };
  }
  const sheet = catalog.tileset;
  return {
    items,
    ground: buildFloorArt(catalog, choices.ground, sheet),
    indoor: buildFloorArt(catalog, choices.indoor, sheet),
    wall: buildWallArt(catalog, choices.wall, sheet),
    door,
    vaultDoor,
    road: buildRoadArt(sheet),
    people,
    warnings,
  };
}

export { loadArtCatalog };

let catalogLoaded = false;
let catalogUsable = false;
let loadedCatalog: ArtCatalog | null = null;

/** True once a catalog load finished and found at least the tileset. */
export function isArtLoaded(): boolean {
  return catalogLoaded && catalogUsable;
}

export function markCatalogLoaded(catalog: ArtCatalog): void {
  catalogLoaded = true;
  catalogUsable = catalog.tileset !== null;
  loadedCatalog = catalog;
}

/** Catalog loaded by the dev-only local-art plugin, or null before/without it. */
export function getLoadedArtCatalog(): ArtCatalog | null {
  return loadedCatalog;
}

/** Window event name fired when the art toggle or choices change. */
export const ART_CHANGED_EVENT = 'reserve-art-changed';

/** Stable integer hash of a tile position (deterministic, no PRNG). */
export function positionHash(x: number, y: number, salt: number): number {
  let hash = (x * 73856093) ^ (y * 19349663) ^ (salt * 83492791);
  hash = Math.imul(hash ^ (hash >>> 13), 0x5bd1e995);
  hash ^= hash >>> 15;
  return Math.abs(hash);
}

/**
 * Stable floor cell pick for a tile position. RandomArea materials scatter
 * cells by a position hash so no regular repeat emerges; aligned materials
 * use position modulo so their pattern lines up.
 */
export function floorTextureAt(floor: FloorArt, x: number, y: number): Texture {
  let cellX: number;
  let cellY: number;
  if (floor.scattered) {
    cellX = positionHash(x, y, 1) % floor.width;
    cellY = positionHash(x, y, 2) % floor.height;
  } else {
    cellX = ((x % floor.width) + floor.width) % floor.width;
    cellY = ((y % floor.height) + floor.height) % floor.height;
  }
  return floor.cells[cellY]?.[cellX] ?? floor.cells[0]![0]!;
}

export function wallTextureAt(wall: WallArt, mask: number): Texture {
  return wall.cells[mask] ?? wall.cells[0]!;
}

/** West-to-east column order of PA's standard seven-tile road. */
export const ROAD_COLUMN_COUNT = 8;

/**
 * Texture for one road cell: `column` is 0 (west pavement) through 7 (the
 * kerb-free plain slab continuation against the plot edge), `row` the
 * vertical position along the road. Pavement columns are uniform down the
 * whole length — continuous slabs like PA's reference, not per-row variant
 * scatter; lane asphalt keeps scattering its variants by row position.
 */
export function roadTextureAt(road: RoadArt, column: number, row: number): Texture {
  const pick = (variants: readonly Texture[], salt: number): Texture =>
    variants[positionHash(0, row, salt) % variants.length]!;
  switch (column) {
    case 0:
      return road.pavementWest;
    case 1:
      return road.edgeLineWest;
    case 2:
    case 4:
      return pick(road.asphalt, 4 + column);
    case 3:
      return road.centreline;
    case 5:
      return road.edgeLineEast;
    case 6:
    case 7:
      return road.pavementPlain;
    default:
      throw new Error(`road column ${column} out of range`);
  }
}

export type { MaterialEntry };
