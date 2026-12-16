import { formatCalendarDate, formatMoney, SAVE_VERSION, toMoney } from '@reserve/sim';

import { formatMinuteOfDay, type SaveMeta } from './saveFormat';

export interface SaveListEntry {
  id: string;
  meta: SaveMeta | null;
}

export type SaveRowStatus = 'loadable' | 'older-version' | 'unreadable';

export interface SaveRowViewModel {
  id: string;
  title: string;
  autosaveTag: boolean;
  locationLine: string | null;
  dayLine: string | null;
  netWorthText: string | null;
  savedAtText: string | null;
  status: SaveRowStatus;
  greyed: boolean;
  note: string | null;
  loadDisabled: boolean;
  deleteDisabled: boolean;
  loading: boolean;
  confirmDelete: boolean;
  error: string | null;
}

export type SavesScreenModel =
  | { kind: 'unreachable'; message: string; rows: [] }
  | { kind: 'empty'; message: string; rows: [] }
  | { kind: 'ready'; rows: SaveRowViewModel[] };

export const SAVES_UNREACHABLE_TEXT = 'Saves need the dev server (pnpm dev).';
export const SAVES_EMPTY_TEXT = 'No saves yet. Your game autosaves every 5 minutes.';
export const OLDER_VERSION_TEXT = "Made with an older version, can't be loaded";
export const DELETE_CONFIRM_TEXT = "Delete this save? This can't be undone.";

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function clockText(date: Date): string {
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
}

function sameDay(first: Date, second: Date): boolean {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

/** Real-world save time wording: Today, Yesterday, then an explicit date. */
export function formatSavedAt(savedAtIso: string, now: Date): string {
  const savedAt = new Date(savedAtIso);
  if (sameDay(savedAt, now)) return `Today ${clockText(savedAt)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(savedAt, yesterday)) return `Yesterday ${clockText(savedAt)}`;
  return `${savedAt.getDate()} ${MONTHS[savedAt.getMonth()]} ${savedAt.getFullYear()}, ${clockText(savedAt)}`;
}

/** Default names are view rules, not save-format rules. */
export function defaultSaveName(
  townName: string,
  day: number,
  minuteOfDay: number,
  kind: 'manual' | 'autosave',
): string {
  const base = `${townName}, ${formatCalendarDate(day)}, ${formatMinuteOfDay(minuteOfDay)}`;
  return kind === 'autosave' ? `Autosave: ${base}` : base;
}

/**
 * Rows are ordered by metadata time, newest first. Unreadable files have no
 * trustworthy time and are kept at the end in id order so they remain visible
 * and deletable without affecting the meaningful saves.
 */
export function orderedSaveEntries(entries: readonly SaveListEntry[]): SaveListEntry[] {
  return [...entries].sort((first, second) => {
    if (first.meta !== null && second.meta !== null) {
      const timeDifference = Date.parse(second.meta.savedAt) - Date.parse(first.meta.savedAt);
      return timeDifference === 0 ? second.id.localeCompare(first.id) : timeDifference;
    }
    if (first.meta !== null) return -1;
    if (second.meta !== null) return 1;
    return second.id.localeCompare(first.id);
  });
}

export interface SavesScreenModelInput {
  entries: readonly SaveListEntry[];
  unreachable: boolean;
  now: Date;
  currentSaveVersion?: number;
  loadingId?: string | null;
  deleteConfirmId?: string | null;
  rowErrors?: Readonly<Record<string, string>>;
}

/** Pure saves-screen view model: all row text, ordering, greying and button state. */
export function buildSavesScreenModel(input: SavesScreenModelInput): SavesScreenModel {
  if (input.unreachable) return { kind: 'unreachable', message: SAVES_UNREACHABLE_TEXT, rows: [] };
  const entries = orderedSaveEntries(input.entries);
  if (entries.length === 0) return { kind: 'empty', message: SAVES_EMPTY_TEXT, rows: [] };
  const currentSaveVersion = input.currentSaveVersion ?? SAVE_VERSION;
  const loadingId = input.loadingId ?? null;
  const rows = entries.map((entry): SaveRowViewModel => {
    const loading = entry.id === loadingId;
    const busy = loadingId !== null;
    if (entry.meta === null) {
      return {
        id: entry.id,
        title: 'Unreadable save',
        autosaveTag: false,
        locationLine: null,
        dayLine: null,
        netWorthText: null,
        savedAtText: null,
        status: 'unreadable',
        greyed: true,
        note: null,
        loadDisabled: true,
        deleteDisabled: busy,
        loading,
        confirmDelete: entry.id === input.deleteConfirmId,
        error: input.rowErrors?.[entry.id] ?? null,
      };
    }
    const loadable = entry.meta.saveVersion === currentSaveVersion;
    return {
      id: entry.id,
      title: entry.meta.name,
      autosaveTag: entry.meta.kind === 'autosave',
      locationLine: `${entry.meta.townName}, ${entry.meta.plotName}`,
      dayLine: `${formatCalendarDate(entry.meta.day)}, ${formatMinuteOfDay(entry.meta.minuteOfDay)}`,
      netWorthText: `Net worth ${formatMoney(toMoney(entry.meta.netWorthPence))}`,
      savedAtText: formatSavedAt(entry.meta.savedAt, input.now),
      status: loadable ? 'loadable' : 'older-version',
      greyed: !loadable,
      note: loadable ? null : OLDER_VERSION_TEXT,
      loadDisabled: !loadable || busy,
      deleteDisabled: busy,
      loading,
      confirmDelete: entry.id === input.deleteConfirmId,
      error: input.rowErrors?.[entry.id] ?? null,
    };
  });
  return { kind: 'ready', rows };
}
