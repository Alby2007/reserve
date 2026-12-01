/**
 * Parsers for the owner's local Prison Architect data formats. Pure functions
 * over text; they never touch the filesystem or the network. Positions are
 * read from the game's own list files at runtime — nothing is copied.
 *
 * Format facts (measured, see docs/ARCHITECTURE.md):
 * - Spritebanks are CRLF text. Under "BEGIN Sprites", one line per sprite:
 *   BEGIN "[i N]" Name X x u y v w W h H RotateType r TopAligned b END
 *   The "BEGIN Markers" section is ignored.
 * - Sprite units are 32 source pixels; one game tile is 64 source pixels.
 * - materials.txt / materials_dlc.txt hold BEGIN Material ... END blocks with
 *   uneven whitespace and nested one-line BEGIN ... END entries.
 * - tilesetpadded.png cells are 72 px; the art is the inner 64x64 (4 px padding).
 */

export interface SpritebankEntry {
  readonly index: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rotateType: number;
  readonly topAligned: boolean;
}

const SPRITE_LINE =
  /^\s*BEGIN\s+"\[i\s+(\d+)\]"\s+Name\s+(\S+)\s+x\s+(-?[\d.]+)\s+y\s+(-?[\d.]+)\s+w\s+(-?[\d.]+)\s+h\s+(-?[\d.]+)\s+RotateType\s+(\d+)\s+TopAligned\s+(\w+)\s+END\s*$/;

/** Parse the sprites section of a .spritebank file, ignoring markers. */
export function parseSpritebank(text: string): SpritebankEntry[] {
  const entries: SpritebankEntry[] = [];
  let inSprites = false;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    const trimmed = line.trim();
    if (!inSprites) {
      if (/^BEGIN\s+Sprites/.test(trimmed)) inSprites = true;
      continue;
    }
    if (/^BEGIN\s+Markers/.test(trimmed) || trimmed === 'END') break;
    const match = SPRITE_LINE.exec(line);
    if (match === null) continue;
    entries.push({
      index: Number(match[1]),
      name: match[2] ?? '',
      x: Number(match[3]),
      y: Number(match[4]),
      w: Number(match[5]),
      h: Number(match[6]),
      rotateType: Number(match[7]),
      topAligned: match[8] === 'true',
    });
  }
  return entries;
}

export type MaterialSpriteType = 'RandomArea' | 'AlignedArea' | 'Connected' | 'Linked' | 'single';

export interface MaterialEntry {
  readonly name: string;
  readonly spriteType: MaterialSpriteType;
  readonly numSprites: number;
  /** Raw BEGIN SpriteN x X y Y END entries in order. */
  readonly sprites: ReadonlyArray<{ cellX: number; cellY: number }>;
  /** Extra key/value properties (ConstructionTime etc), values raw strings. */
  readonly properties: Readonly<Record<string, string>>;
}

/**
 * Parse materials.txt / materials_dlc.txt. Blocks have uneven indentation and
 * whitespace; nested one-line BEGIN ... END entries (the sprites) do not
 * change block depth.
 */
export function parseMaterials(text: string): MaterialEntry[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const entries: MaterialEntry[] = [];
  let block: string[] | null = null;
  let depth = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (block === null) {
      if (/^BEGIN\s+Material/.test(trimmed)) {
        block = [line];
        depth = 1;
      }
      continue;
    }
    block.push(line);
    const oneLiner = /^BEGIN\b.*\bEND\s*$/.test(trimmed);
    if (/^BEGIN\s/.test(trimmed) && !oneLiner) {
      depth += 1;
    } else if (trimmed === 'END') {
      depth -= 1;
      if (depth === 0) {
        const entry = parseMaterialBlock(block.join('\n'));
        if (entry !== null) entries.push(entry);
        block = null;
      }
    }
  }
  return entries;
}

function parseMaterialBlock(block: string): MaterialEntry | null {
  const nameMatch = /^\s*Name\s+(\S+)\s*$/m.exec(block);
  if (nameMatch === null) return null;
  const name = nameMatch[1] ?? '';

  const sprites: Array<{ cellX: number; cellY: number }> = [];
  const spriteRe = /BEGIN\s+Sprite(\d+)\s+x\s+(-?\d+)\s+y\s+(-?\d+)\s+END/g;
  let spriteMatch;
  while ((spriteMatch = spriteRe.exec(block)) !== null) {
    const index = Number(spriteMatch[1]);
    sprites[index] = { cellX: Number(spriteMatch[2]), cellY: Number(spriteMatch[3]) };
  }

  let spriteType: MaterialSpriteType = 'single';
  const typeMatch = /^\s*SpriteType\s+(\S+)\s*$/m.exec(block);
  if (typeMatch !== null) {
    const raw = typeMatch[1];
    if (raw === 'RandomArea' || raw === 'AlignedArea' || raw === 'Connected' || raw === 'Linked') {
      spriteType = raw;
    }
  }

  let numSprites = sprites.filter((sprite) => sprite !== undefined).length;
  const numMatch = /^\s*NumSprites\s+(\d+)\s*$/m.exec(block);
  if (numMatch !== null) numSprites = Number(numMatch[1]);

  const properties: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const propMatch = /^\s*([A-Za-z_]\w*)\s{2,}(.+?)\s*$/.exec(line);
    if (propMatch !== null && propMatch[1] !== 'BEGIN' && propMatch[1] !== 'Name') {
      properties[propMatch[1] ?? ''] = propMatch[2] ?? '';
    }
  }

  return { name, spriteType, numSprites, sprites, properties };
}

