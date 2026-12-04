import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  areaFloorBlock,
  parseMaterials,
  parseSpritebank,
  spritebankSourceRect,
  tilesetCellSource,
  WALL_AUTOTILE_CELLS,
  type MaterialEntry,
} from '../packages/game/src/artFormat';
import { cellCopyArgs, floorTextureAt, wallTextureAt } from '../packages/game/src/artState';

// All fixtures below are invented for the tests; nothing is copied from the
// owner's local game files.

const SPRITEBANK_FIXTURE = [
  'BEGIN Sprites Count 2',
  '  BEGIN "[i 0]" Name CounterSprite x 1.5 y 2.5 w 4 h 2 RotateType 1 TopAligned true END',
  '\tBEGIN "[i 1]" Name OddSprite x 0 y 0 w 2 h 2 RotateType 0 TopAligned false END',
  'END',
  'BEGIN Markers Count 1',
  '  BEGIN "[i 0]" Name ShouldBeIgnored x 9 y 9 w 1 h 1 RotateType 0 TopAligned false END',
  'END',
].join('\r\n');

describe('parseSpritebank', () => {
  it('parses CRLF sprite lines with uneven whitespace', () => {
    const entries = parseSpritebank(SPRITEBANK_FIXTURE);
    expect(entries).toHaveLength(2);
    const first = entries[0];
    expect(first?.name).toBe('CounterSprite');
    expect(first?.x).toBe(1.5);
    expect(first?.y).toBe(2.5);
    expect(first?.w).toBe(4);
    expect(first?.h).toBe(2);
    expect(first?.rotateType).toBe(1);
    expect(first?.topAligned).toBe(true);
  });

  it('ignores the markers section', () => {
    const entries = parseSpritebank(SPRITEBANK_FIXTURE);
    expect(entries.some((entry) => entry.name === 'ShouldBeIgnored')).toBe(false);
  });

  it('handles names without spaces as single tokens', () => {
    const entries = parseSpritebank(SPRITEBANK_FIXTURE);
    expect(entries[1]?.name).toBe('OddSprite');
  });

  it('computes source rectangles in 32 px units', () => {
    const entries = parseSpritebank(SPRITEBANK_FIXTURE);
    expect(spritebankSourceRect(entries[0]!)).toEqual({ x: 48, y: 80, w: 128, h: 64 });
  });
});

const MATERIALS_FIXTURE = `BEGIN Material
        Name  TestGrass
        SpriteType  RandomArea
        NumSprites  2
        BEGIN Sprite0 x 3 y 4 END
        BEGIN Sprite1 x 4 y 3 END
        ConstructionTime  0.5
END
BEGIN Material
  Name  TestMarble
      BEGIN Sprite0 x 10 y 20 END
END
   BEGIN Material
\t\tName  TestWall
\t\tSpriteType  Connected
\t\tNumSprites  1
\t\tBEGIN Sprite0 x 1 y 1 END
   END
BEGIN Material
    Name  TestCarpet
    SpriteType  AlignedArea
    NumSprites  2
    BEGIN Sprite0 x 5 y 6 END
    BEGIN Sprite1 x 2 y 2 END
END`;

describe('parseMaterials', () => {
  const entries = parseMaterials(MATERIALS_FIXTURE);

  it('parses blocks with uneven indentation and nested one-line entries', () => {
    expect(entries.map((entry) => entry.name)).toEqual([
      'TestGrass',
      'TestMarble',
      'TestWall',
      'TestCarpet',
    ]);
  });

  it('reads sprite coordinates and types', () => {
    const grass = entries[0]!;
    expect(grass.spriteType).toBe('RandomArea');
    expect(grass.numSprites).toBe(2);
    expect(grass.sprites[0]).toEqual({ cellX: 3, cellY: 4 });
    expect(grass.sprites[1]).toEqual({ cellX: 4, cellY: 3 });
    expect(entries[2]?.spriteType).toBe('Connected');
  });

  it('treats materials without SpriteType as single-cell', () => {
    expect(entries[1]?.spriteType).toBe('single');
  });

  it('handles LF-only input as well as CRLF', () => {
    const crlf = parseMaterials(MATERIALS_FIXTURE.replace(/\n/g, '\r\n'));
    expect(crlf).toHaveLength(4);
  });
});

describe('areaFloorBlock', () => {
  const entries = parseMaterials(MATERIALS_FIXTURE);
  const byName = (name: string): MaterialEntry => entries.find((e) => e.name === name)!;

  it('uses Sprite1 as width and height for RandomArea', () => {
    expect(areaFloorBlock(byName('TestGrass'))).toEqual({
      cellX: 3,
      cellY: 4,
      width: 4,
      height: 3,
    });
  });

  it('uses Sprite1 as width and height for AlignedArea', () => {
    expect(areaFloorBlock(byName('TestCarpet'))).toEqual({
      cellX: 5,
      cellY: 6,
      width: 2,
      height: 2,
    });
  });

  it('is a single cell when there is no SpriteType', () => {
    expect(areaFloorBlock(byName('TestMarble'))).toEqual({
      cellX: 10,
      cellY: 20,
      width: 1,
      height: 1,
    });
  });

  it('returns null for connected materials', () => {
    expect(areaFloorBlock(byName('TestWall'))).toBeNull();
  });
});

describe('tilesetCellSource', () => {
  it('offsets by the 4 px padding inside 72 px cells', () => {
    expect(tilesetCellSource(0, 0)).toEqual({ x: 4, y: 4 });
    expect(tilesetCellSource(2, 3)).toEqual({ x: 2 * 72 + 4, y: 3 * 72 + 4 });
  });
});

