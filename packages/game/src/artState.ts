import type { ItemFacing } from '@reserve/sim';
import { CanvasSource, Texture } from 'pixi.js';

import {
  tilesetCellSource,
  TILESET_CELL_ART_PX,
  WALL_AUTOTILE_CELLS,
  type MaterialEntry,
} from './artFormat';
import { findObjectSprite, floorBlockFor, loadArtCatalog, type ArtCatalog } from './artCatalog';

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
}

export interface ItemArt {
  readonly chair: Texture | null;
  /** Two tiles wide across its facing; turned so the front faces the desk's facing. */
  readonly desk: Readonly<Record<ItemFacing, Texture>> | null;
  /** Taller than one tile (64x96 source): drawn bottom-aligned, overlapping northwards. */
  readonly filingCabinet: Texture | null;
}

export interface GameArt {
  readonly items: ItemArt;
  readonly ground: FloorArt | null;
  readonly indoor: FloorArt | null;
  readonly wall: WallArt | null;
  readonly door: DoorArt | null;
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

function itemTexture(catalog: ArtCatalog, name: string): Texture | null {
  const resolution = findObjectSprite(catalog, name);
  const image = resolution === null ? null : catalog.sheets[resolution.sheet];
  if (resolution === null || image === null || !resolution.insideSheet) {
    warnOnce(`${name} sprite not available; item draws flat`);
    return null;
  }
  return objectTexture(image, resolution.rect);
}

/** Turn a texture by quarter turns clockwise into a new canvas texture. */
function quarterTurned(texture: Texture, turns: 0 | 1 | 2 | 3): Texture {
  if (turns === 0) return texture;
  const swapped = turns % 2 === 1;
  const canvas = document.createElement('canvas');
  canvas.width = swapped ? texture.height : texture.width;
  canvas.height = swapped ? texture.width : texture.height;
  const context = canvas.getContext('2d');
  if (context !== null) {
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((turns * Math.PI) / 2);
    context.drawImage(
      texture.source.resource as CanvasImageSource,
      -texture.width / 2,
      -texture.height / 2,
    );
  }
  return new Texture({
    source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }),
  });
}

/** The desk sprite faces south as stored; the other facings turn it. */
function deskByFacing(texture: Texture): Record<ItemFacing, Texture> {
  return {
    south: texture,
    west: quarterTurned(texture, 1),
    north: quarterTurned(texture, 2),
    east: quarterTurned(texture, 3),
  };
}

function buildItemArt(catalog: ArtCatalog): ItemArt {
  const desk = itemTexture(catalog, 'OfficeDesk');
  return {
    chair: itemTexture(catalog, 'OfficeChair'),
    desk: desk === null ? null : deskByFacing(desk),
    filingCabinet: itemTexture(catalog, 'FilingCabinet'),
  };
}

/** Build pixi textures for the chosen materials from a loaded catalog. */
export function loadGameArt(catalog: ArtCatalog, choices: ArtChoices): GameArt {
  const warnings: string[] = [];
  const door = buildDoorArt(catalog);
  const items = buildItemArt(catalog);
  if (catalog.tileset === null) {
    warnOnce('tilesetpadded.png not loaded; drawing flat colours');
    return { items, ground: null, indoor: null, wall: null, door, warnings };
  }
  const sheet = catalog.tileset;
  return {
    items,
    ground: buildFloorArt(catalog, choices.ground, sheet),
    indoor: buildFloorArt(catalog, choices.indoor, sheet),
    wall: buildWallArt(catalog, choices.wall, sheet),
    door,
    warnings,
  };
}

export { loadArtCatalog };

let catalogLoaded = false;
let catalogUsable = false;

/** True once a catalog load finished and found at least the tileset. */
export function isArtLoaded(): boolean {
  return catalogLoaded && catalogUsable;
}

export function markCatalogLoaded(catalog: ArtCatalog): void {
  catalogLoaded = true;
  catalogUsable = catalog.tileset !== null;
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

export type { MaterialEntry };