/** Padded tileset metrics: 72 px cells, inner 64x64 art, 4 px padding. */
export const TILESET_CELL_PX = 72;
export const TILESET_CELL_ART_PX = 64;
export const TILESET_CELL_PADDING_PX = 4;
/** Spritebank units are 32 source px; one game tile is 64 source px. */
export const SPRITE_UNIT_PX = 32;
export const GAME_TILE_SOURCE_PX = 64;

/** Top-left source position of a tileset cell's art. */
export function tilesetCellSource(cellX: number, cellY: number): { x: number; y: number } {
  return {
    x: cellX * TILESET_CELL_PX + TILESET_CELL_PADDING_PX,
    y: cellY * TILESET_CELL_PX + TILESET_CELL_PADDING_PX,
  };
}

/** Source rectangle of a spritebank entry in pixels. */
export function spritebankSourceRect(entry: SpritebankEntry): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  return {
    x: entry.x * SPRITE_UNIT_PX,
    y: entry.y * SPRITE_UNIT_PX,
    w: entry.w * SPRITE_UNIT_PX,
    h: entry.h * SPRITE_UNIT_PX,
  };
}

export interface AreaFloorBlock {
  readonly cellX: number;
  readonly cellY: number;
  readonly width: number;
  readonly height: number;
}

/**
 * For RandomArea/AlignedArea materials Sprite0 is the block's top-left cell
 * and Sprite1 is its width/height in cells, not a second sprite. For single
 * materials the block is one cell at Sprite0. Returns null when the material
 * cannot provide an area floor block.
 */
export function areaFloorBlock(material: MaterialEntry): AreaFloorBlock | null {
  const first = material.sprites[0];
  if (first === undefined) return null;
  if (material.spriteType === 'RandomArea' || material.spriteType === 'AlignedArea') {
    const size = material.sprites[1];
    if (size === undefined) return null;
    return { cellX: first.cellX, cellY: first.cellY, width: size.cellX, height: size.cellY };
  }
  if (material.spriteType === 'single') {
    return { cellX: first.cellX, cellY: first.cellY, width: 1, height: 1 };
  }
  return null;
}

/** Connected walls use a 7-wide autotile block: three full rows plus two cells at columns 2-3 of row 3. */
export const WALL_AUTOTILE_COLUMNS = 7;
export const WALL_AUTOTILE_ROWS = 4;

export interface WallAutotileCell {
  readonly col: number;
  readonly row: number;
}

/**
 * Neighbour bitmask for autotiling: bit 0 north, bit 1 east, bit 2 south,
 * bit 3 west.
 */
export const WALL_BIT_NORTH = 1;
export const WALL_BIT_EAST = 2;
export const WALL_BIT_SOUTH = 4;
export const WALL_BIT_WEST = 8;

/**
 * Autotile cell choices per 4-bit neighbour mask, measured from the art (see
 * the part-1 report). Walls are drawn from the south: a north arm is hidden
 * behind the horizontal wall face, so a T missing south draws as a straight
 * horizontal run and a cross draws as a T with a south arm.
 */
export const WALL_AUTOTILE_CELLS: Readonly<Record<number, WallAutotileCell>> = {
  0: { col: 0, row: 2 }, // isolated post: cap-end piece, refined by eye later
  [WALL_BIT_NORTH]: { col: 0, row: 2 },
  [WALL_BIT_EAST]: { col: 1, row: 1 },
  [WALL_BIT_SOUTH]: { col: 0, row: 1 },
  [WALL_BIT_WEST]: { col: 6, row: 1 },
  [WALL_BIT_NORTH | WALL_BIT_SOUTH]: { col: 0, row: 0 },
  [WALL_BIT_EAST | WALL_BIT_WEST]: { col: 1, row: 0 },
  [WALL_BIT_NORTH | WALL_BIT_EAST]: { col: 2, row: 1 },
  [WALL_BIT_NORTH | WALL_BIT_WEST]: { col: 3, row: 1 },
  [WALL_BIT_EAST | WALL_BIT_SOUTH]: { col: 2, row: 0 },
  [WALL_BIT_SOUTH | WALL_BIT_WEST]: { col: 3, row: 0 },
  [WALL_BIT_NORTH | WALL_BIT_EAST | WALL_BIT_SOUTH]: { col: 4, row: 2 },
  [WALL_BIT_NORTH | WALL_BIT_SOUTH | WALL_BIT_WEST]: { col: 5, row: 2 },
  [WALL_BIT_EAST | WALL_BIT_SOUTH | WALL_BIT_WEST]: { col: 4, row: 0 },
  // T missing south: the north arm hides behind the horizontal wall face.
  [WALL_BIT_NORTH | WALL_BIT_EAST | WALL_BIT_WEST]: { col: 1, row: 0 },
  // Cross: the north arm hides, drawing as a T with a south arm.
  [WALL_BIT_NORTH | WALL_BIT_EAST | WALL_BIT_SOUTH | WALL_BIT_WEST]: { col: 4, row: 0 },
};
