import { describe, expect, it } from 'vitest';

import { doorIsOpen } from '../packages/game/src/doorOpenness';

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
