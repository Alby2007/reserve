import type { Command } from '@reserve/sim';

/**
 * A dimension badge centred at (x, y) in fractional tile units, world-anchored
 * so it pans and zooms with the rectangle it measures. `text` is a bare tile
 * count — the game has no metre fiction.
 */
export interface DimensionLabel {
  text: string;
  x: number;
  y: number;
}

/**
 * How far outside the rectangle edge a label centre sits, in tile units. The
 * badge is counter-scaled to a constant screen size, so at the default zoom
 * (32px tiles) this clears the ghost tiles by a small visible gap.
 */
export const EDGE_LABEL_OFFSET_TILES = 0.5;

/** Perpendicular offset for the wall-line midpoint label, in tile units. */
export const LINE_LABEL_OFFSET_TILES = 0.75;

function rectangleLabels(x: number, y: number, width: number, height: number): DimensionLabel[] {
  // A single tile carries no useful dimension information and the four labels
  // would collapse onto one another — degrade to nothing.
  if (width === 1 && height === 1) {
    return [];
  }
  const centreX = x + width / 2;
  const centreY = y + height / 2;
  const widthText = String(width);
  const heightText = String(height);
  return [
    { text: widthText, x: centreX, y: y - EDGE_LABEL_OFFSET_TILES },
    { text: widthText, x: centreX, y: y + height + EDGE_LABEL_OFFSET_TILES },
    { text: heightText, x: x - EDGE_LABEL_OFFSET_TILES, y: centreY },
    { text: heightText, x: x + width + EDGE_LABEL_OFFSET_TILES, y: centreY },
  ];
}

/**
 * Dimension labels for a drag-preview command: edge-centred tile counts for
 * rectangle drags (width on the top/bottom edges, height on the left/right,
 * matching PA), a single midpoint length label for wall line drags, and
 * nothing for single-tile commands. Keyed off the command shape alone — the
 * caller decides when a drag is active, so hover previews never show labels.
 */
export function dimensionLabelsForCommand(command: Command | null): DimensionLabel[] {
  if (command === null) {
    return [];
  }

  if (
    command.type === 'build.foundation' ||
    command.type === 'build.floor' ||
    command.type === 'build.demolish' ||
    command.type === 'build.bulldoze'
  ) {
    return rectangleLabels(command.x, command.y, command.width, command.height);
  }

  if (command.type === 'build.wall') {
    const { from, to } = command;
    const length = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) + 1;
    if (length === 1) {
      return [];
    }
    const horizontal = from.y === to.y;
    const centreX = (from.x + to.x) / 2 + 0.5;
    const centreY = (from.y + to.y) / 2 + 0.5;
    return [
      {
        text: String(length),
        x: horizontal ? centreX : centreX - LINE_LABEL_OFFSET_TILES,
        y: horizontal ? centreY - LINE_LABEL_OFFSET_TILES : centreY,
      },
    ];
  }

  return [];
}
