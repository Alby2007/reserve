import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  atomicWriteTextFile,
  deleteSaveFile,
  isValidSaveId,
  listSaveFiles,
  makeSaveId,
  MAX_SAVE_BYTES,
  readSaveFile,
  validateSaveBody,
  writeSaveFile,
} from '../packages/game/src/localSavesPlugin';
import viteConfig from '../packages/game/vite.config';

const temporaryDirectories: string[] = [];

async function tempSaveDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'reserve-saves-test-'));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function saveBody(kind: 'manual' | 'autosave', name: string, savedAt: string): string {
  return JSON.stringify({
    reserveSave: 1,
    meta: {
      name,
      kind,
      savedAt,
      saveVersion: 37,
      townName: 'Ashcombe',
      plotName: 'Edge of town',
      day: 2,
      minuteOfDay: 600,
      cashPence: 123456,
      resumeSpeed: 1,
    },
    config: { seed: 1 },
    commandLog: [],
    state: { version: 37, world: null },
  });
}

const VALID_ID = '20261210-151800-3fa9c2';

describe('local save file functions', () => {
  it('accepts only the exact server-generated id shape', () => {
    expect(isValidSaveId(VALID_ID)).toBe(true);
    for (const id of [
      '../20261210-151800-3fa9c2',
      '..%2f20261210-151800-3fa9c2',
      '%2e%2e%2f20261210-151800-3fa9c2',
      '..\\20261210-151800-3fa9c2',
      'C:\\saves\\20261210-151800-3fa9c2',
      '/tmp/20261210-151800-3fa9c2',
      '20261210-151800',
      '20261210-151800-3FA9C2',
      '20261210-151800-3fa9c2.json',
      '20261210-151800-3fa9c2/extra',
    ]) {
      expect(isValidSaveId(id), id).toBe(false);
    }
  });

  it('rejects invalid ids before any file operation', async () => {
    const directory = await tempSaveDirectory();
    await expect(readSaveFile(directory, '../whatever')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(deleteSaveFile(directory, 'C:\\saves\\x')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('rejects bodies over the 20 MB cap before JSON parsing', () => {
    expect(() => validateSaveBody(' '.repeat(MAX_SAVE_BYTES + 1))).toThrow('over 20 MB');
  });

  it('rejects non-JSON and JSON without the reserveSave marker', () => {
    expect(() => validateSaveBody('not json')).toThrow('must be JSON');
    expect(() => validateSaveBody('{}')).toThrow('reserveSave');
    expect(() => validateSaveBody('[]')).toThrow('reserveSave');
    expect(() => validateSaveBody(JSON.stringify({ reserveSave: 2 }))).toThrow('reserveSave');
  });

  it('an interrupted atomic write leaves no partial save in the list', async () => {
    const directory = await tempSaveDirectory();
    const complete = saveBody('manual', 'Interrupted', '2026-12-10T15:18:00.000Z');
    const interruptedWrite = async (path: string, text: string): Promise<void> => {
      await writeFile(path, text.slice(0, 30), 'utf8');
      throw new Error('simulated crash mid-write');
    };

    await expect(
      atomicWriteTextFile(directory, `${VALID_ID}.json`, complete, interruptedWrite),
    ).rejects.toThrow('simulated crash');

    const files = await readdir(directory);
    expect(files).not.toContain(`${VALID_ID}.json`);
    await expect(listSaveFiles(directory)).resolves.toEqual([]);
  });

  it('writing autosaves prunes to the newest three and never deletes manual saves', async () => {
    const directory = await tempSaveDirectory();
    await writeSaveFile(directory, saveBody('manual', 'Manual old', '2026-12-01T10:00:00.000Z'));
    await writeSaveFile(directory, saveBody('manual', 'Manual new', '2026-12-09T10:00:00.000Z'));
    for (let index = 1; index <= 5; index += 1) {
      await writeSaveFile(
        directory,
        saveBody(
          'autosave',
          `Auto ${index}`,
          `2026-12-10T15:${String(index).padStart(2, '0')}:00.000Z`,
        ),
      );
    }

    const entries = await listSaveFiles(directory);
    const autosaveNames = entries
      .filter((entry) => entry.meta?.kind === 'autosave')
      .map((entry) => entry.meta?.name);
    const manualNames = entries
      .filter((entry) => entry.meta?.kind === 'manual')
      .map((entry) => entry.meta?.name);
    expect(autosaveNames).toEqual(['Auto 5', 'Auto 4', 'Auto 3']);
    expect(manualNames).toEqual(['Manual new', 'Manual old']);
  });

  it('one malformed save appears with null metadata without breaking the list', async () => {
    const directory = await tempSaveDirectory();
    const written = await writeSaveFile(
      directory,
      saveBody('manual', 'Good save', '2026-12-10T15:18:00.000Z'),
    );
    await writeFile(join(directory, '20261211-151900-abcdef.json'), '{broken json', 'utf8');

    const entries = await listSaveFiles(directory);
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.id === written.id)?.meta?.name).toBe('Good save');
    expect(entries.find((entry) => entry.id === '20261211-151900-abcdef')?.meta).toBeNull();
  });

  it('delete removes only the named file', async () => {
    const directory = await tempSaveDirectory();
    const first = await writeSaveFile(
      directory,
      saveBody('manual', 'First', '2026-12-10T15:18:00.000Z'),
    );
    const second = await writeSaveFile(
      directory,
      saveBody('manual', 'Second', '2026-12-10T15:19:00.000Z'),
    );

    await deleteSaveFile(directory, first.id);
    const entries = await listSaveFiles(directory);
    expect(entries.map((entry) => entry.id)).toEqual([second.id]);
    await expect(readSaveFile(directory, first.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('server ids match the documented shape and use UTC time', () => {
    const id = makeSaveId(new Date('2026-12-10T15:18:00.000Z'), '3fa9c2');
    expect(id).toBe('20261210-151800-3fa9c2');
    expect(isValidSaveId(id)).toBe(true);
  });

  it('vite ignores the .saves directory so save writes do not trigger HMR', () => {
    const config = typeof viteConfig === 'object' && viteConfig !== null ? viteConfig : null;
    expect(config).not.toBeNull();
    expect(
      (config as { server?: { watch?: { ignored?: string[] } } }).server?.watch?.ignored,
    ).toContain('**/.saves/**');
  });
});
