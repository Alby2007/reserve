import type { ReserveSaveFile } from './saveFormat';

/**
 * Runs one manual save attempt: build the file, wait for any autosave already
 * writing, then write. Building happens before the first await, so the saved
 * world is the moment Save was pressed rather than whatever the running
 * simulation reaches while the write waits.
 *
 * Every failure — building included — reports through onFailed and resolves
 * false instead of throwing. A save file cannot be built at all while the
 * world fails validation (a negative account balance, say), and a build throw
 * escaping the click handler was the playtest's invisible Save button: no
 * message, and the busy state never even engaging.
 */
export async function attemptManualSave(
  buildFile: () => ReserveSaveFile,
  waitForInFlight: () => Promise<void>,
  postSave: (file: ReserveSaveFile) => Promise<unknown>,
  onSaved: () => void,
  onFailed: (message: string) => void,
): Promise<boolean> {
  try {
    const file = buildFile();
    await waitForInFlight();
    await postSave(file);
    onSaved();
    return true;
  } catch (error) {
    onFailed(error instanceof Error ? error.message : String(error));
    return false;
  }
}

/**
 * The autosave write with failure reporting that does not spam: a failure
 * shows once, and an identical failure while the same broken state persists
 * (the world stays invalid, the server stays down) is suppressed. A successful
 * save re-arms the reporting, so if the world recovers and later breaks again
 * the player hears about it — and each failure still rejects so the scheduler
 * knows the write did not land.
 */
export function createAutosaveWriter(
  buildFile: () => ReserveSaveFile,
  postSave: (file: ReserveSaveFile) => Promise<unknown>,
  showMessage: (text: string, tone: 'info' | 'alert') => void,
): () => Promise<void> {
  let lastFailureMessage: string | null = null;
  return async () => {
    try {
      await postSave(buildFile());
      lastFailureMessage = null;
      showMessage('Autosaved', 'info');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastFailureMessage) {
        showMessage(`Autosave failed: ${message}`, 'alert');
        lastFailureMessage = message;
      }
      throw error;
    }
  };
}
