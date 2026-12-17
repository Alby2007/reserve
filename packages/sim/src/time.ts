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

export interface CalendarParts {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  dayOfMonth: number;
  daysInMonth: number;
  /** 0 is Monday, 4 is Friday, 6 is Sunday. Day 1 (01/01/26) is a Thursday. */
  weekday: number;
}

const FIRST_DAY_WEEKDAY = 3;

/**
 * The calendar position of a day number: real month lengths, leap years and
 * weekdays, integer arithmetic only. Rules that pay by the calendar (wages)
 * read this; every other rule keeps counting plain days.
 */
export function calendarParts(day: number): CalendarParts {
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
  let daysInMonth: number;
  for (;;) {
    daysInMonth = (MONTH_LENGTHS[month] ?? 31) + (month === 1 && isLeapYear(year) ? 1 : 0);
    if (remaining < daysInMonth) break;
    remaining -= daysInMonth;
    month += 1;
  }

  return {
    year,
    month: month + 1,
    dayOfMonth: remaining + 1,
    daysInMonth,
    weekday: (day - 1 + FIRST_DAY_WEEKDAY) % 7,
  };
}

/**
 * The player-facing date for a day number: day 1 is 01/01/26. Display only —
 * every rule keeps counting plain days. Integer arithmetic, no Date.
 */
export function formatCalendarDate(day: number): string {
  const parts = calendarParts(day);
  const dd = parts.dayOfMonth.toString().padStart(2, '0');
  const mm = parts.month.toString().padStart(2, '0');
  const yy = (parts.year % 100).toString().padStart(2, '0');
  return `${dd}/${mm}/${yy}`;
}
