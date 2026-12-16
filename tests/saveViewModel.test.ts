import { describe, expect, it } from 'vitest';

import { SAVE_VERSION } from '@reserve/sim';

import type { SaveMeta } from '../packages/game/src/saveFormat';
import {
  buildSavesScreenModel,
  defaultSaveName,
  formatSavedAt,
  OLDER_VERSION_TEXT,
  SAVES_EMPTY_TEXT,
  SAVES_UNREACHABLE_TEXT,
} from '../packages/game/src/saveViewModel';

function meta(overrides: Partial<SaveMeta> = {}): SaveMeta {
  return {
    name: 'Ashcombe, 02/01/26, 10:00',
    kind: 'manual',
    savedAt: '2026-12-08T21:04:00.000Z',
    saveVersion: SAVE_VERSION,
    townName: 'Ashcombe',
    plotName: 'Edge of town',
    day: 2,
    minuteOfDay: 600,
    netWorthPence: 1234567,
    resumeSpeed: 1,
    ...overrides,
  };
}

const NOW = new Date('2026-12-10T15:18:00');

describe('saves screen view model', () => {
  it('formats today, yesterday and older real save times', () => {
    expect(formatSavedAt('2026-12-10T15:18:00', NOW)).toBe('Today 15:18');
    expect(formatSavedAt('2026-12-09T21:04:00', NOW)).toBe('Yesterday 21:04');
    expect(formatSavedAt('2026-12-08T21:04:00', NOW)).toBe('8 Dec 2026, 21:04');
  });

  it('builds row text with the HUD cash format and newest-first ordering', () => {
    const model = buildSavesScreenModel({
      entries: [
        { id: 'older', meta: meta({ name: 'Older', savedAt: '2026-12-09T21:04:00' }) },
        {
          id: 'newer',
          meta: meta({
            name: 'Newer',
            kind: 'autosave',
            savedAt: '2026-12-10T15:18:00',
            netWorthPence: 1234567,
          }),
        },
      ],
      unreachable: false,
      now: NOW,
    });

    expect(model.kind).toBe('ready');
    if (model.kind !== 'ready') return;
    expect(model.rows.map((row) => row.id)).toEqual(['newer', 'older']);
    const row = model.rows[0]!;
    expect(row.title).toBe('Newer');
    expect(row.autosaveTag).toBe(true);
    expect(row.locationLine).toBe('Ashcombe, Edge of town');
    expect(row.dayLine).toBe('02/01/26, 10:00');
    expect(row.netWorthText).toBe('Net worth £12,345.67');
    expect(row.savedAtText).toBe('Today 15:18');
    expect(row.greyed).toBe(false);
    expect(row.loadDisabled).toBe(false);
  });

  it('greys older versions, disables load and keeps delete available', () => {
    const model = buildSavesScreenModel({
      entries: [{ id: 'old', meta: meta({ saveVersion: SAVE_VERSION - 1 }) }],
      unreachable: false,
      now: NOW,
    });
    expect(model.kind).toBe('ready');
    if (model.kind !== 'ready') return;
    expect(model.rows[0]).toMatchObject({
      status: 'older-version',
      greyed: true,
      note: OLDER_VERSION_TEXT,
      loadDisabled: true,
      deleteDisabled: false,
    });
  });

  it('represents unreadable files as delete-only grey rows at the end', () => {
    const model = buildSavesScreenModel({
      entries: [
        { id: 'bad', meta: null },
        { id: 'good', meta: meta() },
      ],
      unreachable: false,
      now: NOW,
    });
    expect(model.kind).toBe('ready');
    if (model.kind !== 'ready') return;
    expect(model.rows.map((row) => row.id)).toEqual(['good', 'bad']);
    expect(model.rows[1]).toMatchObject({
      title: 'Unreadable save',
      status: 'unreadable',
      greyed: true,
      loadDisabled: true,
      deleteDisabled: false,
    });
  });

  it('disables other buttons while one row is loading', () => {
    const model = buildSavesScreenModel({
      entries: [
        { id: 'one', meta: meta({ savedAt: '2026-12-10T15:18:00' }) },
        { id: 'two', meta: meta({ savedAt: '2026-12-09T15:18:00' }) },
      ],
      unreachable: false,
      now: NOW,
      loadingId: 'one',
    });
    expect(model.kind).toBe('ready');
    if (model.kind !== 'ready') return;
    expect(model.rows[0]?.loading).toBe(true);
    expect(model.rows.every((row) => row.loadDisabled)).toBe(true);
    expect(model.rows.every((row) => row.deleteDisabled)).toBe(true);
  });

  it('carries a load or delete error onto the affected row', () => {
    const model = buildSavesScreenModel({
      entries: [{ id: 'bad-state', meta: meta() }],
      unreachable: false,
      now: NOW,
      rowErrors: { 'bad-state': 'save world is malformed' },
    });
    expect(model.kind).toBe('ready');
    if (model.kind !== 'ready') return;
    expect(model.rows[0]?.error).toBe('save world is malformed');
  });

  it('has exact empty and unreachable states', () => {
    expect(buildSavesScreenModel({ entries: [], unreachable: false, now: NOW })).toMatchObject({
      kind: 'empty',
      message: SAVES_EMPTY_TEXT,
    });
    expect(buildSavesScreenModel({ entries: [], unreachable: true, now: NOW })).toMatchObject({
      kind: 'unreachable',
      message: SAVES_UNREACHABLE_TEXT,
    });
    expect(SAVES_UNREACHABLE_TEXT).toBe('Saves need the dev server (pnpm dev).');
    expect(SAVES_EMPTY_TEXT).toBe('No saves yet. Your game autosaves every 5 minutes.');
  });

  it('generates manual and autosave default names', () => {
    expect(defaultSaveName('Ashcombe', 3, 612, 'manual')).toBe('Ashcombe, 03/01/26, 10:12');
    expect(defaultSaveName('Ashcombe', 3, 612, 'autosave')).toBe(
      'Autosave: Ashcombe, 03/01/26, 10:12',
    );
  });
});
