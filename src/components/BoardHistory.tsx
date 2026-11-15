import { useEffect, useId, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { syncConfig } from '../lib/config';
import {
  createBoardSnapshot,
  getBoardRole,
  clearBoardObjects,
  putBoardObject,
  undoManager,
  ydoc,
} from '../lib/yjs';
import { parseBoardFile } from '../lib/board-file.js';
import { useCanvasStore } from '../stores/canvasStore';
import { ModalDialog } from './ModalDialog';

interface Snapshot {
  id: string;
  title: string;
  created_at: string;
}
export function BoardHistory({ readOnly, onClose }: { readOnly: boolean; onClose: () => void }) {
  const titleId = useId();
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/api/boards/${encodeURIComponent(syncConfig.boardId)}/snapshots`;
  async function refresh() {
    const data = await api<{ snapshots: Snapshot[] }>(path);
    setSnapshots(data.snapshots);
  }
  useEffect(() => {
    void refresh().catch((error) => setError(error.message));
  }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await createBoardSnapshot(String(new FormData(form).get('title')));
      await refresh();
      form.reset();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Ошибка снимка.');
    } finally {
      setBusy(false);
    }
  }
  async function restore(snapshot: Snapshot) {
    if (
      !window.confirm(
        `Восстановить холст «${snapshot.title}»? Текущее состояние будет сохранено отдельным снимком.`,
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      const data = await api(path + '/' + snapshot.id);
      const objects = parseBoardFile(JSON.stringify(data));
      await createBoardSnapshot('Перед восстановлением ' + new Date().toLocaleString('ru-RU'));
      const role = getBoardRole();
      if (role !== undefined && role !== 'owner' && role !== 'editor')
        throw new Error('Для восстановления нужны права редактирования доски.');
      undoManager.stopCapturing();
      ydoc.transact(() => {
        clearBoardObjects();
        objects.forEach(putBoardObject);
      });
      undoManager.stopCapturing();
      useCanvasStore.setState({ selectedIds: [], mindMapBranch: null, editingId: null });
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Ошибка восстановления.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalDialog
      className="editor-dialog theme-scope m-auto w-[calc(100%-2.5rem)] max-w-xl rounded-2xl bg-transparent p-0 shadow-xl backdrop:bg-black/30"
      labelledBy={titleId}
      onClose={onClose}
      busy={busy}
    >
      <section className="max-h-[80vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-6 shadow-xl">
        <header className="mb-5 flex items-center justify-between">
          <h2 id={titleId} className="text-lg font-semibold">
            Снимки холста
          </h2>
          <button disabled={busy} onClick={onClose} aria-label="Закрыть историю">
            ×
          </button>
        </header>
        {error && (
          <p role="alert" className="mb-4 text-sm text-red-600">
            {error}
          </p>
        )}
        {!readOnly && (
          <form onSubmit={create} className="mb-5 flex gap-2">
            <input
              name="title"
              required
              maxLength={160}
              placeholder="Название снимка"
              aria-label="Название снимка"
              className="min-w-0 flex-1 rounded border p-2 text-sm"
            />
            <button
              disabled={busy}
              className="rounded bg-blue-600 px-3 text-sm text-white disabled:opacity-50"
            >
              Создать снимок
            </button>
          </form>
        )}
        <ul className="space-y-3">
          {snapshots.map((snapshot) => (
            <li
              key={snapshot.id}
              className="flex items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div>
                <p className="text-sm font-medium">{snapshot.title}</p>
                <p className="text-xs text-gray-500">
                  {new Date(snapshot.created_at).toLocaleString('ru-RU')}
                </p>
              </div>
              {!readOnly && (
                <button
                  disabled={busy}
                  onClick={() => void restore(snapshot)}
                  className="text-sm text-blue-600 disabled:opacity-50"
                >
                  Восстановить
                </button>
              )}
            </li>
          ))}
        </ul>
        {!snapshots.length && <p className="text-sm text-gray-500">Снимков пока нет.</p>}
      </section>
    </ModalDialog>
  );
}
