import { hasReserveSaveMarker, type ReserveSaveFile, type SaveMeta } from './saveFormat';
import { SAVES_UNREACHABLE_TEXT } from './saveViewModel';

export interface SaveListEntry {
  id: string;
  meta: SaveMeta | null;
}

function devServerError(): Error {
  return new Error(SAVES_UNREACHABLE_TEXT);
}

async function responseError(response: Response): Promise<Error> {
  let reason = '';
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string') reason = body.error;
  } catch {
    reason = '';
  }
  if (response.status === 404 && reason === '') return devServerError();
  return new Error(reason || `Save request failed (${response.status}).`);
}

async function fetchJson(input: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch {
    throw devServerError();
  }
  if (!response.ok) throw await responseError(response);
  try {
    return await response.json();
  } catch {
    throw devServerError();
  }
}

function validListEntry(value: unknown): value is SaveListEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as { id?: unknown; meta?: unknown };
  return typeof entry.id === 'string' && (entry.meta === null || typeof entry.meta === 'object');
}

export async function listSaves(): Promise<SaveListEntry[]> {
  const value = await fetchJson('/local-saves');
  if (!Array.isArray(value) || !value.every(validListEntry)) throw devServerError();
  return value;
}

export async function fetchSave(id: string): Promise<ReserveSaveFile> {
  const value = await fetchJson(`/local-saves/${encodeURIComponent(id)}`);
  if (!hasReserveSaveMarker(value)) throw new Error('Save file is not a Reserve save.');
  return value as ReserveSaveFile;
}

export async function postSave(file: ReserveSaveFile): Promise<{ id: string }> {
  const value = await fetchJson('/local-saves', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(file),
  });
  if (
    typeof value !== 'object' ||
    value === null ||
    typeof (value as { id?: unknown }).id !== 'string'
  ) {
    throw devServerError();
  }
  return value as { id: string };
}

export async function deleteSave(id: string): Promise<void> {
  await fetchJson(`/local-saves/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
