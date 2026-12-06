import { describe, expect, it } from 'vitest';

import type { ItemFacing } from '@reserve/sim';

import { oppositeItemFacing, tellerCounterFrameFacing } from '../packages/game/src/itemVisuals';

const FACINGS: readonly ItemFacing[] = ['north', 'east', 'south', 'west'];
const OPPOSITE: Readonly<Record<ItemFacing, ItemFacing>> = {
  north: 'south',
  east: 'west',
  south: 'north',
  west: 'east',
};

describe('teller counter art facing', () => {
  it.each(FACINGS)('uses the opposite-direction frame for a %s-facing counter', (facing) => {
    expect(tellerCounterFrameFacing(facing)).toBe(OPPOSITE[facing]);
  });

  it.each(FACINGS)('oppositeItemFacing is an involution for %s', (facing) => {
    expect(oppositeItemFacing(oppositeItemFacing(facing))).toBe(facing);
  });
});
