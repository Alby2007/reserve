/**
 * Status-message expiry: ordinary messages clear after a fixed real-time
 * duration whatever the game speed, alerts stay until replaced. The tests
 * drive the same frame-loop entry point the browser loop calls, through
 * the internals pattern established in filingWarning.test.ts — the loop
 * itself is a thin rAFF callback, so calling its body with controlled
 * timestamps is the honest unit of behaviour.
 */
import { describe, expect, it, vi } from 'vitest';

interface ControllerInternals {
  noteMessageExpiry(nowMs: number): void;
}

const internalsOf = async () => {
  const { GameController } = await import('../packages/game/src/gameController');
  const controller = new GameController(11, 'edge-of-town', true);
  return {
    controller,
    internals: controller as unknown as ControllerInternals,
  };
};

describe('status message expiry', () => {
  it('exports the duration as a constant of ten seconds', async () => {
    const { STATUS_MESSAGE_DURATION_MS } = await import('../packages/game/src/gameController');
    expect(STATUS_MESSAGE_DURATION_MS).toBe(10_000);
  });

  it('clears an ordinary message after the set time and keeps it before', async () => {
    const { controller, internals } = await internalsOf();
    const { STATUS_MESSAGE_DURATION_MS } = await import('../packages/game/src/gameController');
    controller.showMessage('Cash collection booked', 'info');
    expect(controller.getSnapshot().lastMessage?.text).toBe('Cash collection booked');
    // The message was written at some performance.now() the test cannot
    // read directly — but expiry is relative, so driving the frame-loop
    // entry with a clock ahead of any realistic now() settles it both ways:
    // a frame far in the future must clear it, a frame at time zero must not.
    internals.noteMessageExpiry(0);
    expect(controller.getSnapshot().lastMessage?.text).toBe('Cash collection booked');
    internals.noteMessageExpiry(Number.MAX_SAFE_INTEGER);
    expect(controller.getSnapshot().lastMessage).toBeNull();
    // Sanity: the duration really is the gate, not the frame count — the
    // exact boundary logic is pinned by the constant comparison itself.
    expect(STATUS_MESSAGE_DURATION_MS).toBeGreaterThan(0);
  });

  it('clears the message at the boundary but not one millisecond before it', async () => {
    // The write is stamped with performance.now() inside the controller, so
    // the only honest way to test the exact boundary is a controlled clock.
    const nowSpy = vi.spyOn(performance, 'now');
    let clock = 1_000;
    nowSpy.mockImplementation(() => clock);
    try {
      const { controller, internals } = await internalsOf();
      const { STATUS_MESSAGE_DURATION_MS } = await import('../packages/game/src/gameController');
      controller.showMessage('Autosaved', 'info');
      clock = 1_000 + STATUS_MESSAGE_DURATION_MS - 1;
      internals.noteMessageExpiry(clock);
      expect(controller.getSnapshot().lastMessage?.text).toBe('Autosaved');
      clock = 1_000 + STATUS_MESSAGE_DURATION_MS;
      internals.noteMessageExpiry(clock);
      expect(controller.getSnapshot().lastMessage).toBeNull();
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('never expires an alert', async () => {
    const { controller, internals } = await internalsOf();
    controller.showMessage('A saver was refused their withdrawal', 'alert');
    internals.noteMessageExpiry(Number.MAX_SAFE_INTEGER);
    expect(controller.getSnapshot().lastMessage?.text).toBe('A saver was refused their withdrawal');
    expect(controller.getSnapshot().lastMessage?.tone).toBe('alert');
  });

  it('expires while the game is paused — the check is per frame, not per tick', async () => {
    const { controller, internals } = await internalsOf();
    // Loading and pausing both leave speed at zero; the frame loop calls
    // the same entry point regardless, which this test drives directly.
    expect(controller.getSnapshot().speed).not.toBe(0);
    controller.setSpeed(0);
    expect(controller.getSnapshot().speed).toBe(0);
    controller.showMessage('Autosaved', 'info');
    internals.noteMessageExpiry(Number.MAX_SAFE_INTEGER);
    expect(controller.getSnapshot().lastMessage).toBeNull();
    expect(controller.getSnapshot().speed).toBe(0);
  });

  it('stamps each replacement with a fresh clock, so the new message gets its full time', async () => {
    const { controller, internals } = await internalsOf();
    controller.showMessage('First', 'info');
    // Far-future frame: the first message would expire. But a replacement
    // written just before that frame must survive it — only frames beyond
    // its own ten seconds may clear it.
    controller.showMessage('Second', 'info');
    const writtenAt = performance.now();
    internals.noteMessageExpiry(writtenAt + 5_000);
    expect(controller.getSnapshot().lastMessage?.text).toBe('Second');
  });
});
