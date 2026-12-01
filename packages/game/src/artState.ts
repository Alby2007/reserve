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
 * Rotate a square texture about its centre into a new same-sized canvas
 * texture. Positive angles rotate clockwise on screen (canvas y points down).
 */
function rotatedLeaf(texture: Texture, radians: number): Texture {
  const size = texture.width;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context !== null) {
    context.imageSmoothingEnabled = true;
    context.translate(size / 2, size / 2);
    context.rotate(radians);
    context.drawImage(texture.source.resource as CanvasImageSource, -size / 2, -size / 2);
    // The leaf is off-centre in the source cell, so the rotation leaves it
    // displaced: re-centre its opaque bounding box or it hangs out of the
    // doorway instead of lying flush in the wall line.
    context.setTransform(1, 0, 0, 1, 0, 0);
    const pixels = context.getImageData(0, 0, size, size);
    let minX = size;
    let minY = size;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if ((pixels.data[(y * size + x) * 4 + 3] ?? 0) > 40) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= 0) {
      const dx = Math.round((size - (maxX - minX + 1)) / 2 - minX);
      const dy = Math.round((size - (maxY - minY + 1)) / 2 - minY);
      if (dx !== 0 || dy !== 0) {
        const copy = document.createElement('canvas');
        copy.width = size;
        copy.height = size;
        copy.getContext('2d')?.drawImage(canvas, 0, 0);
        context.clearRect(0, 0, size, size);
        context.imageSmoothingEnabled = false;
        context.drawImage(copy, dx, dy);
      }
    }
  }
  return new Texture({
    source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }),
  });
}

/**
 * Door leaf art from the object sheets. The source sprite is a single leaf
 * stored diagonally (bottom-left to top-right) precisely so that a 45 degree
 * turn produces the leaf for either wall line direction: the game draws the
 * leaf lying flat along its wall, sliding sideways into the neighbouring
 * wall tile as it opens. Clockwise 45 degrees lays it horizontal for a
 * horizontal wall line; anticlockwise stands it vertical for a vertical one.
 */
function buildDoorArt(catalog: ArtCatalog): DoorArt | null {
  const resolution = findObjectSprite(catalog, 'Door');
  const image = resolution === null ? null : catalog.sheets[resolution.sheet];
  if (resolution === null || image === null || !resolution.insideSheet) {
    warnOnce('door sprite not available; doors draw flat');
    return null;
  }
  // The sheet stores the flat, face-on leaf in the unregistered cell directly
  // left of the registered (diagonal) Door frame.
  const { rect } = resolution;
  if (rect.x < rect.w) {
    warnOnce('door flat frame not available; doors draw flat');
    return null;
  }
  const flat = objectTexture(image, { ...rect, x: rect.x - rect.w });
  return { horizontal: flat, vertical: rotatedLeaf(flat, Math.PI / 2) };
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
