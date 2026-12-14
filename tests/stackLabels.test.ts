import { Container, Text, TextStyle } from 'pixi.js';
import { describe, expect, it } from 'vitest';

import { reconcileStackLabels } from '../packages/game/src/stackLabels';

/** One shared style, as production uses: the per-instance id stays constant. */
function makeStyle(): TextStyle {
  return new TextStyle({
    fill: 0xffffff,
    fontSize: 11,
    fontWeight: 'bold',
    stroke: { color: 0x000000, width: 2 },
  });
}

function makeHarness() {
  const container = new Container();
  const labels = new Map<string, Text>();
  const style = makeStyle();
  const sync = (stacks: ReadonlyMap<string, number>): void =>
    reconcileStackLabels(stacks, labels, style, (label) => container.addChild(label), 32);
  const textChildren = (): Text[] =>
    container.children.filter((child): child is Text => child instanceof Text);
  return { container, labels, sync, textChildren };
}

describe('reconcileStackLabels', () => {
  it('creates one label per stacked tile on the first call', () => {
    const h = makeHarness();
    h.sync(
      new Map([
        ['3,4', 2],
        ['7,1', 3],
        ['9,9', 1],
      ]),
    );
    expect(h.textChildren().length).toBe(2);
    expect(
      h
        .textChildren()
        .map((t) => t.text)
        .sort(),
    ).toEqual(['2', '3']);
  });

  it('creates no new display objects across many calls with unchanged stacks', () => {
    const h = makeHarness();
    const stacks = new Map([
      ['3,4', 2],
      ['7,1', 3],
    ]);
    h.sync(stacks);
    const afterFirst = h.textChildren();
    expect(afterFirst.length).toBe(2);
    for (let i = 0; i < 500; i += 1) h.sync(stacks);
    const afterMany = h.textChildren();
    // Counted through the scene graph, not the bookkeeping: the same instances
    // must still be the container's children, and nothing may have been added.
    expect(afterMany.length).toBe(2);
    for (const label of afterFirst) {
      expect(afterMany).toContain(label);
    }
  });

  it('updates the text in place when the count changes, keeping the same object', () => {
    const h = makeHarness();
    h.sync(new Map([['3,4', 2]]));
    const before = h.textChildren()[0];
    expect(before?.text).toBe('2');
    h.sync(new Map([['3,4', 5]]));
    const after = h.textChildren();
    expect(after.length).toBe(1);
    expect(after[0]).toBe(before);
    expect(after[0]?.text).toBe('5');
  });

  it('removes the label from the scene graph when the stack disperses', () => {
    const h = makeHarness();
    h.sync(new Map([['3,4', 2]]));
    expect(h.textChildren().length).toBe(1);
    h.sync(new Map([['3,4', 1]]));
    expect(h.textChildren().length).toBe(0);
    expect(h.labels.size).toBe(0);
  });

  it('removes the label when the tile empties entirely', () => {
    const h = makeHarness();
    h.sync(new Map([['3,4', 3]]));
    expect(h.textChildren().length).toBe(1);
    h.sync(new Map());
    expect(h.textChildren().length).toBe(0);
  });

  it('recreates a label if the same tile restacks later, and positions labels on their tiles', () => {
    const h = makeHarness();
    h.sync(new Map([['3,4', 2]]));
    const first = h.textChildren()[0];
    expect(first?.x).toBe(3 * 32 + 20);
    expect(first?.y).toBe(4 * 32 + 2);
    const firstX = first?.x;
    h.sync(new Map());
    h.sync(new Map([['3,4', 2]]));
    const second = h.textChildren()[0];
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(second?.x).toBe(firstX);
  });
});
