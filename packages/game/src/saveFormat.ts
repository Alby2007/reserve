import type { CommandLogEntry, WorldConfig } from '@reserve/sim';

export const RESERVE_SAVE_MARKER = 1 as const;
export const SAVE_NAME_MAX_LENGTH = 60;

export type SaveKind = 'manual' | 'autosave';

export interface SaveMeta {
  name: string;
  kind: SaveKind;
  savedAt: string;
  saveVersion: number;
  townName: string;
  plotName: string;
  day: number;
  minuteOfDay: number;
  netWorthPence: number;
  resumeSpeed: 1 | 2 | 4;
}

export interface ReserveSaveFile {
  reserveSave: typeof RESERVE_SAVE_MARKER;
  meta: SaveMeta;
  config: WorldConfig;
  commandLog: CommandLogEntry[];
  state: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validate the display/loading metadata independently of the world state. */
export function isValidSaveMeta(value: unknown): value is SaveMeta {
  if (!isRecord(value)) return false;
  const name = value['name'];
  const kind = value['kind'];
  const savedAt = value['savedAt'];
  const saveVersion = value['saveVersion'];
  const townName = value['townName'];
  const plotName = value['plotName'];
  const day = value['day'];
  const minuteOfDay = value['minuteOfDay'];
  const netWorthPence = value['netWorthPence'];
  const resumeSpeed = value['resumeSpeed'];
  return (
    typeof name === 'string' &&
    name.length >= 1 &&
    name.length <= SAVE_NAME_MAX_LENGTH &&
    (kind === 'manual' || kind === 'autosave') &&
    typeof savedAt === 'string' &&
    !Number.isNaN(Date.parse(savedAt)) &&
    Number.isSafeInteger(saveVersion) &&
    (saveVersion as number) > 0 &&
    typeof townName === 'string' &&
    townName.length > 0 &&
    typeof plotName === 'string' &&
    plotName.length > 0 &&
    Number.isSafeInteger(day) &&
    (day as number) >= 1 &&
    Number.isSafeInteger(minuteOfDay) &&
    (minuteOfDay as number) >= 0 &&
    (minuteOfDay as number) < 24 * 60 &&
    Number.isSafeInteger(netWorthPence) &&
    (resumeSpeed === 1 || resumeSpeed === 2 || resumeSpeed === 4)
  );
}

/** Extract valid metadata from a parsed save-shaped value, or null when unreadable. */
export function saveMetaFromFile(value: unknown): SaveMeta | null {
  if (!isRecord(value) || value['reserveSave'] !== RESERVE_SAVE_MARKER) return null;
  return isValidSaveMeta(value['meta']) ? value['meta'] : null;
}

/** True only for the top-level marker the dev server accepts. Full world validation is deserialise's job. */
export function hasReserveSaveMarker(value: unknown): boolean {
  return isRecord(value) && value['reserveSave'] === RESERVE_SAVE_MARKER;
}

export function formatMinuteOfDay(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
}

export function normaliseSaveName(name: string, fallback: string): string {
  const trimmed = name.trim();
  return (trimmed.length === 0 ? fallback : trimmed).slice(0, SAVE_NAME_MAX_LENGTH);
}
