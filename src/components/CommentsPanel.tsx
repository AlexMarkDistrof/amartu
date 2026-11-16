import { useEffect, useState, type FormEvent } from 'react';
import { api, type Account } from '../lib/api';
import { syncConfig } from '../lib/config';
import { useCanvasObjects } from '../hooks/useCanvasObjects';
import { useCanvasStore } from '../stores/canvasStore';

interface Thread {
  id: string;
  object_id: string | null;
  created_by: string;
  resolved_at: string | null;
  comments: { id: string; body: string; authorId: string; authorName: string; createdAt: string }[];
}
export function CommentsPanel({ role }: { role: string }) {
  const open = useCanvasStore((state) => state.isCommentsOpen);
  const setOpen = useCanvasStore((state) => state.setCommentsOpen);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [userId, setUserId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const objects = useCanvasObjects();
  const selectedId = useCanvasStore((state) => state.selectedIds[0]);
  const legacyComments = objects.find((object) => object.id === targetId)?.comments || [];
  const canComment = ['owner', 'editor', 'commenter'].includes(role);
  const path = `/api/boards/${encodeURIComponent(syncConfig.boardId)}/threads`;
  useEffect(() => {
    setTargetId(selectedId || '');
  }, [selectedId]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    let controller: AbortController | undefined;
    async function refresh() {
      controller?.abort();
      controller = new AbortController();
      try {
        const data = await api<{ threads: Thread[] }>(path, { signal: controller.signal });
        if (active) setThreads(data.threads);
      } catch (error) {
        if (active && !controller.signal.aborted)
          setError(error instanceof Error ? error.message : 'Ошибка загрузки.');
      }
    }
    void api<{ user: Account }>('/api/me')
      .then((data) => {
        if (active) setUserId(data.user?.id || '');
      })
      .catch(() => undefined);
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
      controller?.abort();
    };
  }, [open, path]);

  async function submit(event: FormEvent<HTMLFormElement>, threadId?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await api(threadId ? `${path}/${threadId}/comments` : path, {
        method: 'POST',
        body: JSON.stringify({
          body: new FormData(form).get('body'),
          ...(targetId && !threadId && { objectId: targetId }),
        }),
      });
      form.reset();
      const data = await api<{ threads: Thread[] }>(path);
      setThreads(data.threads);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Ошибка комментария.');
    } finally {
      setBusy(false);
    }
  }
  async function resolve(thread: Thread) {
    setBusy(true);
    setError('');
    try {
      await api(`${path}/${thread.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolved: !thread.resolved_at }),
      });
      const data = await api<{ threads: Thread[] }>(path);
      setThreads(data.threads);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Ошибка изменения обсуждения.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="absolute bottom-6 left-24 z-50 rounded-xl border bg-white px-4 py-3 text-sm shadow-sm max-[480px]:left-3"
      >
        Комментарии
      </button>
      {open && (
        <aside
          aria-label="Комментарии доски"
          className="absolute right-4 top-20 bottom-24 z-[80] w-80 max-w-[90vw] overflow-auto rounded-xl border bg-white p-4 shadow-xl"
        >
          <header className="mb-4 flex justify-between">
            <h2 className="font-semibold">Комментарии</h2>
            <button onClick={() => setOpen(false)} aria-label="Закрыть комментарии">
              ×
            </button>
          </header>
          {error && (
            <p role="alert" className="mb-3 text-xs text-red-600">
              {error}
            </p>
          )}
          {canComment && (
            <form onSubmit={(event) => void submit(event)} className="mb-5 space-y-2">
              <select
                value={targetId}
                onChange={(event) => setTargetId(event.target.value)}
                aria-label="Привязка комментария"
                className="w-full rounded border bg-white p-2 text-sm"
              >
                <option value="">Вся доска</option>
                {objects.map((object) => (
                  <option key={object.id} value={object.id}>
                    {object.text?.slice(0, 40) || object.type} · {object.id.slice(0, 6)}
                  </option>
                ))}
              </select>
              <textarea
                name="body"
                required
                maxLength={10000}
                aria-label="Новый комментарий"
                placeholder="Начать обсуждение…"
                className="w-full rounded border p-2 text-sm"
              />
              <button
                disabled={busy}
                className="rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                Отправить
              </button>
            </form>
          )}
          {legacyComments.length > 0 && (
            <details className="mb-4 rounded border p-3 text-sm">
              <summary>Ранее добавленные заметки</summary>
              {legacyComments.map((body, index) => (
                <p key={index} className="mt-2 whitespace-pre-wrap break-words">
                  {body}
                </p>
              ))}
            </details>
          )}
          <ul className="space-y-4">
            {threads.map((thread) => (
              <li key={thread.id} className="rounded-lg border p-3">
                <p className="mb-2 text-xs text-gray-500">
                  {thread.object_id
                    ? objects
                        .find((object) => object.id === thread.object_id)
                        ?.text?.slice(0, 40) || 'Объект доски'
                    : 'Вся доска'}
                  {thread.resolved_at && ' · Решено'}
                </p>
                {thread.comments.map((comment) => (
                  <article key={comment.id} className="mb-3">
                    <p className="text-xs font-medium">
                      {comment.authorName}{' '}
                      <time className="font-normal text-gray-400">
                        {new Date(comment.createdAt).toLocaleString('ru-RU')}
                      </time>
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm">{comment.body}</p>
                  </article>
                ))}
                {canComment && !thread.resolved_at && (
                  <form onSubmit={(event) => void submit(event, thread.id)}>
                    <textarea
                      name="body"
                      required
                      maxLength={10000}
                      aria-label="Ответ в обсуждении"
                      className="w-full rounded border p-2 text-sm"
                    />
                    <button disabled={busy} className="text-xs text-blue-600 disabled:opacity-50">
                      Ответить
                    </button>
                  </form>
                )}
                {canComment &&
                  (thread.created_by === userId || ['owner', 'editor'].includes(role)) && (
                    <button
                      disabled={busy}
                      onClick={() => void resolve(thread)}
                      className="mt-2 text-xs text-gray-500"
                    >
                      {thread.resolved_at ? 'Открыть снова' : 'Отметить решённым'}
                    </button>
                  )}
              </li>
            ))}
          </ul>
          {!threads.length && <p className="text-sm text-gray-500">Обсуждений пока нет.</p>}
        </aside>
      )}
    </>
  );
}
