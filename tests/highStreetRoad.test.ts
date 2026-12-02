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
  pavementWest: Tag;
  asphalt: Tag[];
  pavementPlain: Tag;
} {
  const tag = (name: string): Tag => ({ tag: name });
  const tags: Record<string, Tag> = {
    pw: tag('pavement-west'),
    ew: tag('edge-west'),
    a0: tag('asphalt0'),
    a1: tag('asphalt1'),
    cl: tag('centreline'),
    ee: tag('edge-east'),
    pl: tag('plain'),
  };
  return {
    tags,
    pavementWest: tags['pw']!,
    edgeLineWest: tags['ew']!,
    asphalt: [tags['a0']!, tags['a1']!],
    centreline: tags['cl']!,
    edgeLineEast: tags['ee']!,
    pavementPlain: tags['pl']!,
  } as unknown as RoadArt & {
    tags: Record<string, Tag>;
    pavementWest: Tag;
    asphalt: Tag[];
    pavementPlain: Tag;
  };
}

describe('decorative high street road', () => {
  it('composes eight columns west to east as pavement, edge lines, lanes and centreline', () => {
    const art = fakeArt();
    expect(ROAD_COLUMN_COUNT).toBe(8);
    expect(roadTextureAt(art, 0, 0)).toBe(art.pavementWest);
    expect(roadTextureAt(art, 1, 0)).toBe(art.edgeLineWest);
    expect(roadTextureAt(art, 3, 0)).toBe(art.centreline);
    expect(roadTextureAt(art, 5, 0)).toBe(art.edgeLineEast);
    expect(roadTextureAt(art, 6, 0)).toBe(art.pavementPlain);
  });

  it('renders both east pavement columns as one continuous kerb-free slab', () => {
    // No kerbed piece on the sheet shares the plain slab's vertical shading
    // geometry, so the east kerb is dropped: columns 6 and 7 are the same
    // plain slab, never the kerbed west piece — continuity over kerb detail.
    const art = fakeArt();
    for (const row of [0, 1, 9, 17]) {
      expect(roadTextureAt(art, 7, row)).toBe(art.pavementPlain);
      expect(roadTextureAt(art, 6, row)).toBe(art.pavementPlain);
      expect(roadTextureAt(art, 6, row)).not.toBe(art.pavementWest);
    }
  });

  it('resolves every pavement column to one uniform texture down the whole length', () => {
    // PA's pavement is uniform repetitive slabs: the sheet's variants differ
    // in vertical shading orientation, so per-row scatter read as vertically
    // misaligned slabs. Each pavement column must resolve to a single
    // texture regardless of row — uniformity is the alignment fix.
    const art = fakeArt();
    for (const column of [0, 6, 7]) {
      const picks = new Set(
        Array.from(
          { length: 42 },
          (_, row) => roadTextureAt(art, column, row) as unknown as object,
        ),
      );
      expect(picks.size).toBe(1);
    }
    // The kerbed west pavement stays a distinct piece; the two east columns
    // are deliberately one continuous slab.
    expect(roadTextureAt(art, 0, 0)).not.toBe(roadTextureAt(art, 6, 0));
    expect(roadTextureAt(art, 6, 0)).toBe(roadTextureAt(art, 7, 0));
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
    // Kerb cell (12,7) is the one kerbed variant whose vertical shading
    // orientation matches the plain family — measured by brightness-profile
    // cross-correlation; plain cell (10,6) is its best-matching kerb-free
    // partner. See the ROAD_CELLS provenance comment.
    expect(ROAD_CELLS.kerbPavement).toEqual([12, 7]);
    expect(ROAD_CELLS.edgeLineWest).toEqual([17, 6]);
    expect(ROAD_CELLS.edgeLineEast).toEqual([18, 6]);
    expect(ROAD_CELLS.centreline).toEqual([19, 6]);
    expect(ROAD_CELLS.asphalt).toEqual([
      [15, 6],
      [16, 6],
      [15, 7],
      [16, 7],
    ]);
    expect(ROAD_CELLS.plainPavement).toEqual([10, 6]);
    // No overlap: the plain continuation must never reuse the kerbed cell.
    expect(ROAD_CELLS.plainPavement).not.toEqual(ROAD_CELLS.kerbPavement);
  });

  it('mirrors only the west kerb pavement, never the line pieces', () => {
    // The centreline dash and edge lines are orientation-neutral vertically;
    // the east pavement no longer carries a kerbed piece at all. Pin the
    // asymmetry: east and west edge lines are separate textures.
    expect(roadTextureAt(fakeArt(), 1, 3)).not.toBe(roadTextureAt(fakeArt(), 5, 3));
  });
});
