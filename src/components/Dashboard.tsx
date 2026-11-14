import { useEffect, useState, type FormEvent } from 'react';
import { api, type Account, type Board, type Workspace } from '../lib/api';
import { WorkspaceMembers } from './WorkspaceMembers';

export default function Dashboard() {
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [register, setRegister] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [boards, setBoards] = useState<Board[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [boardsLoading, setBoardsLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<{ user: Account | null }>('/api/me', { signal: controller.signal })
      .then((data) => setUser(data.user))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    api<{ workspaces: Workspace[] }>('/api/workspaces', { signal: controller.signal })
      .then((data) => {
        setWorkspaces(data.workspaces);
        setWorkspaceId(data.workspaces[0]?.id || '');
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    setBoards([]);
    if (!workspaceId) return;
    const controller = new AbortController();
    setBoardsLoading(true);
    api<{ boards: Board[] }>(`/api/boards?workspaceId=${encodeURIComponent(workspaceId)}`, {
      signal: controller.signal,
    })
      .then((data) => setBoards(data.boards))
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBoardsLoading(false);
      });
    return () => controller.abort();
  }, [workspaceId]);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const data = await api<{ user: Account }>(`/api/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(form)),
      });
      setUser(data.user);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось войти.');
    } finally {
      setBusy(false);
    }
  }

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setError('');
    try {
      const data = await api<{ workspace: Workspace }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(form)),
      });
      setWorkspaces((current) => [...current, data.workspace]);
      setWorkspaceId(data.workspace.id);
      element.reset();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось создать пространство.');
    } finally {
      setBusy(false);
    }
  }

  async function createBoard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const data = await api<{ board: Board }>('/api/boards', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, title: form.get('title') }),
      });
      window.location.assign(`/?board=${encodeURIComponent(data.board.id)}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось создать доску.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
      setUser(null);
      setWorkspaces([]);
      setWorkspaceId('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось выйти.');
    } finally {
      setBusy(false);
    }
  }

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const canEdit = workspace && ['owner', 'editor'].includes(workspace.role);
  const inputClass =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none';
  const buttonClass =
    'rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';

  return (
    <main
      className="min-h-screen bg-slate-50 px-6 py-8 text-slate-800"
      style={{ fontFamily: 'Inter, sans-serif' }}
    >
      <header className="mx-auto mb-10 flex max-w-6xl items-center justify-between gap-4">
        <a href="/?dashboard=1" className="text-xl font-bold">
          Amartu
        </a>
        {user && (
          <div className="flex items-center gap-4 text-sm">
            <span>{user.displayName}</span>
            <button
              disabled={busy}
              onClick={() => void logout()}
              className="text-gray-500 hover:text-blue-600"
            >
              Выйти
            </button>
          </div>
        )}
      </header>
      {error && (
        <div
          role="alert"
          className="mx-auto mb-6 max-w-6xl rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}
      {loading ? (
        <p role="status" className="text-center">
          Загрузка…
        </p>
      ) : !user ? (
        <section className="mx-auto max-w-sm rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="mb-6 text-2xl font-semibold">
            {register ? 'Создать аккаунт' : 'Вход в Amartu'}
          </h1>
          <form onSubmit={authenticate} className="flex flex-col gap-4">
            {register && (
              <label className="text-sm">
                Имя
                <input
                  name="displayName"
                  autoComplete="name"
                  maxLength={120}
                  required
                  className={inputClass}
                />
              </label>
            )}
            <label className="text-sm">
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={320}
                required
                className={inputClass}
              />
            </label>
            <label className="text-sm">
              Пароль
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={10}
                maxLength={256}
                required
                className={inputClass}
              />
            </label>
            <button disabled={busy} className={buttonClass}>
              {busy ? 'Подождите…' : register ? 'Зарегистрироваться' : 'Войти'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => {
              setRegister(!register);
              setError('');
            }}
            className="mt-5 text-sm text-blue-600"
          >
            {register ? 'Уже есть аккаунт' : 'Создать аккаунт'}
          </button>
        </section>
      ) : (
        <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-[240px_1fr]">
          <aside>
            <h2 className="mb-3 font-semibold">Пространства</h2>
            <nav className="mb-8 flex flex-col gap-2">
              {workspaces.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setWorkspaceId(item.id)}
                  className={`rounded-lg px-3 py-2 text-left text-sm ${workspaceId === item.id ? 'bg-blue-100 text-blue-700' : 'hover:bg-gray-100'}`}
                >
                  {item.name}
                </button>
              ))}
            </nav>
            <form onSubmit={createWorkspace} className="flex flex-col gap-3">
              <h2 className="font-semibold">Новое пространство</h2>
              <input
                name="name"
                placeholder="Название"
                aria-label="Название пространства"
                required
                maxLength={120}
                className={inputClass}
              />
              <input
                name="slug"
                placeholder="team-name"
                aria-label="Адрес пространства"
                pattern="[a-z0-9][a-z0-9-]{2,63}"
                title="От 3 до 64 строчных латинских букв, цифр или дефисов"
                required
                className={inputClass}
              />
              <button disabled={busy} className={buttonClass}>
                Создать
              </button>
            </form>
          </aside>
          <section>
            <h1 className="mb-5 text-2xl font-semibold">
              {workspace?.name || 'Создайте первое пространство'}
            </h1>
            {workspace && (
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Найти доску"
                aria-label="Найти доску"
                className={`${inputClass} mb-5`}
              />
            )}
            {canEdit && (
              <form onSubmit={createBoard} className="mb-6 flex gap-3">
                <input
                  name="title"
                  placeholder="Название новой доски"
                  aria-label="Название новой доски"
                  required
                  maxLength={240}
                  className={inputClass}
                />
                <button disabled={busy} className={`${buttonClass} whitespace-nowrap`}>
                  Создать доску
                </button>
              </form>
            )}
            {boardsLoading ? (
              <p role="status">Загрузка досок…</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {boards
                  .filter((board) =>
                    board.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
                  )
                  .map((board) => (
                    <a
                      key={board.id}
                      href={`/?board=${encodeURIComponent(board.id)}`}
                      className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow-md"
                    >
                      <div className="mb-4 h-24 rounded-lg bg-slate-50" />
                      <h2 className="break-words font-medium">{board.title}</h2>
                      {board.updatedAt && (
                        <p className="mt-2 text-xs text-gray-500">
                          {new Date(board.updatedAt).toLocaleDateString('ru-RU')}
                        </p>
                      )}
                    </a>
                  ))}
              </div>
            )}
            {workspace && !boardsLoading && boards.length === 0 && (
              <p className="text-sm text-gray-500">В этом пространстве пока нет досок.</p>
            )}
            {workspace && (
              <WorkspaceMembers
                key={workspaceId}
                workspaceId={workspaceId}
                canManage={workspace.role === 'owner'}
                onRoleChanged={() => {
                  api<{ workspaces: Workspace[] }>('/api/workspaces')
                    .then((data) => setWorkspaces(data.workspaces))
                    .catch((error) => setError(error.message));
                }}
              />
            )}
          </section>
        </div>
      )}
    </main>
  );
}
