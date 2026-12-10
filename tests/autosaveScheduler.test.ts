import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AutosaveScheduler } from '../packages/game/src/autosaveScheduler';

describe('autosave scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls the default timer functions as global methods, as browsers require', () => {
    let calledWithGlobalThis = false;
    const originalSetInterval = globalThis.setInterval;
    globalThis.setInterval = function (this: unknown, ...args: Parameters<typeof setInterval>) {
      calledWithGlobalThis = this === globalThis;
      return originalSetInterval(...args);
    } as typeof setInterval;
    try {
      new AutosaveScheduler({ getTick: () => 1, save: () => Promise.resolve() }).start();
    } finally {
      globalThis.setInterval = originalSetInterval;
    }
    expect(calledWithGlobalThis).toBe(true);
  });

  it('fires once at five real minutes', async () => {
    let tick = 10;
    const save = vi.fn(() => Promise.resolve());
    const scheduler = new AutosaveScheduler({ getTick: () => tick, save });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(299_999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    scheduler.stop();
    tick = 11;
  });

  it('skips the autosave when the sim tick is unchanged since the last successful save', async () => {
    const tick = 20;
    const save = vi.fn(() => Promise.resolve());
    const scheduler = new AutosaveScheduler({ getTick: () => tick, save });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it('manual successful saves update the unchanged-tick baseline', async () => {
    const save = vi.fn(() => Promise.resolve());
    const scheduler = new AutosaveScheduler({ getTick: () => 30, save });
    scheduler.markSuccessfulSave(30);
    scheduler.start();

    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).not.toHaveBeenCalled();
    scheduler.stop();
  });

  it('skips while an external manual save is in flight', async () => {
    let externalInFlight = true;
    const save = vi.fn(() => Promise.resolve());
    const scheduler = new AutosaveScheduler({
      getTick: () => 35,
      save,
      isExternalSaveInFlight: () => externalInFlight,
    });

    await expect(scheduler.fire()).resolves.toBe('in-flight');
    expect(save).not.toHaveBeenCalled();
    externalInFlight = false;
    await expect(scheduler.fire()).resolves.toBe('saved');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not overlap saves; concurrent callers share the same write', async () => {
    const finishSave: Array<() => void> = [];
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSave.push(resolve);
        }),
    );
    const scheduler = new AutosaveScheduler({ getTick: () => 40, save });

    const first = scheduler.fire();
    const second = scheduler.fire();
    expect(save).toHaveBeenCalledTimes(1);
    finishSave[0]?.();
    await expect(first).resolves.toBe('saved');
    await expect(second).resolves.toBe('saved');
  });

  it('forceFire writes even when the tick is unchanged', async () => {
    const save = vi.fn(() => Promise.resolve());
    const scheduler = new AutosaveScheduler({ getTick: () => 45, save });

    await expect(scheduler.fire()).resolves.toBe('saved');
    await expect(scheduler.fire()).resolves.toBe('unchanged');
    await expect(scheduler.forceFire()).resolves.toBe('saved');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('a failure does not update the baseline or stop later attempts', async () => {
    let tick = 50;
    const save = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue(undefined);
    const scheduler = new AutosaveScheduler({ getTick: () => tick, save });
    scheduler.start();

    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).toHaveBeenCalledTimes(2);

    tick = 51;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(save).toHaveBeenCalledTimes(3);
    scheduler.stop();
  });
});
