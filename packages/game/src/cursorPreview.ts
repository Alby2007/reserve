import type { ScreenPoint } from './camera';

/** Positions the cursor tooltip inside the canvas viewport with a small margin. */
export function clampCursorPreviewPosition(
  point: ScreenPoint,
  viewportWidth: number,
  viewportHeight: number,
  previewWidth: number,
  previewHeight: number,
): ScreenPoint {
  return {
    x: Math.max(0, Math.min(point.x + 14, viewportWidth - previewWidth - 4)),
    y: Math.max(0, Math.min(point.y + 14, viewportHeight - previewHeight - 4)),
  };
}
