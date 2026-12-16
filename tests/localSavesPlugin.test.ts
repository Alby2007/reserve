import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  atomicWriteTextFile,
  savesDirectory,
  checkLocalSaveRequest,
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
      netWorthPence: 123456,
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
        new Date(`2026-12-10T15:10:${String(index).padStart(2, '0')}.000Z`),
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

  it('keeps the three newest autosaves by server id when client save times are in the future', async () => {
    const directory = await tempSaveDirectory();
    const realIds: string[] = [];
    const futureIds: string[] = [];
    for (let index = 1; index <= 3; index += 1) {
      const written = await writeSaveFile(
        directory,
        saveBody('autosave', `Real ${index}`, `2026-12-10T15:0${index}:00.000Z`),
        new Date(`2026-12-10T15:00:0${index}.000Z`),
      );
      realIds.push(written.id);
    }
    for (let index = 4; index <= 6; index += 1) {
      const written = await writeSaveFile(
        directory,
        saveBody('autosave', `Future ${index}`, `2099-12-10T15:0${index}:00.000Z`),
        new Date(`2026-12-10T15:00:0${index}.000Z`),
      );
      futureIds.push(written.id);
    }

    const entries = await listSaveFiles(directory);
    const autosaveIds = entries
      .filter((entry) => entry.meta?.kind === 'autosave')
      .map((entry) => entry.id)
      .sort();
    expect(autosaveIds).toEqual([...futureIds].sort());
    for (const id of realIds) expect(autosaveIds).not.toContain(id);
  });

  it('a future client save time cannot make an older autosave survive pruning', async () => {
    const directory = await tempSaveDirectory();
    const future = await writeSaveFile(
      directory,
      saveBody('autosave', 'Older future timestamp', '2099-01-01T00:00:00.000Z'),
      new Date('2026-12-10T15:00:01.000Z'),
    );
    const normalIds: string[] = [];
    for (let index = 2; index <= 4; index += 1) {
      const written = await writeSaveFile(
        directory,
        saveBody('autosave', `Normal ${index}`, `2026-12-10T15:0${index}:00.000Z`),
        new Date(`2026-12-10T15:00:0${index}.000Z`),
      );
      normalIds.push(written.id);
    }

    const entries = await listSaveFiles(directory);
    const autosaveIds = entries
      .filter((entry) => entry.meta?.kind === 'autosave')
      .map((entry) => entry.id)
      .sort();
    expect(autosaveIds).toEqual([...normalIds].sort());
    expect(autosaveIds).not.toContain(future.id);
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

  it('allows same-origin browser writes and non-browser clients without browser headers', () => {
    for (const method of ['POST', 'DELETE']) {
      expect(
        checkLocalSaveRequest(method, {
          host: 'localhost:5173',
          origin: 'http://localhost:5173',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        }),
      ).toEqual({ allowed: true });
      expect(
        checkLocalSaveRequest(method, {
          host: 'localhost:5173',
          'content-type': 'application/json',
        }),
      ).toEqual({ allowed: true });
    }
  });

  it('rejects cross-site and same-site Sec-Fetch-Site writes with 403', () => {
    for (const method of ['POST', 'DELETE']) {
      for (const site of ['cross-site', 'same-site']) {
        expect(
          checkLocalSaveRequest(method, {
            host: 'localhost:5173',
            'sec-fetch-site': site,
            'content-type': 'application/json',
          }),
        ).toMatchObject({ allowed: false, statusCode: 403 });
      }
    }
  });

  it('rejects writes whose Origin host and port do not match the Host header', () => {
    for (const origin of ['http://evil.example', 'http://localhost:9999', 'not a url']) {
      expect(
        checkLocalSaveRequest('DELETE', {
          host: 'localhost:5173',
          origin,
        }),
      ).toMatchObject({ allowed: false, statusCode: 403 });
    }
  });

  it('requires application/json for POST while allowing content-type parameters', () => {
    expect(
      checkLocalSaveRequest('POST', {
        host: 'localhost:5173',
        'content-type': 'text/plain',
      }),
    ).toMatchObject({ allowed: false, statusCode: 415 });
    expect(
      checkLocalSaveRequest('POST', {
        host: 'localhost:5173',
      }),
    ).toMatchObject({ allowed: false, statusCode: 415 });
    expect(
      checkLocalSaveRequest('POST', {
        host: 'localhost:5173',
        'content-type': 'application/json; charset=utf-8',
      }),
    ).toEqual({ allowed: true });
  });

  it('leaves GET unchanged even when browser headers are cross-site', () => {
    expect(
      checkLocalSaveRequest('GET', {
        host: 'localhost:5173',
        origin: 'http://evil.example',
        'sec-fetch-site': 'cross-site',
      }),
    ).toEqual({ allowed: true });
  });

  it('vite ignores both saves directories so save writes do not trigger HMR', () => {
    const config =
      typeof viteConfig === 'function'
        ? (viteConfig({ command: 'serve', mode: 'normal' }) as {
            server?: { watch?: { ignored?: string[] } };
          })
        : null;
    expect(config).not.toBeNull();
    expect(config?.server?.watch?.ignored).toContain('**/.saves/**');
    expect(config?.server?.watch?.ignored).toContain('**/.saves-sandbox/**');
  });
});

describe('sandbox saves directory', () => {
  it('resolves to .saves-sandbox in sandbox mode and .saves in normal mode', () => {
    const root = join('some', 'root');
    expect(savesDirectory(root, 'sandbox')).toBe(join(root, '.saves-sandbox'));
    expect(savesDirectory(root, 'normal')).toBe(join(root, '.saves'));
  });

  it('writing a fourth autosave through the sandbox leaves the normal folder byte for byte', async () => {
    const root = await tempSaveDirectory();
    const normal = savesDirectory(root, 'normal');
    const sandbox = savesDirectory(root, 'sandbox');

    for (let index = 0; index < 3; index += 1) {
      await writeSaveFile(
        normal,
        saveBody('autosave', `Autosave ${index}`, `2026-12-0${index + 1}T10:00:00.000Z`),
        new Date(`2026-12-0${index + 1}T10:00:00.000Z`),
      );
    }
    const before = new Map<string, Buffer>();
    for (const file of await readdir(normal)) {
      before.set(
        file,
        Buffer.from(await readSaveFile(normal, file.replace(/\.json$/, '')), 'utf8'),
      );
    }
    expect(before.size).toBe(3);

    await writeSaveFile(
      sandbox,
      saveBody('autosave', 'Test-run autosave', '2026-12-16T10:00:00.000Z'),
      new Date('2026-12-16T10:00:00.000Z'),
    );

    const afterFiles = await readdir(normal);
    expect(afterFiles.sort()).toEqual([...before.keys()].sort());
    for (const file of afterFiles) {
      const bytes = Buffer.from(await readSaveFile(normal, file.replace(/\.json$/, '')), 'utf8');
      expect(bytes.equals(before.get(file)!), file).toBe(true);
    }
    // The write really did land — in the sandbox, not nowhere.
    expect((await readdir(sandbox)).length).toBe(1);
  });
});
