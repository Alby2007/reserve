import { describe, expect, it } from 'vitest';

import { roomLabelScaleForZoom, roomLabelScreenFontSizePx } from '../packages/game/src/roomLabels';

describe('room label scaling', () => {
  it('keeps label font size at least 12 px on screen at the fitted default zoom', () => {
    const defaultZoom = 0.5688756510416666;
    expect(roomLabelScaleForZoom(defaultZoom)).toBeGreaterThan(1);
    expect(roomLabelScreenFontSizePx(defaultZoom)).toBeGreaterThanOrEqual(12);
    expect(roomLabelScreenFontSizePx(1)).toBeGreaterThanOrEqual(12);
  });
});
