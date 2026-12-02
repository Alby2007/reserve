import { describe, expect, it } from 'vitest';

import { DOOR_FRAME_OFFSETS, doorFrameRect } from '../packages/game/src/artState';

const registered = { x: 512, y: 0, w: 64, h: 64 };

describe('door frame extraction', () => {
  it('extracts the horizontal leaf one frame width before the registered toolbar frame', () => {
    expect(doorFrameRect(registered, DOOR_FRAME_OFFSETS.horizontal)).toEqual({
      x: 448,
      y: 0,
      w: 64,
      h: 64,
    });
  });

  it('extracts the purpose-drawn vertical leaf at the south family position', () => {
    expect(doorFrameRect(registered, DOOR_FRAME_OFFSETS.vertical)).toEqual({
      x: 64,
      y: 0,
      w: 64,
      h: 64,
    });
  });

  it('keeps the horizontal frame at the east family position the game already used', () => {
    // the previous implementation read the cell directly left of the registered frame
    expect(registered.x - DOOR_FRAME_OFFSETS.horizontal * registered.w).toBe(448);
  });

  it('returns null when a frame would fall outside the sheet', () => {
    expect(doorFrameRect({ x: 64, y: 0, w: 64, h: 64 }, DOOR_FRAME_OFFSETS.vertical)).toBeNull();
    expect(doorFrameRect({ x: 0, y: 0, w: 64, h: 64 }, DOOR_FRAME_OFFSETS.horizontal)).toBeNull();
  });

  it('preserves the registered frame row and size', () => {
    const rect = doorFrameRect({ x: 512, y: 32, w: 64, h: 64 }, DOOR_FRAME_OFFSETS.vertical);
    expect(rect?.y).toBe(32);
    expect(rect?.w).toBe(64);
    expect(rect?.h).toBe(64);
  });
});
