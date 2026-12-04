import { describe, expect, it } from 'vitest';

import {
  FILING_CABINET_FRAMES,
  OFFICE_CHAIR_FRAMES,
  OFFICE_DESK_FRAMES,
  SAFE_FRAMES,
  SOLITARY_DOOR_FRAMES,
  TELLER_COUNTER_FRAMES,
} from '../packages/game/src/artState';

describe('frame family constants match the spritebank provenance', () => {
  it('solitary door horizontal is the registered frame itself', () => {
    expect(SOLITARY_DOOR_FRAMES.horizontal).toEqual({ dx: 0, dy: 0, w: 64, h: 64 });
  });

  it('solitary door vertical leaf sits one frame forward in the row', () => {
    expect(SOLITARY_DOOR_FRAMES.vertical).toEqual({ dx: 64, dy: 0, w: 64, h: 64 });
  });

  it('teller counter frames match the OakDesk RotateType 1 layout', () => {
    // registered south x832 y1984 (128x64); north contiguous; west reversed dims, bottom-aligned
    expect(TELLER_COUNTER_FRAMES.south).toEqual({ dx: 0, dy: 0, w: 128, h: 64 });
    expect(TELLER_COUNTER_FRAMES.north).toEqual({ dx: 128, dy: 0, w: 128, h: 64 });
    expect(TELLER_COUNTER_FRAMES.west).toEqual({ dx: 256, dy: -64, w: 64, h: 128 });
    // no east frame: east comes from mirroring west, never from rotation
    expect(TELLER_COUNTER_FRAMES).not.toHaveProperty('east');
  });

  it('filing cabinet frames match the RotateType 3 same-dimensions layout', () => {
    expect(FILING_CABINET_FRAMES.south).toEqual({ dx: 0, dy: 0, w: 64, h: 96 });
    expect(FILING_CABINET_FRAMES.north).toEqual({ dx: 64, dy: 0, w: 64, h: 96 });
    expect(FILING_CABINET_FRAMES.west).toEqual({ dx: 128, dy: 0, w: 64, h: 96 });
    expect(FILING_CABINET_FRAMES).not.toHaveProperty('east');
  });

  it('safe frames match the GuardLocker RotateType 3 same-dimensions layout', () => {
    // registered south x1344 y544 (64x96); north/west one frame-width forward each
    expect(SAFE_FRAMES.south).toEqual({ dx: 0, dy: 0, w: 64, h: 96 });
    expect(SAFE_FRAMES.north).toEqual({ dx: 64, dy: 0, w: 64, h: 96 });
    expect(SAFE_FRAMES.west).toEqual({ dx: 128, dy: 0, w: 64, h: 96 });
    // no east frame: east comes from mirroring west, never from rotation
    expect(SAFE_FRAMES).not.toHaveProperty('east');
  });
});

describe('furniture rotation frame families', () => {
  it('office chair frames are contiguous same-size squares', () => {
    // registered south x0 y1280 (64x64); north/west one frame-width forward each
    expect(OFFICE_CHAIR_FRAMES.south).toEqual({ dx: 0, dy: 0, w: 64, h: 64 });
    expect(OFFICE_CHAIR_FRAMES.north).toEqual({ dx: 64, dy: 0, w: 64, h: 64 });
    expect(OFFICE_CHAIR_FRAMES.west).toEqual({ dx: 128, dy: 0, w: 64, h: 64 });
    // no east frame: east comes from mirroring west, never from rotation
    expect(OFFICE_CHAIR_FRAMES).not.toHaveProperty('east');
  });

  it('office desk frames match the RotateType 1 family layout', () => {
    // registered south x0 y1344 (128x64); north contiguous; west reversed dims,
    // bottom-aligned one frame-height up
    expect(OFFICE_DESK_FRAMES.south).toEqual({ dx: 0, dy: 0, w: 128, h: 64 });
    expect(OFFICE_DESK_FRAMES.north).toEqual({ dx: 128, dy: 0, w: 128, h: 64 });
    expect(OFFICE_DESK_FRAMES.west).toEqual({ dx: 256, dy: -64, w: 64, h: 128 });
    expect(OFFICE_DESK_FRAMES).not.toHaveProperty('east');
  });
});
