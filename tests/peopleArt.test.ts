import { describe, expect, it, vi } from 'vitest';

import { loadGameArt } from '../packages/game/src/artState';
import type { ArtCatalog } from '../packages/game/src/artCatalog';
import {
  parsePeoplePicks,
  peopleFrameTexture,
  peoplePickSource,
} from '../packages/game/src/peopleArt';
import {
  cosmeticPeopleLookIndex,
  facingFromMotion,
  oppositePersonFacing,
  PEOPLE_SPRITE_SCALE,
  peopleFrameForFacing,
  peopleSpriteLayout,
  personBadgeColour,
  stablePeopleLookIndex,
} from '../packages/game/src/peopleVisuals';

// Every coordinate in these fixtures is invented for validation testing; none
// is copied from the owner's local picks file.
const VALID_PICKS = JSON.stringify({
  sheet: 'invented-sheet.png',
  cellPx: 64,
  frames: ['front', 'back', 'side', 'front-alt'],
  roles: {
    teller: [[3, 5]],
    'loan-officer': [[7, 9]],
    customer: [
      [11, 13],
      [15, 17],
    ],
  },
});

describe('parsePeoplePicks', () => {
  it('parses a valid picks file whose frames field is the owner file label list', () => {
    const parsed = parsePeoplePicks(VALID_PICKS);
    expect(parsed?.sheet).toBe('invented-sheet.png');
    expect(parsed?.cellPx).toBe(64);
    expect(parsed?.frames).toBe(4);
    expect(parsed?.roles.teller).toHaveLength(1);
    expect(parsed?.roles['loan-officer']).toHaveLength(1);
    expect(parsed?.roles.customer).toHaveLength(2);
  });

  it('also accepts the numeric frame-count form', () => {
    const parsed = parsePeoplePicks(
      VALID_PICKS.replace('"frames":["front","back","side","front-alt"]', '"frames":4'),
    );
    expect(parsed?.frames).toBe(4);
  });

  it('returns null when the file is missing or malformed', () => {
    expect(parsePeoplePicks(null)).toBeNull();
    expect(parsePeoplePicks('not json')).toBeNull();
    expect(parsePeoplePicks('{}')).toBeNull();
    expect(
      parsePeoplePicks(JSON.stringify({ sheet: 'x', cellPx: 64, frames: 3, roles: {} })),
    ).toBeNull();
  });

  it('drops malformed and out-of-bounds entries with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const parsed = parsePeoplePicks(
        JSON.stringify({
          sheet: 'invented-sheet.png',
          cellPx: 64,
          frames: 4,
          roles: {
            teller: [
              [3, 5],
              [29, 0],
              [-1, 0],
              ['x', 0],
            ],
            'loan-officer': [[0, 32]],
            customer: [],
          },
        }),
      );
      expect(parsed?.roles.teller).toEqual([[3, 5]]);
      expect(parsed?.roles['loan-officer']).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'people picks: ignored 4 malformed or out-of-bounds entries',
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe('parsePeoplePicks pixel-form picks', () => {
  it('accepts cell and pixel forms in the same list and keeps them in order', () => {
    const parsed = parsePeoplePicks(
      JSON.stringify({
        sheet: 'people.png',
        cellPx: 64,
        frames: 4,
        roles: {
          'customer-everyday': [[3, 5], { sheet: 'objects_d11_2.png', x: 832, y: 2784 }, [7, 9]],
        },
      }),
    );
    expect(parsed?.roles['customer-everyday']).toEqual([
      [3, 5],
      { sheet: 'objects_d11_2.png', x: 832, y: 2784 },
      [7, 9],
    ]);
  });

  it('drops a pixel pick naming a sheet the dev server cannot serve', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const parsed = parsePeoplePicks(
        JSON.stringify({
          sheet: 'people.png',
          cellPx: 64,
          frames: 4,
          roles: {
            'customer-everyday': [{ sheet: 'invented-no-such-sheet.png', x: 0, y: 0 }, [3, 5]],
          },
        }),
      );
      expect(parsed?.roles['customer-everyday']).toEqual([[3, 5]]);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('drops a pixel pick whose four frames run off its sheet, using the real sheet size', () => {
    // objects_d11_2.png is really 4096 px square: four 64 px frames fit only
    // when x + 256 <= 4096 and y + 64 <= 4096. The boundary entries are exact.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const parsed = parsePeoplePicks(
        JSON.stringify({
          sheet: 'people.png',
          cellPx: 64,
          frames: 4,
          roles: {
            'customer-everyday': [
              { sheet: 'objects_d11_2.png', x: 3840, y: 4032 },
              { sheet: 'objects_d11_2.png', x: 3841, y: 0 },
              { sheet: 'objects_d11_2.png', x: 0, y: 4033 },
              { sheet: 'objects_d11_2.png', x: -1, y: 0 },
              { sheet: 'objects_d11_2.png', x: 832.5, y: 0 },
            ],
          },
        }),
      );
      expect(parsed?.roles['customer-everyday']).toEqual([
        { sheet: 'objects_d11_2.png', x: 3840, y: 4032 },
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'people picks: ignored 4 malformed or out-of-bounds entries',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('an old file with only cell entries parses to exactly the same picks as before', () => {
    // The pre-pixel parser passed cell pairs through verbatim; the regression
    // risk is normalising them into another shape. Both customer split lists
    // and the staff roles are exercised so nothing can special-case one role.
    const parsed = parsePeoplePicks(VALID_PICKS);
    expect(parsed?.roles.teller).toEqual([[3, 5]]);
    expect(parsed?.roles['loan-officer']).toEqual([[7, 9]]);
    expect(parsed?.roles.customer).toEqual([
      [11, 13],
      [15, 17],
    ]);
    expect(parsed?.roles['customer-everyday']).toEqual([]);
    expect(parsed?.roles['customer-smart']).toEqual([]);
  });

  it('resolves cell picks against the file sheet and pixel picks against their own', () => {
    const parsed = parsePeoplePicks(
      JSON.stringify({
        sheet: 'people.png',
        cellPx: 64,
        frames: 4,
        roles: {
          'customer-everyday': [[3, 5], { sheet: 'objects_d11_2.png', x: 832, y: 2784 }],
        },
      }),
    );
    const picks = parsed?.roles['customer-everyday'] ?? [];
    expect(peoplePickSource(parsed!, picks[0]!)).toEqual({
      sheet: 'people.png',
      xPx: 192,
      yPx: 320,
    });
    expect(peoplePickSource(parsed!, picks[1]!)).toEqual({
      sheet: 'objects_d11_2.png',
      xPx: 832,
      yPx: 2784,
    });
  });
});

describe('people frame texture cache keys', () => {
  // The texture path copies through a canvas; with no real DOM the 2d context
  // is null and the texture is blank, but cache identity is what these tests
  // measure — the key decides sharing, not the pixels.
  function stubDocument(): void {
    (globalThis as Record<string, unknown>)['document'] = {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    };
  }

  it('two picks at the same position on different sheets get different textures', () => {
    stubDocument();
    const image = {} as HTMLImageElement;
    const first = peopleFrameTexture('people.png', image, 64, 832, 2784, 0);
    const second = peopleFrameTexture('objects_d11_2.png', image, 64, 832, 2784, 0);
    expect(first).not.toBe(second);
  });

  it('the same pick on the same sheet reuses one texture, and frames differ', () => {
    stubDocument();
    const image = {} as HTMLImageElement;
    const first = peopleFrameTexture('objects_d11_2.png', image, 64, 832, 2784, 0);
    expect(peopleFrameTexture('objects_d11_2.png', image, 64, 832, 2784, 0)).toBe(first);
    expect(peopleFrameTexture('objects_d11_2.png', image, 64, 832, 2784, 1)).not.toBe(first);
    expect(peopleFrameTexture('objects_d11_2.png', image, 64, 896, 2784, 0)).not.toBe(first);
  });
});

describe('stable people look choice', () => {
  it('chooses the same in-range look for the same id every time', () => {
    const first = stablePeopleLookIndex('customer-test-17', 33);
    expect(first).not.toBeNull();
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(33);
    expect(stablePeopleLookIndex('customer-test-17', 33)).toBe(first);
  });

  it('changes only with the id or available look count, never wall-clock randomness', () => {
    expect(stablePeopleLookIndex('customer-test-17', 33)).toBe(
      stablePeopleLookIndex('customer-test-17', 33),
    );
    expect(stablePeopleLookIndex('customer-test-17', 0)).toBeNull();
  });

  it('maps a stored cosmetic look deterministically into the available sprite range', () => {
    expect(cosmeticPeopleLookIndex(0, 4)).toBe(0);
    expect(cosmeticPeopleLookIndex(1, 4)).toBe(1);
    expect(cosmeticPeopleLookIndex(5, 4)).toBe(1);
    expect(cosmeticPeopleLookIndex(0xffffffff, 4)).toBe(3);
    expect(cosmeticPeopleLookIndex(7, 0)).toBeNull();
    expect(cosmeticPeopleLookIndex(-1, 4)).toBeNull();
  });
});

describe('people facing from motion', () => {
  it('uses front for south movement and back for north movement', () => {
    expect(facingFromMotion('west', 4, 4, 4, 5)).toBe('south');
    expect(facingFromMotion('south', 4, 4, 4, 3)).toBe('north');
  });

  it('uses the side frame for east and west movement', () => {
    expect(facingFromMotion('south', 4, 4, 5, 4)).toBe('east');
    expect(facingFromMotion('south', 4, 4, 3, 4)).toBe('west');
  });

  it('keeps the previous facing when stationary', () => {
    expect(facingFromMotion('west', 4, 4, 4, 4)).toBe('west');
    expect(facingFromMotion('north', 4, 4, 4, 4)).toBe('north');
  });

  it('faces seated staff across the workstation rather than towards its staff side', () => {
    expect(oppositePersonFacing('east')).toBe('west');
    expect(oppositePersonFacing('west')).toBe('east');
    expect(oppositePersonFacing('north')).toBe('south');
    expect(oppositePersonFacing('south')).toBe('north');
  });

  it('uses the left-facing side frame unflipped west and mirrored east', () => {
    expect(peopleFrameForFacing('west')).toEqual({ frameIndex: 2, mirrored: false });
    expect(peopleFrameForFacing('east')).toEqual({ frameIndex: 2, mirrored: true });
    expect(peopleFrameForFacing('south').frameIndex).toBe(0);
    expect(peopleFrameForFacing('north').frameIndex).toBe(1);
  });
});

describe('people sprite tile layout', () => {
  it('defaults to the enlarged 1.4 scale centred horizontally and bottom-aligned', () => {
    const layout = peopleSpriteLayout({ frameIndex: 0, mirrored: false }, 64, 64, 32);
    expect(PEOPLE_SPRITE_SCALE).toBe(1.4);
    expect(layout.scale).toBeCloseTo(0.7);
    expect(layout.x).toBeCloseTo(-6.4);
    expect(layout.y).toBeCloseTo(-12.8);
    expect(layout.mirrored).toBe(false);
  });

  it('uses the same bottom-centre box for front, back and unmirrored side frames', () => {
    // Invented non-square texture and tile dimensions make the centre/bottom arithmetic explicit.
    const choices = [
      peopleFrameForFacing('south'),
      peopleFrameForFacing('north'),
      peopleFrameForFacing('west'),
    ];
    for (const choice of choices) {
      const layout = peopleSpriteLayout(choice, 50, 80, 40, 1.5);
      expect(layout.scale).toBeCloseTo(1.2);
      expect(layout.x).toBeCloseTo(-10);
      expect(layout.y).toBeCloseTo(-56);
      expect(layout.mirrored).toBe(false);
    }
  });

  it('compensates mirrored side frames so their rendered box stays on the same tile column', () => {
    const unmirrored = peopleSpriteLayout({ frameIndex: 2, mirrored: false }, 50, 80, 40, 1.5);
    const mirrored = peopleSpriteLayout({ frameIndex: 2, mirrored: true }, 50, 80, 40, 1.5);
    const width = 50 * mirrored.scale;

    expect(mirrored.scale).toBeCloseTo(1.2);
    expect(mirrored.x).toBeCloseTo(50);
    expect(mirrored.y).toBeCloseTo(unmirrored.y);
    expect(mirrored.mirrored).toBe(true);
    // With a negative x scale the rendered image extends left from x.
    expect(mirrored.x - width).toBeCloseTo(unmirrored.x);
    expect(mirrored.x - width / 2).toBeCloseTo(20);
  });
});

describe('people fallback and role colours', () => {
  it('keeps people unavailable in game art when the whole local art folder is absent', () => {
    const emptyCatalog: ArtCatalog = {
      folderPresent: false,
      tileset: null,
      sheets: { objects: null, objects_d11: null, objects_d11_2: null },
      materials: [],
      spritebanks: { objects: [], objects_d11: [], objects_d11_2: [] },
      missingFiles: [],
      people: {},
      peopleSheets: {},
      peoplePicks: null,
    };
    const art = loadGameArt(emptyCatalog, {
      ground: 'Dirt',
      indoor: 'WoodenFloor',
      wall: 'BrickWall',
    });
    expect(art.people).toBeNull();
  });

  it('preserves the semantic colours formerly carried by the whole-person circles', () => {
    expect(personBadgeColour('staff', 'teller', null)).toBe(0x2563eb);
    expect(personBadgeColour('staff', 'loan-officer', null)).toBe(0x7c3aed);
    expect(personBadgeColour('customer', null, 'loan')).toBe(0x10b981);
    expect(personBadgeColour('customer', null, 'cash-draw')).toBe(0xf97316);
  });
});
