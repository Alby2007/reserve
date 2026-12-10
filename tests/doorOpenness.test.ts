import { describe, expect, it } from 'vitest';

import {
  doorIsOpen,
  doorSlideDirection,
  doorSlideOffsetPx,
  vaultDoorSlideProgress,
} from '../packages/game/src/doorOpenness';

describe('door openness derivation', () => {
  const door = { x: 5, y: 5 };

  it('opens for a person standing on the door tile', () => {
    expect(doorIsOpen([{ x: 5, y: 5 }], door.x, door.y)).toBe(true);
  });

  it('opens for people on orthogonally adjacent approach tiles', () => {
    expect(doorIsOpen([{ x: 5, y: 4 }], door.x, door.y)).toBe(true);
    expect(doorIsOpen([{ x: 5, y: 6 }], door.x, door.y)).toBe(true);
    expect(doorIsOpen([{ x: 4, y: 5 }], door.x, door.y)).toBe(true);
    expect(doorIsOpen([{ x: 6, y: 5 }], door.x, door.y)).toBe(true);
  });

  it('stays closed for diagonal loiterers just outside the passage', () => {
    expect(doorIsOpen([{ x: 4, y: 4 }], door.x, door.y)).toBe(false);
    expect(doorIsOpen([{ x: 6, y: 6 }], door.x, door.y)).toBe(false);
  });

  it('stays closed when everyone is further away or absent', () => {
    expect(doorIsOpen([], door.x, door.y)).toBe(false);
    expect(doorIsOpen([{ x: 5, y: 2 }], door.x, door.y)).toBe(false);
    expect(doorIsOpen([{ x: -1, y: -1 }], door.x, door.y)).toBe(false);
  });

  it('interpolated positions part-way through the passage count', () => {
    expect(doorIsOpen([{ x: 5, y: 4.6 }], door.x, door.y)).toBe(true);
  });
});

describe('door slide geometry', () => {
  it.each([
    ['vault-door', 'horizontal', { dx: -1, dy: 0 }, { dx: -32, dy: 0 }],
    ['vault-door', 'vertical', { dx: 0, dy: -1 }, { dx: 0, dy: -32 }],
    ['door', 'horizontal', { dx: 1, dy: 0 }, { dx: 32, dy: 0 }],
    ['door', 'vertical', { dx: 0, dy: -1 }, { dx: 0, dy: -32 }],
  ] as const)(
    '%s on a %s wall line slides toward its hinges',
    (doorType, orientation, unit, full) => {
      expect(doorSlideDirection(doorType, orientation)).toEqual(unit);
      expect(doorSlideOffsetPx(doorType, orientation, 1, 32)).toEqual(full);
    },
  );

  it('partial horizontal vault progress slides west proportionally', () => {
    expect(doorSlideOffsetPx('vault-door', 'horizontal', 0.5, 32)).toEqual({ dx: -16, dy: 0 });
  });

  it('partial progress slides proportionally and clamps out-of-range input', () => {
    expect(doorSlideOffsetPx('door', 'vertical', 0.5, 32)).toEqual({ dx: 0, dy: -16 });
    expect(doorSlideOffsetPx('door', 'horizontal', 0, 32)).toEqual({ dx: 0, dy: 0 });
    expect(doorSlideOffsetPx('door', 'horizontal', 1.5, 32)).toEqual({ dx: 32, dy: 0 });
    expect(doorSlideOffsetPx('vault-door', 'horizontal', 1.5, 32)).toEqual({ dx: -32, dy: 0 });
  });
});

describe('vault door slide progress', () => {
  it('rests at 0 when closed or absent and at 1 when open', () => {
    expect(vaultDoorSlideProgress(undefined, 0, 10, 6, 2)).toBe(0);
    expect(vaultDoorSlideProgress('closed', 0, 10, 6, 2)).toBe(0);
    expect(vaultDoorSlideProgress('open', 0, 10, 6, 2)).toBe(1);
  });

  it('is tick-quantized without alpha, matching the sim exactly', () => {
    expect(vaultDoorSlideProgress('opening', 10, 10, 6, 2)).toBe(0);
    expect(vaultDoorSlideProgress('opening', 10, 13, 6, 2)).toBe(0.5);
    expect(vaultDoorSlideProgress('closing', 20, 21, 6, 2)).toBe(0.5);
  });

  it('interpolates continuously between ticks when alpha is supplied', () => {
    expect(vaultDoorSlideProgress('opening', 10, 13, 6, 2, 0.5)).toBeCloseTo(3.5 / 6, 10);
    expect(vaultDoorSlideProgress('closing', 20, 20, 6, 2, 0.25)).toBeCloseTo(1 - 0.25 / 2, 10);
  });

  it('meets the phase boundaries seamlessly at alpha approaching 1', () => {
    // Final opening tick (5 of 6 elapsed) at alpha 1 reaches exactly 1, the
    // resting value of the 'open' phase the sim flips into on the next tick.
    expect(vaultDoorSlideProgress('opening', 10, 15, 6, 2, 1)).toBe(1);
    // Final closing tick reaches exactly 0, the 'closed' resting value.
    expect(vaultDoorSlideProgress('closing', 20, 21, 6, 2, 1)).toBe(0);
    // The first closing tick starts at near-1, continuous with the open rest.
    expect(vaultDoorSlideProgress('closing', 20, 20, 6, 2, 0)).toBe(1);
  });

  it('never overshoots the clamped range even with full alpha', () => {
    expect(vaultDoorSlideProgress('opening', 10, 15, 6, 2, 1)).toBeLessThanOrEqual(1);
    expect(vaultDoorSlideProgress('closing', 20, 21, 6, 2, 1)).toBeGreaterThanOrEqual(0);
  });
});
