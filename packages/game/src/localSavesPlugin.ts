import { randomBytes } from 'node:crypto';
import { existsSync, type Dirent } from 'node:fs';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join, resolve } from 'node:path';

import type { Plugin } from 'vite';

import { hasReserveSaveMarker, saveMetaFromFile, type SaveMeta } from './saveFormat.ts';

export const SAVE_ID_PATTERN = /^[0-9]{8}-[0-9]{6}-[0-9a-f]{6,16}$/;
export const SAVE_FILE_PATTERN = /^([0-9]{8}-[0-9]{6}-[0-9a-f]{6,16})\.json$/;
export const MAX_SAVE_BYTES = 20 * 1024 * 1024;

export interface SaveListEntry {
  id: string;
  meta: SaveMeta | null;
}

export class SaveStoreError extends Error {
  public readonly statusCode: number;

  public constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'SaveStoreError';
    this.statusCode = statusCode;
  }
}

export type SaveRequestHeaderValue = string | readonly string[] | undefined;
export type SaveRequestHeaders = Readonly<Record<string, SaveRequestHeaderValue>>;

export type SaveRequestCheckResult =
  { allowed: true } | { allowed: false; statusCode: 403 | 415; reason: string };

function singleHeader(headers: SaveRequestHeaders, name: string): string | null | undefined {
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  if (key === undefined) return undefined;
  const value = headers[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return value.length === 1 ? (value[0] ?? null) : null;
  return value;
}

function crossSiteWriteRejection(): SaveRequestCheckResult {
  return {
    allowed: false,
    statusCode: 403,
    reason: 'Cross-site save writes are not allowed.',
  };
}

/**
 * Browser write protection for the dev-only mutation endpoints. GET is not
 * restricted here: without Access-Control-Allow-Origin browsers already block
 * cross-site reads, while simple cross-site POSTs otherwise reach the server.
 */
export function checkLocalSaveRequest(
  method: string,
  headers: SaveRequestHeaders,
): SaveRequestCheckResult {
  const upperMethod = method.toUpperCase();
  if (upperMethod !== 'POST' && upperMethod !== 'DELETE') return { allowed: true };

  const fetchSite = singleHeader(headers, 'sec-fetch-site');
  if (fetchSite !== undefined) {
    const site = fetchSite?.trim().toLowerCase();
    if (site !== 'same-origin' && site !== 'none') return crossSiteWriteRejection();
  }

  const origin = singleHeader(headers, 'origin');
  if (origin !== undefined) {
    const host = singleHeader(headers, 'host');
    let originHost: string | null = null;
    try {
      if (origin !== null) originHost = new URL(origin).host.toLowerCase();
    } catch {
      originHost = null;
    }
    if (
      host === undefined ||
      host === null ||
      originHost === null ||
      originHost !== host.trim().toLowerCase()
    ) {
      return crossSiteWriteRejection();
    }
  }

  if (upperMethod === 'POST') {
    const contentType = singleHeader(headers, 'content-type');
    const mediaType = contentType?.split(';', 1)[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return {
        allowed: false,
        statusCode: 415,
        reason: 'Save writes need Content-Type: application/json.',
      };
    }
  }

  return { allowed: true };
}

export function isValidSaveId(id: string): boolean {
  return SAVE_ID_PATTERN.test(id);
}

function assertValidSaveId(id: string): void {
  if (!isValidSaveId(id)) throw new SaveStoreError(400, 'Invalid save id.');
}

function savePath(directory: string, id: string): string {
  assertValidSaveId(id);
  return join(directory, `${id}.json`);
}

function sortEntries(entries: readonly SaveListEntry[]): SaveListEntry[] {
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

async function readMeta(directory: string, id: string): Promise<SaveMeta | null> {
  try {
    const text = await readFile(savePath(directory, id), 'utf8');
    return saveMetaFromFile(JSON.parse(text));
  } catch {
    return null;
  }
}

/** List validly named save files. Foreign files and atomic-write temp files are ignored. */
export async function listSaveFiles(directory: string): Promise<SaveListEntry[]> {
  let files: Dirent[];
  try {
    files = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const entries = await Promise.all(
    files
      .filter((file) => file.isFile())
      .map((file) => SAVE_FILE_PATTERN.exec(file.name)?.[1])
      .filter((id): id is string => id !== undefined)
      .map(async (id) => ({ id, meta: await readMeta(directory, id) })),
  );
  return sortEntries(entries);
}

export async function readSaveFile(directory: string, id: string): Promise<string> {
  try {
    return await readFile(savePath(directory, id), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new SaveStoreError(404, 'Save not found.');
    }
    throw error;
  }
}

export function validateSaveBody(body: string): void {
  if (Buffer.byteLength(body, 'utf8') > MAX_SAVE_BYTES) {
    throw new SaveStoreError(400, 'Save file is over 20 MB.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new SaveStoreError(400, 'Save body must be JSON.');
  }
  if (!hasReserveSaveMarker(parsed)) {
    throw new SaveStoreError(400, 'Save body must have top-level "reserveSave": 1.');
  }
}

type WriteTextFile = (path: string, text: string) => Promise<void>;

async function defaultWriteTextFile(path: string, text: string): Promise<void> {
  await writeFile(path, text, 'utf8');
}

/**
 * Atomic write: the complete JSON appears at the final name only after the
 * temporary file in the same directory has been written and renamed.
 */
export async function atomicWriteTextFile(
  directory: string,
  targetFileName: string,
  text: string,
  writeTextFile: WriteTextFile = defaultWriteTextFile,
): Promise<void> {
  const temporaryName = `.${targetFileName}.${randomBytes(6).toString('hex')}.tmp`;
  const temporaryPath = join(directory, temporaryName);
  try {
    await writeTextFile(temporaryPath, text);
    await rename(temporaryPath, join(directory, targetFileName));
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

export function makeSaveId(now: Date, randomHex: string): string {
  const iso = now.toISOString();
  const date = iso.slice(0, 10).replaceAll('-', '');
  const time = iso.slice(11, 19).replaceAll(':', '');
  return `${date}-${time}-${randomHex.toLowerCase()}`;
}

/** Prune autosaves only, keeping the three newest server-generated ids. */
export async function pruneAutosaves(directory: string): Promise<void> {
  const autosaves = (await listSaveFiles(directory))
    .filter((entry): entry is { id: string; meta: SaveMeta } => entry.meta !== null)
    .filter((entry) => entry.meta.kind === 'autosave')
    .sort((first, second) => second.id.localeCompare(first.id));
  for (const entry of autosaves.slice(3)) {
    await unlink(savePath(directory, entry.id));
  }
}

/** Validate and write one save, returning the server-generated id. */
export async function writeSaveFile(
  directory: string,
  body: string,
  now: Date = new Date(),
): Promise<{ id: string }> {
  validateSaveBody(body);
  await mkdir(directory, { recursive: true });
  let id: string;
  do {
    id = makeSaveId(now, randomBytes(3).toString('hex'));
  } while (existsSync(savePath(directory, id)));
  await atomicWriteTextFile(directory, `${id}.json`, body);
  const meta = saveMetaFromFile(JSON.parse(body));
  if (meta?.kind === 'autosave') await pruneAutosaves(directory);
  return { id };
}

export async function deleteSaveFile(directory: string, id: string): Promise<void> {
  try {
    await unlink(savePath(directory, id));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new SaveStoreError(404, 'Save not found.');
    }
    throw error;
  }
}

function findRepoRoot(): string | null {
  let current = resolve(process.cwd());
  for (let depth = 0; depth < 6; depth += 1) {
    if (
      existsSync(join(current, '.artifacts')) ||
      existsSync(join(current, 'pnpm-workspace.yaml'))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function sendJson(response: ServerResponse, statusCode: number, value: unknown): void {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-cache');
  response.end(JSON.stringify(value));
}

async function readRequestBody(request: IncomingMessage): Promise<string> {
  request.setEncoding('utf8');
  let body = '';
  let size = 0;
  for await (const chunk of request) {
    const text = String(chunk);
    size += Buffer.byteLength(text, 'utf8');
    if (size > MAX_SAVE_BYTES) throw new SaveStoreError(400, 'Save file is over 20 MB.');
    body += text;
  }
  return body;
}

function saveApiError(error: unknown): { statusCode: number; message: string } {
  if (error instanceof SaveStoreError) {
    return { statusCode: error.statusCode, message: error.message };
  }
  return { statusCode: 500, message: 'Save storage failed.' };
}

export type SavesMode = 'normal' | 'sandbox';

/** Where saves live for one server mode. The sandbox exists so test and
 * verification sessions can never prune or overwrite the player's saves in
 * `.saves/` — the two modes never share a directory. */
export function savesDirectory(root: string, mode: SavesMode): string {
  return join(root, mode === 'sandbox' ? '.saves-sandbox' : '.saves');
}

/**
 * Dev-server-only local save storage. All path construction goes through an id
 * that has passed SAVE_ID_PATTERN; no client-supplied path segment reaches fs.
 */
export function localSavesPlugin(options: { mode?: SavesMode } = {}): Plugin {
  const mode = options.mode ?? 'normal';
  return {
    name: 'reserve-local-saves',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/local-saves', (request, response) => {
        void (async () => {
          try {
            const root = findRepoRoot();
            if (root === null) {
              sendJson(response, 500, { error: 'Could not find repository root.' });
              return;
            }
            const directory = savesDirectory(root, mode);
            const originalUrl = request.url ?? '/';
            const pathname = new URL(originalUrl, 'http://local-saves.invalid').pathname;
            const method = request.method ?? 'GET';
            const requestCheck = checkLocalSaveRequest(method, request.headers);
            if (!requestCheck.allowed) {
              sendJson(response, requestCheck.statusCode, { error: requestCheck.reason });
              return;
            }

            if ((pathname === '/' || pathname === '') && method === 'GET') {
              sendJson(response, 200, await listSaveFiles(directory));
              return;
            }
            if ((pathname === '/' || pathname === '') && method === 'POST') {
              const body = await readRequestBody(request);
              sendJson(response, 200, await writeSaveFile(directory, body));
              return;
            }

            const encodedId = pathname.replace(/^\//, '');
            let id: string;
            try {
              id = decodeURIComponent(encodedId);
            } catch {
              throw new SaveStoreError(400, 'Invalid save id.');
            }
            assertValidSaveId(id);
            if (method === 'GET') {
              const text = await readSaveFile(directory, id);
              response.statusCode = 200;
              response.setHeader('content-type', 'application/json; charset=utf-8');
              response.setHeader('cache-control', 'no-cache');
              response.end(text);
              return;
            }
            if (method === 'DELETE') {
              await deleteSaveFile(directory, id);
              sendJson(response, 200, { ok: true });
              return;
            }
            sendJson(response, 404, { error: 'Not found.' });
          } catch (error) {
            const failure = saveApiError(error);
            sendJson(response, failure.statusCode, { error: failure.message });
          }
        })();
      });
    },
  };
}
