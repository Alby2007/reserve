import { describe, expect, it } from 'vitest';
import {
  ROAD_CELLS,
  ROAD_COLUMN_COUNT,
  roadTextureAt,
  type RoadArt,
} from '../packages/game/src/artState';

type Tag = { tag: string };

function fakeArt(): RoadArt & {
  tags: Record<string, Tag>;
  pavementWest: Tag[];
  asphalt: Tag[];
  pavementEast: Tag[];
} {
  const tag = (name: string): Tag => ({ tag: name });
  const tags: Record<string, Tag> = {
    pw0: tag('pw0'),
    pw1: tag('pw1'),
    ew: tag('edge-west'),
    a0: tag('asphalt0'),
    a1: tag('asphalt1'),
    cl: tag('centreline'),
    ee: tag('edge-east'),
    pe0: tag('pe0'),
    pe1: tag('pe1'),
    pl0: tag('plain0'),
    pl1: tag('plain1'),
  };
  return {
    tags,
    pavementWest: [tags['pw0']!, tags['pw1']!],
    edgeLineWest: tags['ew']!,
    asphalt: [tags['a0']!, tags['a1']!],
    centreline: tags['cl']!,
    edgeLineEast: tags['ee']!,
    pavementEast: [tags['pe0']!, tags['pe1']!],
    pavementPlain: [tags['pl0']!, tags['pl1']!],
  } as unknown as RoadArt & {
    tags: Record<string, Tag>;
    pavementWest: Tag[];
    asphalt: Tag[];
    pavementEast: Tag[];
    pavementPlain: Tag[];
  };
}

describe('decorative high street road', () => {
  it('composes eight columns west to east as pavement, edge lines, lanes and centreline', () => {
    const art = fakeArt();
    expect(ROAD_COLUMN_COUNT).toBe(8);
    expect(art.pavementWest).toContainEqual(roadTextureAt(art, 0, 0));
    expect(roadTextureAt(art, 1, 0)).toBe(art.edgeLineWest);
    expect(roadTextureAt(art, 3, 0)).toBe(art.centreline);
    expect(roadTextureAt(art, 5, 0)).toBe(art.edgeLineEast);
    expect([art.pavementEast[0], art.pavementEast[1]]).toContainEqual(roadTextureAt(art, 6, 0));
  });

  it('continues the plot-side pavement with kerb-free plain slabs, never kerbed pieces', () => {
    const art = fakeArt();
    // Column 7 sits mid-pavement against the plot edge: plain slab variants
    // only, and disjoint from the kerbed east-pavement set it adjoins.
    for (const row of [0, 1, 9, 17]) {
      expect(art.pavementPlain).toContainEqual(roadTextureAt(art, 7, row));
      expect(art.pavementEast).not.toContainEqual(roadTextureAt(art, 7, row));
      expect(art.pavementWest).not.toContainEqual(roadTextureAt(art, 7, row));
    }
    const picks = new Set(
      Array.from({ length: 18 }, (_, row) => roadTextureAt(art, 7, row) as unknown as object),
    );
    expect(picks.size).toBeGreaterThan(1);
  });

  it('keeps the edge-line and centreline columns consistent down every row', () => {
    const art = fakeArt();
    for (const row of [0, 1, 2, 7, 40, 41]) {
      expect(roadTextureAt(art, 1, row)).toBe(art.edgeLineWest);
      expect(roadTextureAt(art, 3, row)).toBe(art.centreline);
      expect(roadTextureAt(art, 5, row)).toBe(art.edgeLineEast);
    }
  });

  it('scatters lane asphalt variants across rows so the strip is not one repeated tile', () => {
    const art = fakeArt();
    const picks = new Set(
      Array.from({ length: 42 }, (_, row) => roadTextureAt(art, 2, row) as unknown as object),
    );
    expect(picks.size).toBeGreaterThan(1);
    for (const row of [0, 5, 17]) {
      expect(art.asphalt).toContainEqual(roadTextureAt(art, 2, row));
      expect(art.asphalt).toContainEqual(roadTextureAt(art, 4, row));
    }
  });

  it('rejects columns outside the road', () => {
    const art = fakeArt();
    expect(() => roadTextureAt(art, -1, 0)).toThrow();
    expect(() => roadTextureAt(art, 8, 0)).toThrow();
  });

  it('pins the tileset cell coordinates for the extracted road pieces', () => {
    // Kerb-edged pavement variants (the sheet's only kerb orientation, facing
    // east) and the asphalt family layout; see the RoadArt provenance comment.
    expect(ROAD_CELLS.kerbPavement).toEqual([
      [13, 6],
      [14, 6],
      [12, 7],
      [13, 7],
      [14, 7],
    ]);
    expect(ROAD_CELLS.edgeLineWest).toEqual([17, 6]);
    expect(ROAD_CELLS.edgeLineEast).toEqual([18, 6]);
    expect(ROAD_CELLS.centreline).toEqual([19, 6]);
    expect(ROAD_CELLS.asphalt).toEqual([
      [15, 6],
      [16, 6],
      [15, 7],
      [16, 7],
    ]);
    expect(ROAD_CELLS.plainPavement).toEqual([
      [10, 6],
      [11, 6],
      [12, 6],
      [10, 7],
      [11, 7],
    ]);
    // No overlap: the plain continuation must never reuse kerbed cells.
    const kerbed = new Set(ROAD_CELLS.kerbPavement.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of ROAD_CELLS.plainPavement) {
      expect(kerbed.has(`${x},${y}`)).toBe(false);
    }
  });

  it('mirrors only the pavement for the east side, never the line pieces', () => {
    // The centreline dash and edge lines are orientation-neutral vertically;
    // mirroring is confined to the kerb pavement. Pin the asymmetry: west and
    // east pavements are separate texture sets, lines are single textures.
    const art = fakeArt();
    expect(art.pavementWest).not.toBe(art.pavementEast);
    expect(roadTextureAt(art, 1, 3)).not.toBe(roadTextureAt(art, 5, 3));
  });
});
