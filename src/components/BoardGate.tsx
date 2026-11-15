// #ENG Import the canvas only after the server confirms access in managed mode.
// #RU В managed-режиме загружаем Canvas после подтверждения доступа сервером.
import { lazy, Suspense, useEffect, useState } from 'react';
import { api, ApiError, type Board } from '../lib/api';
import { syncConfig } from '../lib/config';

const App = lazy(() => import('../App'));

export default function BoardGate() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!syncConfig.managed) return;
    const controller = new AbortController();
    const path = `/api/boards/${encodeURIComponent(syncConfig.boardId)}`;
    api<{ board: Board }>(`${path}/open`, {
      method: 'POST',
      signal: controller.signal,
    })
      .catch((error: unknown) => {
        if (
          error instanceof ApiError &&
          error.status === 404 &&
          error.serverMessage === 'Route not found.'
        )
          return api<{ board: Board }>(path, { signal: controller.signal });
        throw error;
      })
      .then((data) => setBoard(data.board))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, []);

  if (error)
    return (
      <main className="app-loading">
        <section className="auth-form-card">
          <h1 className="mb-4 text-xl font-semibold">Не удалось открыть доску</h1>
          <p role="alert" className="mb-6">
            {error}
          </p>
          <a href="/?dashboard=1" className="button-primary">
            Войти или выбрать доску
          </a>
        </section>
      </main>
    );
  if (syncConfig.managed && !board)
    return (
      <p role="status" className="app-loading">
        Проверка доступа…
      </p>
    );
  return (
    <Suspense
      fallback={
        <p className="app-loading" role="status">
          Загрузка доски…
        </p>
      }
    >
      <App
        readOnly={Boolean(board && !['owner', 'editor'].includes(board.role || ''))}
        title={board?.title}
        workspaceId={board?.workspaceId}
        role={board?.role}
        onTitleChanged={(title) => setBoard((current) => current && { ...current, title })}
      />
    </Suspense>
  );
}
