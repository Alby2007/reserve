/**
 * Clean right-click tracking for deselecting the active tool into neutral inspect mode.
 * A click is clean when the pointer is pressed and released without moving beyond a
 * small threshold and without having cancelled an in-progress construction drag.
 */
export const CLEAN_RIGHT_CLICK_THRESHOLD_PX = 5;

export interface RightClickTracker {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly cancelledDrag: boolean;
  readonly moved: boolean;
}

export function beginRightClick(
  pointerId: number,
  x: number,
  y: number,
  cancelledDrag: boolean,
): RightClickTracker {
  return { pointerId, startX: x, startY: y, cancelledDrag, moved: false };
}

export function trackRightClickMove(
  tracker: RightClickTracker,
  x: number,
  y: number,
): RightClickTracker {
  if (tracker.moved) {
    return tracker;
  }
  const dx = x - tracker.startX;
  const dy = y - tracker.startY;
  if (Math.hypot(dx, dy) > CLEAN_RIGHT_CLICK_THRESHOLD_PX) {
    return { ...tracker, moved: true };
  }
  return tracker;
}

/**
 * True when the tracker represents a clean click: no meaningful movement and the
 * click did not cancel an in-progress drag (which takes precedence and must not
 * also deselect).
 */
export function isCleanRightClick(tracker: RightClickTracker): boolean {
  return !tracker.moved && !tracker.cancelledDrag;
}
