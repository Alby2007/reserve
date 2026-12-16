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

const CALENDAR_START_YEAR = 2026;
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * The player-facing date for a day number: day 1 is 01/01/26. Display only —
 * every rule keeps counting plain days. Integer arithmetic, no Date.
 */
export function formatCalendarDate(day: number): string {
  if (!Number.isSafeInteger(day) || day < 1) {
    throw new Error('Day must be a positive safe integer');
  }

  let remaining = day - 1;
  let year = CALENDAR_START_YEAR;
  for (;;) {
    const yearLength = isLeapYear(year) ? 366 : 365;
    if (remaining < yearLength) break;
    remaining -= yearLength;
    year += 1;
  }

  let month = 0;
  for (;;) {
    const monthLength = (MONTH_LENGTHS[month] ?? 31) + (month === 1 && isLeapYear(year) ? 1 : 0);
    if (remaining < monthLength) break;
    remaining -= monthLength;
    month += 1;
  }

  const dd = (remaining + 1).toString().padStart(2, '0');
  const mm = (month + 1).toString().padStart(2, '0');
  const yy = (year % 100).toString().padStart(2, '0');
  return `${dd}/${mm}/${yy}`;
}
