import { useEffect, useState } from 'react';

import { deleteSave, fetchSave, listSaves, type SaveListEntry } from './saveClient';
import { buildSavesScreenModel, DELETE_CONFIRM_TEXT } from './saveViewModel';
import { GameController } from './gameController';

interface SavesScreenProps {
  onBack: () => void;
  onLoad: (controller: GameController) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function SavesScreen({ onBack, onLoad }: SavesScreenProps) {
  const [entries, setEntries] = useState<SaveListEntry[] | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    listSaves()
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
      })
      .catch(() => {
        if (cancelled) return;
        setEntries([]);
        setUnreachable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const model = buildSavesScreenModel({
    entries: entries ?? [],
    unreachable,
    now: new Date(),
    loadingId,
    deleteConfirmId,
    rowErrors,
  });

  const loadRow = async (id: string): Promise<void> => {
    setLoadingId(id);
    setRowErrors((errors) => ({ ...errors, [id]: '' }));
    try {
      const file = await fetchSave(id);
      onLoad(GameController.fromSave(file));
    } catch (error) {
      setRowErrors((errors) => ({ ...errors, [id]: errorMessage(error) }));
      setLoadingId(null);
    }
  };

  const deleteRow = async (id: string): Promise<void> => {
    try {
      await deleteSave(id);
      setEntries((current) => current?.filter((entry) => entry.id !== id) ?? current);
      setDeleteConfirmId(null);
    } catch (error) {
      setRowErrors((errors) => ({ ...errors, [id]: errorMessage(error) }));
    }
  };

  return (
    <div className="saves-screen" aria-label="Saves">
      <section className="saves-panel">
        <div className="saves-heading-row">
          <div>
            <h1>Saves</h1>
            <p>Choose a save to keep playing.</p>
          </div>
          <button type="button" onClick={onBack}>
            Back
          </button>
        </div>

        {entries === null && <p className="saves-state">Loading saves…</p>}
        {entries !== null && model.kind !== 'ready' && (
          <p className="saves-state">{model.message}</p>
        )}
        {entries !== null && model.kind === 'ready' && (
          <div className="save-list">
            {model.rows.map((row) => (
              <article className={`save-row${row.greyed ? ' greyed' : ''}`} key={row.id}>
                <div className="save-row-main">
                  <div className="save-row-title-line">
                    <strong>{row.loading ? 'Loading…' : row.title}</strong>
                    {row.autosaveTag && <span className="autosave-tag">Autosave</span>}
                  </div>
                  {row.locationLine !== null && (
                    <span>
                      {row.locationLine} · {row.dayLine}
                    </span>
                  )}
                  {row.netWorthText !== null && (
                    <span>
                      {row.netWorthText} · {row.savedAtText}
                    </span>
                  )}
                  {row.note !== null && <span className="save-row-note">{row.note}</span>}
                  {row.error !== null && row.error !== '' && (
                    <span className="save-row-error" role="alert">
                      {row.error}
                    </span>
                  )}
                  {row.confirmDelete && (
                    <div className="save-delete-confirm" role="alert">
                      <span>{DELETE_CONFIRM_TEXT}</span>
                      <button type="button" onClick={() => void deleteRow(row.id)}>
                        Delete
                      </button>
                      <button type="button" onClick={() => setDeleteConfirmId(null)}>
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
                <div className="save-row-actions">
                  {row.status !== 'unreadable' && (
                    <button
                      className="save-load-button"
                      disabled={row.loadDisabled}
                      type="button"
                      onClick={() => void loadRow(row.id)}
                    >
                      Load
                    </button>
                  )}
                  {!row.confirmDelete && (
                    <button
                      disabled={row.deleteDisabled}
                      type="button"
                      onClick={() => setDeleteConfirmId(row.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
