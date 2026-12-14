import { Text, type TextStyle } from 'pixi.js';

/** Pixels right and down from the stack tile's corner — the long-standing label position. */
const LABEL_OFFSET_X_PX = 20;
const LABEL_OFFSET_Y_PX = 2;
const LABEL_Z_INDEX = 100000;

/**
 * Reconciles the reusable customer-count labels with the tiles currently
 * holding two or more customers. One label per stacked tile: created when the
 * stack appears, retextured in place when the count changes, destroyed only
 * when the stack disperses.
 *
 * Creating and destroying a Text every frame instead grows PixiJS 8's
 * text-texture cache key-set without bound — every fresh style object is a
 * fresh cache key, and released keys are nulled rather than deleted — until
 * the browser itself throws. That is the day-125 blank-map playtest:
 * RangeError in CanvasTextSystem.getManagedTexture after hours of queues.
 * Pure scene-graph logic, independently testable without a renderer.
 */
export function reconcileStackLabels(
  stacks: ReadonlyMap<string, number>,
  labels: Map<string, Text>,
  style: TextStyle,
  addChild: (label: Text) => void,
  tileSizePx: number,
): void {
  const stackedTiles = new Set<string>();
  for (const [tileKey, count] of stacks) {
    if (count < 2) continue;
    stackedTiles.add(tileKey);
    const text = String(count);
    let label = labels.get(tileKey);
    if (label === undefined) {
      label = new Text({ text, style });
      const [x, y] = tileKey.split(',').map(Number);
      label.position.set(
        (x ?? 0) * tileSizePx + LABEL_OFFSET_X_PX,
        (y ?? 0) * tileSizePx + LABEL_OFFSET_Y_PX,
      );
      label.zIndex = LABEL_Z_INDEX;
      labels.set(tileKey, label);
      addChild(label);
    } else if (label.text !== text) {
      label.text = text;
    }
  }
  for (const [tileKey, label] of [...labels.entries()]) {
    if (!stackedTiles.has(tileKey)) {
      labels.delete(tileKey);
      label.destroy();
    }
  }
}
