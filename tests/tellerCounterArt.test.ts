import { describe, expect, it } from 'vitest';

import { tellerCounterFrameFacing } from '../packages/game/src/itemVisuals';

describe('teller counter art facing', () => {
  it('uses the north frame for a south-facing counter', () => {
    expect(tellerCounterFrameFacing('south')).toBe('north');
  });

  it('uses the south frame for a north-facing counter', () => {
    expect(tellerCounterFrameFacing('north')).toBe('south');
  });

  it('uses the east frame for an east-facing counter', () => {
    expect(tellerCounterFrameFacing('east')).toBe('east');
  });

  it('uses the west frame for a west-facing counter', () => {
    expect(tellerCounterFrameFacing('west')).toBe('west');
  });

  it('north/south frame selection is an involution', () => {
    expect(tellerCounterFrameFacing(tellerCounterFrameFacing('north'))).toBe('north');
    expect(tellerCounterFrameFacing(tellerCounterFrameFacing('south'))).toBe('south');
  });
});
