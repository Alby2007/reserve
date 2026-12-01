import { Rectangle, Texture } from 'pixi.js';

import {
  tilesetCellSource,
  TILESET_CELL_ART_PX,
  WALL_AUTOTILE_CELLS,
  type MaterialEntry,
} from './artFormat';
import { floorBlockFor, loadArtCatalog, type ArtCatalog } from './artCatalog';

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

const DEFAULT_CHOICES: ArtChoices = { ground: 'Grass', indoor: 'WoodenFloor', wall: 'BrickWall' };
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
}

interface WallArt {
  readonly cells: Readonly<Record<number, Texture>>;
}

export interface GameArt {
  readonly ground: FloorArt | null;
  readonly indoor: FloorArt | null;
  readonly wall: WallArt | null;
  readonly warnings: readonly string[];
}

const warned = new Set<string>();

function warnOnce(message: string): void {
  if (!warned.has(message)) {
    warned.add(message);
    console.warn(`[art] ${message}`);
  }
}

function cellTexture(
  base: Texture,
  cache: Map<string, Texture>,
  cellX: number,
  cellY: number,
): Texture {
  const key = `${cellX},${cellY}`;
  let texture = cache.get(key);
  if (texture === undefined) {
    const source = tilesetCellSource(cellX, cellY);
    texture = new Texture({
      source: base.source,
      frame: new Rectangle(source.x, source.y, TILESET_CELL_ART_PX, TILESET_CELL_ART_PX),
    });
    cache.set(key, texture);
  }
  return texture;
}

function buildFloorArt(
  catalog: ArtCatalog,
  name: string,
  base: Texture,
  cache: Map<string, Texture>,
): FloorArt | null {
  const result = floorBlockFor(catalog, name);
  if (!('block' in result)) {
    warnOnce(result.error);
    return null;
  }
  const rows: Texture[][] = [];
  for (let y = 0; y < result.block.height; y += 1) {
    const row: Texture[] = [];
    for (let x = 0; x < result.block.width; x += 1) {
      row.push(cellTexture(base, cache, result.block.cellX + x, result.block.cellY + y));
    }
    rows.push(row);
  }
  return { cells: rows, width: result.block.width, height: result.block.height };
}

function buildWallArt(
  catalog: ArtCatalog,
  name: string,
  base: Texture,
  cache: Map<string, Texture>,
): WallArt | null {
  const material = catalog.materials.find((candidate) => candidate.name === name);
  const sprite0 = material?.sprites[0];
  if (material === undefined || sprite0 === undefined) {
    warnOnce(`wall material ${name} not in the list files`);
    return null;
  }
  const cells: Record<number, Texture> = {};
  for (const [maskText, cell] of Object.entries(WALL_AUTOTILE_CELLS)) {
    const mask = Number(maskText);
    cells[mask] = cellTexture(base, cache, sprite0.cellX + cell.col, sprite0.cellY + cell.row);
  }
  return { cells };
}

/** Build pixi textures for the chosen materials from a loaded catalog. */
export function loadGameArt(catalog: ArtCatalog, choices: ArtChoices): GameArt {
  const warnings: string[] = [];
  if (catalog.tileset === null) {
    warnOnce('tilesetpadded.png not loaded; drawing flat colours');
    return { ground: null, indoor: null, wall: null, warnings };
  }
  const base = Texture.from(catalog.tileset);
  const cache = new Map<string, Texture>();
  return {
    ground: buildFloorArt(catalog, choices.ground, base, cache),
    indoor: buildFloorArt(catalog, choices.indoor, base, cache),
    wall: buildWallArt(catalog, choices.wall, base, cache),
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

/** Stable floor cell pick for a tile position. */
export function floorTextureAt(floor: FloorArt, x: number, y: number): Texture {
  const row = floor.cells[((y % floor.height) + floor.height) % floor.height];
  return row?.[((x % floor.width) + floor.width) % floor.width] ?? floor.cells[0]![0]!;
}

export function wallTextureAt(wall: WallArt, mask: number): Texture {
  return wall.cells[mask] ?? wall.cells[0]!;
}

export type { MaterialEntry };