describe('autotile cell choice', () => {
  it('has a cell for every one of the 16 neighbour masks', () => {
    for (let mask = 0; mask < 16; mask += 1) {
      expect(WALL_AUTOTILE_CELLS[mask], `mask ${mask}`).toBeDefined();
    }
  });

  it('keeps cells inside the 7-wide, 4-row block', () => {
    for (const cell of Object.values(WALL_AUTOTILE_CELLS)) {
      expect(cell.col).toBeGreaterThanOrEqual(0);
      expect(cell.col).toBeLessThan(7);
      expect(cell.row).toBeGreaterThanOrEqual(0);
      expect(cell.row).toBeLessThan(4);
    }
  });

  it('maps straight runs and corners consistently', () => {
    expect(WALL_AUTOTILE_CELLS[0b0101]).toEqual({ col: 0, row: 0 }); // north+south vertical
    expect(WALL_AUTOTILE_CELLS[0b1010]).toEqual({ col: 1, row: 0 }); // east+west horizontal
    expect(WALL_AUTOTILE_CELLS[0b0110]).toEqual({ col: 2, row: 0 }); // east+south corner
  });

  it('collapses hidden north arms per the perspective', () => {
    // T missing south draws as a horizontal run; cross draws as a T with a south arm.
    expect(WALL_AUTOTILE_CELLS[0b1011]).toEqual(WALL_AUTOTILE_CELLS[0b1010]);
    expect(WALL_AUTOTILE_CELLS[0b1111]).toEqual(WALL_AUTOTILE_CELLS[0b1110]);
  });
});

describe('floor cell picking fallback shapes', () => {
  it('floorTextureAt wraps positions by the block size', () => {
    const fakeTexture = (label: string): object => ({ label });
    const floor = {
      cells: [
        [fakeTexture('a'), fakeTexture('b')],
        [fakeTexture('c'), fakeTexture('d')],
      ],
      width: 2,
      height: 2,
    } as never;
    expect((floorTextureAt(floor, 0, 0) as never as { label: string }).label).toBe('a');
    expect((floorTextureAt(floor, 1, 0) as never as { label: string }).label).toBe('b');
    expect((floorTextureAt(floor, 0, 1) as never as { label: string }).label).toBe('c');
    expect((floorTextureAt(floor, 3, 5) as never as { label: string }).label).toBe(
      (floorTextureAt(floor, 1, 1) as never as { label: string }).label,
    );
    expect((floorTextureAt(floor, -1, 0) as never as { label: string }).label).toBe('b');
  });

  it('wallTextureAt falls back to the mask-0 cell for unknown masks', () => {
    const zero = { label: 'zero' };
    const wall = { cells: { 0: zero } } as never;
    expect(wallTextureAt(wall, 0) as never).toBe(zero);
    expect(wallTextureAt(wall, 99) as never).toBe(zero);
  });
});

describe('art tile drawing regression', () => {
  it('copies exactly one 64x64 cell into the tile texture, never the sheet', () => {
    // Regression for the pixi fill+matrix bug: tiles sampled the whole sheet.
    // The copy must read a single padded cell and write it at full size.
    for (const [cellX, cellY] of [
      [0, 0],
      [2, 3],
      [13, 51],
    ] as const) {
      const args = cellCopyArgs(cellX, cellY);
      expect(args.sw).toBe(64);
      expect(args.sh).toBe(64);
      expect(args.dw).toBe(64);
      expect(args.dh).toBe(64);
      expect(args.sx).toBe(cellX * 72 + 4);
      expect(args.sy).toBe(cellY * 72 + 4);
    }
  });

  it('renderer draws art tiles through sprites, not graphics texture fills', () => {
    // pixi's local texture space ignores texture frames when filling shapes,
    // which caused the whole-sheet sampling. Art tiles must go through Sprite.
    const source = fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../packages/game/src/worldRenderer.ts',
      ),
      'utf-8',
    );
    expect(source).not.toMatch(/\.fill\(\{\s*texture/);
    expect(source).toContain('new Sprite()');
    expect(source).toContain('sprite.texture = artTexture');
  });

  it('renderer composites door leaves over the doorway floor', () => {
    // Door leaves are mostly transparent, so drawing them as the tile texture
    // would erase the floor underneath. They must overlay on top of the
    // floor treatment, in both wall orientations.
    const source = fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../packages/game/src/worldRenderer.ts',
      ),
      'utf-8',
    );
    expect(source).toContain('doorSprites');
    expect(source).toContain('doorOrientation');
    expect(source).toContain('doorArt.horizontal');
    expect(source).toContain('doorArt.vertical');
  });
  it('renderer draws chairs, desks and filing cabinets from item art', () => {
    const source = fs.readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../packages/game/src/worldRenderer.ts',
      ),
      'utf-8',
    );
    // The exact art lookups live in the shared itemArtSprite helper — used by
    // both the in-world redraw and the translucent placement ghost, so the two
    // can never diverge.
    expect(source).toContain('itemArt.chair');
    expect(source).toContain('itemArt.desk');
    expect(source).toContain('itemArt.filingCabinet');
    expect(source).toContain('itemArt.safe');
    expect(source).toContain('itemArtSprite(itemArt, item.type, item.facing, item.x, item.y)');
    expect(source).toMatch(/setArt[\s\S]*this\.redrawItems\(\)/);
  });
});
