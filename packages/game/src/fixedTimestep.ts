import { FIXED_TIMESTEP_MS, GAME_SPEEDS, MAX_CATCH_UP_TICKS, type GameSpeed } from '@reserve/sim';

export interface TimestepAdvance {
  ticks: number;
  accumulatorMs: number;
  droppedTicks: number;
}

function assertValidInputs(elapsedMs: number, speed: GameSpeed, accumulatorMs: number): void {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new Error('Elapsed time must be a finite non-negative number of milliseconds');
  }

  if (!Number.isFinite(accumulatorMs) || accumulatorMs < 0) {
    throw new Error('Accumulator must be a finite non-negative number of milliseconds');
  }

  if (!GAME_SPEEDS.includes(speed)) {
    throw new Error('Unsupported game speed');
  }
}

/**
 * Converts real elapsed time into fixed simulation ticks.
 * When a stall would create more than MAX_CATCH_UP_TICKS ticks, the excess is discarded
 * so a background tab does not fast-forward for a long time after it becomes visible.
 */
export function calculateTimestepAdvance(
  elapsedMs: number,
  speed: GameSpeed,
  accumulatorMs: number,
): TimestepAdvance {
  assertValidInputs(elapsedMs, speed, accumulatorMs);

  if (speed === 0) {
    return { ticks: 0, accumulatorMs, droppedTicks: 0 };
  }

  const availableMs = accumulatorMs + elapsedMs * speed;
  const uncappedTicks = Math.floor(availableMs / FIXED_TIMESTEP_MS);
  const ticks = Math.min(uncappedTicks, MAX_CATCH_UP_TICKS);
  const droppedTicks = uncappedTicks - ticks;

  return {
    ticks,
    accumulatorMs: droppedTicks > 0 ? 0 : availableMs - ticks * FIXED_TIMESTEP_MS,
    droppedTicks,
  };
}
