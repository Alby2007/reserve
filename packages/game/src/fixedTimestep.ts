import { FIXED_TIMESTEP_MS, MAX_CATCH_UP_TICKS } from '@reserve/sim';

export interface TimestepAdvance {
  ticks: number;
  accumulatorMs: number;
  droppedTicks: number;
}

function assertValidInputs(elapsedMs: number, speed: number, accumulatorMs: number): void {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new Error('Elapsed time must be a finite non-negative number of milliseconds');
  }

  if (!Number.isFinite(accumulatorMs) || accumulatorMs < 0) {
    throw new Error('Accumulator must be a finite non-negative number of milliseconds');
  }

  if (![0, 1, 2, 4, 8, 16, 32].includes(speed)) {
    throw new Error('Unsupported game speed');
  }
}

/** Applies the overnight accelerator, except before the first shift has ever started. */
export function effectiveGameSpeed(
  day: number,
  minuteOfDay: number,
  selectedSpeed: number,
  anyoneOnPlot: boolean,
): number {
  if (selectedSpeed === 0 || anyoneOnPlot) return selectedSpeed;
  const overnight = minuteOfDay >= 1020 || (day > 1 && minuteOfDay < 510);
  return overnight ? selectedSpeed * 8 : selectedSpeed;
}

/** Elapsed time for one animation frame. A restarted loop has no previous
 * timestamp, so its first frame contributes nothing however long the loop was
 * stopped; only frames after that carry real time again. */
export function frameElapsedMs(lastTimestampMs: number | null, timestampMs: number): number {
  return lastTimestampMs === null ? 0 : timestampMs - lastTimestampMs;
}

/**
 * Converts real elapsed time into fixed simulation ticks.
 * When a stall would create more than MAX_CATCH_UP_TICKS ticks, the excess is discarded
 * so a background tab does not fast-forward for a long time after it becomes visible.
 */
export function calculateTimestepAdvance(
  elapsedMs: number,
  speed: number,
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
