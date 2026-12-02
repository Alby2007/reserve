import { describe, expect, it } from 'vitest';

import {
  dimensionLabelsForCommand,
  EDGE_LABEL_OFFSET_TILES,
  LINE_LABEL_OFFSET_TILES,
} from '../packages/game/src/dimensionLabels';
import { DIMENSION_LABEL_FONT_SIZE_PX } from '../packages/game/src/worldRenderer';

describe('dimension labels for drag previews', () => {
  it('centres the width on the top edge and the height on the right edge only', () => {
    const labels = dimensionLabelsForCommand({
      type: 'build.foundation',
      x: 3,
      y: 4,
      width: 5,
      height: 2,
    });
    expect(labels).toEqual([
      { text: '5m', x: 5.5, y: 4 - EDGE_LABEL_OFFSET_TILES },
      { text: '2m', x: 8 + EDGE_LABEL_OFFSET_TILES, y: 5 },
    ]);
  });

  it('covers every rectangle drag command uniformly', () => {
    for (const type of [
      'build.foundation',
      'build.floor',
      'build.demolish',
      'build.bulldoze',
    ] as const) {
      const labels = dimensionLabelsForCommand({ type, x: 0, y: 0, width: 4, height: 3 });
      expect(labels.map((label) => label.text).sort()).toEqual(['3m', '4m']);
    }
  });

  it('suppresses labels on a 1x1 drag', () => {
    expect(
      dimensionLabelsForCommand({ type: 'build.foundation', x: 2, y: 2, width: 1, height: 1 }),
    ).toEqual([]);
  });

  it('keeps both labels on a 1-wide strip', () => {
    const labels = dimensionLabelsForCommand({
      type: 'build.floor',
      x: 0,
      y: 0,
      width: 1,
      height: 6,
    });
    expect(labels.map((label) => label.text).sort()).toEqual(['1m', '6m']);
  });

  it('labels a horizontal wall line at its midpoint, offset perpendicular', () => {
    const labels = dimensionLabelsForCommand({
      type: 'build.wall',
      from: { x: 2, y: 5 },
      to: { x: 7, y: 5 },
    });
    expect(labels).toHaveLength(1);
    expect(labels[0]).toEqual({
      text: '6m',
      x: 5,
      y: 5.5 - LINE_LABEL_OFFSET_TILES,
    });
  });

  it('labels a vertical wall line with the perpendicular offset flipped', () => {
    const labels = dimensionLabelsForCommand({
      type: 'build.wall',
      from: { x: 4, y: 1 },
      to: { x: 4, y: 5 },
    });
    expect(labels).toHaveLength(1);
    expect(labels[0]?.text).toBe('5m');
    expect(labels[0]?.x).toBe(4.5 - LINE_LABEL_OFFSET_TILES);
    expect(labels[0]?.y).toBe(3.5);
  });

  it('suppresses the label for a single-cell wall', () => {
    expect(
      dimensionLabelsForCommand({
        type: 'build.wall',
        from: { x: 3, y: 3 },
        to: { x: 3, y: 3 },
      }),
    ).toEqual([]);
  });

  it('shows nothing for single-tile and null commands', () => {
    expect(dimensionLabelsForCommand(null)).toEqual([]);
    expect(dimensionLabelsForCommand({ type: 'build.door', x: 2, y: 2 })).toEqual([]);
    expect(
      dimensionLabelsForCommand({
        type: 'item.place',
        itemType: 'chair',
        x: 1,
        y: 1,
        facing: 'north',
      }),
    ).toEqual([]);
  });

  it('pins the 35%-larger font size from the polish review', () => {
    expect(DIMENSION_LABEL_FONT_SIZE_PX).toBeCloseTo(12 * 1.35);
  });

  it('negative-coordinate rectangles measure identically', () => {
    const labels = dimensionLabelsForCommand({
      type: 'build.demolish',
      x: -4,
      y: -2,
      width: 3,
      height: 2,
    });
    expect(labels[0]?.x).toBe(-4 + 1.5);
    expect(labels[0]?.text).toBe('3m');
  });
});
