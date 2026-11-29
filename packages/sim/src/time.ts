import {
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  MINUTES_PER_TICK,
  START_OF_DAY_MINUTES,
} from './constants.js';

export interface WorldTime {
  tick: number;
  day: number;
  hour: number;
  minute: number;
  minuteOfDay: number;
}

export function worldTimeAtTick(tick: number): WorldTime {
  if (!Number.isSafeInteger(tick) || tick < 0) {
    throw new Error('Tick must be a non-negative safe integer');
  }

  const elapsedMinutes = tick * MINUTES_PER_TICK;
  const totalMinutes = START_OF_DAY_MINUTES + elapsedMinutes;
  const dayIndex = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes % MINUTES_PER_DAY;

  return {
    tick,
    day: dayIndex + 1,
    hour: Math.floor(minuteOfDay / MINUTES_PER_HOUR),
    minute: minuteOfDay % MINUTES_PER_HOUR,
    minuteOfDay,
  };
}

export function formatWorldTime(time: WorldTime): string {
  const hour = time.hour.toString().padStart(2, '0');
  const minute = time.minute.toString().padStart(2, '0');

  return `Day ${time.day}, ${hour}:${minute}`;
}
