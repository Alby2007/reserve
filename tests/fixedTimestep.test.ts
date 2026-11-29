import { describe, expect, it } from 'vitest';

import { FIXED_TIMESTEP_MS, MAX_CATCH_UP_TICKS } from '@reserve/sim';

import { calculateTimestepAdvance } from '../packages/game/src/fixedTimestep';

describe('fixed timestep calculation', () => {
  it('does not tick before one fixed timestep has elapsed', () => {
    const advance = calculateTimestepAdvance(FIXED_TIMESTEP_MS - 1, 1, 0);

    expect(advance).toEqual({ ticks: 0, accumulatorMs: FIXED_TIMESTEP_MS - 1, droppedTicks: 0 });
  });

  it('ticks exactly once after one fixed timestep', () => {
    const advance = calculateTimestepAdvance(FIXED_TIMESTEP_MS, 1, 0);

    expect(advance).toEqual({ ticks: 1, accumulatorMs: 0, droppedTicks: 0 });
  });

  it('carries fractional elapsed time in the accumulator', () => {
    const first = calculateTimestepAdvance(80, 1, 0);
    const second = calculateTimestepAdvance(130, 1, first.accumulatorMs);

    expect(first.ticks).toBe(0);
    expect(second.ticks).toBe(1);
    expect(second.accumulatorMs).toBe(10);
  });

  it('scales elapsed time at 2x and 4x', () => {
    expect(calculateTimestepAdvance(100, 2, 0).ticks).toBe(1);
    expect(calculateTimestepAdvance(50, 4, 0).ticks).toBe(1);
  });

  it('does not accumulate elapsed time while paused', () => {
    const advance = calculateTimestepAdvance(10_000, 0, 30);

    expect(advance).toEqual({ ticks: 0, accumulatorMs: 30, droppedTicks: 0 });
  });

  it('allows exactly the catch-up cap', () => {
    const advance = calculateTimestepAdvance(MAX_CATCH_UP_TICKS * FIXED_TIMESTEP_MS, 1, 0);

    expect(advance).toEqual({ ticks: MAX_CATCH_UP_TICKS, accumulatorMs: 0, droppedTicks: 0 });
  });

  it('caps catch-up ticks after a stall and discards excess time', () => {
    const advance = calculateTimestepAdvance(60_000, 4, 0);

    expect(advance.ticks).toBe(MAX_CATCH_UP_TICKS);
    expect(advance.droppedTicks).toBe(1_150);
    expect(advance.accumulatorMs).toBe(0);
  });

  it('rejects invalid inputs', () => {
    expect(() => calculateTimestepAdvance(-1, 1, 0)).toThrow('Elapsed time');
    expect(() => calculateTimestepAdvance(Number.NaN, 1, 0)).toThrow('Elapsed time');
    expect(() => calculateTimestepAdvance(0, 1, -1)).toThrow('Accumulator');
  });
});
