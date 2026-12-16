import { RIVAL_RULES } from './constants.js';
import { formatCalendarDate } from './time.js';

/** The driver behind one log line, in words the panel can echo in the
 * season summary. Null when nothing actually pushed or pulled — the log does
 * not invent reasons. */
export type LogDriver = 'price' | 'service' | 'worry' | 'mood' | 'trust';

export type TownLogKind = 'joined' | 'left' | 'moved' | 'castlegate';

/**
 * One line in the town log. The text is written when the line is made; the
 * structured fields are what the season summary counts. `amountPence` is
 * present on moved and left lines — the measurement reads it back for the drain
 * attribution, but the panel never shows it.
 */
export interface TownLogEntry {
  day: number;
  kind: TownLogKind;
  product: 'savings' | 'current' | null;
  personName: string | null;
  driver: LogDriver | null;
  amountPence: number | null;
  text: string;
}

export function pushLogLine(log: TownLogEntry[], entry: TownLogEntry): TownLogEntry[] {
  return [entry, ...log].slice(0, RIVAL_RULES.logKeepLines);
}

function productWord(product: 'savings' | 'current'): string {
  return product === 'savings' ? 'savings' : 'current';
}

/** Deterministic wording variety: the line picks its phrasing by day and
 * name rather than any random draw, so the log never perturbs a stream. */
function variant(day: number, name: string, count: number): number {
  let hash = day;
  for (let index = 0; index < name.length; index += 1) hash = (hash + name.charCodeAt(index)) | 0;
  return Math.abs(hash) % count;
}

const JOINER_REASONS: Record<string, string[]> = {
  price: ['Your rate beats theirs.', 'Your price is the better deal.', 'You pay the better rate.'],
  service: ['Word is the counter treats people well.', 'People say the service is good.'],
  trust: ['People trust the bank.', "The bank's good name did it."],
};

const LEAVER_REASONS: Record<string, string[]> = {
  price: [
    "Castlegate's rate is better.",
    'The price is better at Castlegate.',
    'Castlegate pays more.',
  ],
  service: ['The service here has worn thin.', 'Too much waiting at the counter.'],
  worry: ['People are worried about the bank.', 'Talk about the bank has frightened them.'],
  mood: ['They have not been happy here.', 'Their own experience did it.'],
};

/** Lines for leaving or joining with no particular reason: every account has
 * a small nightly chance either way even when nothing pushes or pulls, and
 * the log says so rather than inventing a cause. Shared by joined and left
 * lines, as the brief sets out. */
const NO_REASON_LINES = ['No particular reason.', 'They gave no reason.'];

/** One joined line: "Mary Webb opened a savings account. Your rate beats
 * Castlegate's." — or, when nothing pulled, "They gave no reason." */
export function joinerLogText(
  day: number,
  personName: string,
  product: 'savings' | 'current',
  driver: LogDriver | null,
): string {
  const reasons =
    driver === null ? NO_REASON_LINES : (JOINER_REASONS[driver] ?? JOINER_REASONS['price']!);
  const reason = reasons[variant(day, personName, reasons.length)]!;
  return `${formatCalendarDate(day)}: ${personName} opened a ${productWord(product)} account. ${reason}`;
}

export function leaverLogText(
  day: number,
  personName: string,
  product: 'savings' | 'current',
  driver: LogDriver | null,
): string {
  const reasons =
    driver === null ? NO_REASON_LINES : (LEAVER_REASONS[driver] ?? LEAVER_REASONS['price']!);
  const reason = reasons[variant(day, personName, reasons.length)]!;
  return `${formatCalendarDate(day)}: ${personName} closed a ${productWord(product)} account. ${reason}`;
}

export function movedLogText(day: number, personName: string): string {
  return `${formatCalendarDate(day)}: ${personName} moved part of their savings to Castlegate.`;
}

/** A driver summary phrase for the season line: "Most who left mentioned
 * Castlegate's better rate." */
export function driverMentionPhrase(driver: LogDriver, kind: 'left' | 'joined'): string {
  if (driver === 'price') {
    return kind === 'left' ? "Castlegate's better rate" : 'your better rate';
  }
  if (driver === 'service') return kind === 'left' ? 'the service' : 'the good service';
  if (driver === 'worry') return 'worry about the bank';
  if (driver === 'trust') return "the bank's good name";
  return 'their own experience';
}
