import { describe, expect, it } from 'vitest';

import { watchStageResize } from '../packages/game/src/stageResize';

describe('stage resize observation', () => {
  it('observes the stage element and disconnects cleanly', () => {
    const host = { tagName: 'DIV' } as Element;
    const calls: Array<unknown[]> = [];
    class FakeResizeObserver {
      public static instance: FakeResizeObserver | null = null;
      public observed: Element[] = [];
      public disconnected = false;
      public constructor(private readonly callback: ResizeObserverCallback) {
        FakeResizeObserver.instance = this;
      }
      public observe(element: Element): void {
        this.observed.push(element);
      }
      public unobserve(): void {}
      public disconnect(): void {
        this.disconnected = true;
      }
      public trigger(): void {
        this.callback([], this);
      }
    }

    const onResize = (): void => {
      calls.push([]);
    };
    const stop = watchStageResize(host, onResize, FakeResizeObserver);
    expect(FakeResizeObserver.instance?.observed).toEqual([host]);
    FakeResizeObserver.instance?.trigger();
    expect(calls).toHaveLength(1);
    stop();
    expect(FakeResizeObserver.instance?.disconnected).toBe(true);
  });
});
