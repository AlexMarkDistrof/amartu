import { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ModalDialog } from './ModalDialog';

interface Session {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

interface SessionList {
  sessions: Session[];
  hasMore: boolean;
}

const formatTime = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });
const endpoint = '/api/auth/sessions';

export function AccountSessions() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon-button"
        title="Активные сессии"
        aria-label="Активные сессии"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ShieldCheck size={18} aria-hidden="true" />
      </button>
      {open && <SessionDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SessionDialog({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<SessionList>();
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const others = data?.sessions.some((session) => !session.current);

  useEffect(() => {
    const controller = new AbortController();
    api<SessionList>(endpoint, { signal: controller.signal })
      .then(setData)
      .catch((problem) => {
        if (controller.signal.aborted) return;
        setData(undefined);
        setError(problem.message);
      });
    return () => controller.abort();
  }, [reload]);

  async function revoke(target: string) {
    if (pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const { revoked } = await api<{ revoked: number }>(`${endpoint}/${target}`, {
        method: 'DELETE',
      });
      setConfirmOthers(false);
      setData(
        (previous) =>
          previous && {
            ...previous,
            sessions: previous.sessions.filter((session) =>
              target === 'others' ? session.current : session.id !== target,
            ),
            hasMore: target !== 'others' && previous.hasMore,
          },
      );
      if (revoked) setNotice(`Завершено сессий — ${revoked}.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Не удалось завершить сессию.');
      if (problem instanceof ApiError && problem.status === 401) setConfirmOthers(false);
    } finally {
      setReload((value) => value + 1);
      setPending(false);
    }
  }

  return (
    <ModalDialog
      labelledBy="account-sessions-title"
      className="theme-dialog theme-scope !w-[min(540px,calc(100vw-24px))]"
      onClose={onClose}
      busy={pending}
    >
      <header className="!m-0 items-center justify-between gap-3 border-b border-[var(--border)] p-4">
        <h2 id="account-sessions-title" className="!m-0">
          Активные сессии
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть активные сессии"
          onClick={onClose}
          disabled={pending}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-3 p-4">
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!data && !error && <p role="status">Загружаем сессии…</p>}
        {!data && error && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setError('');
              setReload((value) => value + 1);
            }}
          >
            Повторить
          </button>
        )}
        {data && (
          <>
            <ul
              aria-label="Сессии аккаунта"
              className="max-h-[48dvh] divide-y divide-[var(--border)] overflow-auto"
            >
              {data.sessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-1 py-3"
                >
                  <div className="text-sm">
                    <strong>
                      {session.current
                        ? 'Текущая сессия'
                        : `Вход ${formatTime.format(new Date(session.createdAt))}`}
                    </strong>
                    <div className="text-xs text-[var(--muted)]">
                      Действует до{' '}
                      <time dateTime={session.expiresAt}>
                        {formatTime.format(new Date(session.expiresAt))}
                      </time>
                    </div>
                  </div>
                  {!session.current && (
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={pending || confirmOthers}
                      aria-label={`Завершить сессию от ${formatTime.format(new Date(session.createdAt))}`}
                      onClick={() => void revoke(session.id)}
                    >
                      Завершить
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {data.hasMore && <p className="text-sm">Показаны последние 50 сессий.</p>}
            {!others && <p>Других активных сессий нет.</p>}
            {others && !confirmOthers && (
              <button
                type="button"
                className="button-secondary"
                disabled={pending}
                onClick={() => setConfirmOthers(true)}
              >
                Завершить все другие сессии
              </button>
            )}
            {others && confirmOthers && (
              <div className="space-y-2 border-t border-[var(--border)] pt-3">
                <p>На других устройствах потребуется войти заново.</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={pending}
                    onClick={() => setConfirmOthers(false)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="button-primary"
                    disabled={pending}
                    onClick={() => void revoke('others')}
                  >
                    Подтвердить завершение
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </ModalDialog>
  );
}
