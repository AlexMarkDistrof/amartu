import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type Account, type Board, type BoardListItem, type Workspace } from '../lib/api';
import { WorkspaceMembers } from './WorkspaceMembers';
import {
  ArrowLeft,
  ArrowUpRight,
  LayoutGrid,
  LogOut,
  Plus,
  Search,
  Users,
  Palette,
  ChevronRight,
  Sparkles,
  Layers3,
  ArrowRight,
  Star,
  Clock3,
  Archive,
} from 'lucide-react';
import { Brand } from './Brand';
import { ThemePicker, ThemeGallery } from './ThemePicker';
import { BoardPreview } from './BoardPreview';
import { BoardCard, type BoardCardAction } from './BoardCard';
import { RenameBoardDialog } from './RenameBoardDialog';
import { ArchiveBoardDialog } from './ArchiveBoardDialog';
import { AccountSessions } from './AccountSessions';

const RECENT_BOARD_LIMIT = 20;
type BoardListMode = 'all' | 'favorites' | 'recent' | 'archive';

export default function Dashboard() {
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [register, setRegister] = useState(
    () => new URLSearchParams(window.location.search).get('auth') === 'register',
  );
  const [view, setView] = useState<'boards' | 'members' | 'appearance'>('boards');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [boards, setBoards] = useState<BoardListItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [listMode, setListMode] = useState<BoardListMode>('all');
  const [boardAction, setBoardAction] = useState<{
    board: BoardListItem;
    action: BoardCardAction;
  } | null>(null);
  const archiveList = listMode === 'archive';
  const [pendingFavorites, setPendingFavorites] = useState<ReadonlySet<string>>(new Set());
  const favoriteFilter = useRef<HTMLButtonElement>(null);
  const recentFilter = useRef<HTMLButtonElement>(null);
  const archiveFilter = useRef<HTMLButtonElement>(null);
  const favoriteRequests = useRef(
    new Map<string, { workspaceId: string; result: Promise<{ favorite: boolean }> }>(),
  );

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
        const requested = new URLSearchParams(window.location.search).get('workspace');
        setWorkspaceId(
          data.workspaces.find((item) => item.id === requested)?.id || data.workspaces[0]?.id || '',
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    setBoards([]);
    setBoardsLoading(Boolean(workspaceId));
    if (!workspaceId) return;
    const controller = new AbortController();
    const pending = Array.from(favoriteRequests.current.values())
      .filter((request) => request.workspaceId === workspaceId)
      .map((request) => request.result);
    // #ENG Returning to a workspace reads the list after any pending favorite changes there.
    // #RU При возврате в пространство читаем список после незавершённых изменений избранного.
    void Promise.allSettled(pending)
      .then(async () => {
        if (controller.signal.aborted) return;
        const data = await api<{ boards: BoardListItem[] }>(
          `/api/boards?workspaceId=${encodeURIComponent(workspaceId)}${archiveList ? '&archived=1' : ''}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) setBoards(data.boards);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBoardsLoading(false);
      });
    return () => controller.abort();
  }, [workspaceId, archiveList]);

  async function toggleFavorite(board: BoardListItem, trigger: HTMLButtonElement) {
    if (favoriteRequests.current.has(board.id)) return;
    setError('');
    const result = api<{ favorite: boolean }>(
      `/api/boards/${encodeURIComponent(board.id)}/favorite`,
      {
        method: 'PATCH',
        body: JSON.stringify({ favorite: !board.favorite }),
      },
    );
    favoriteRequests.current.set(board.id, { workspaceId: board.workspaceId, result });
    setPendingFavorites(new Set(favoriteRequests.current.keys()));
    try {
      const { favorite } = await result;
      const filter = favoriteFilter.current;
      if (
        !favorite &&
        document.activeElement === trigger &&
        filter?.getAttribute('aria-pressed') === 'true'
      )
        filter.focus();
      setBoards((current) =>
        current.map((item) => (item.id === board.id ? { ...item, favorite } : item)),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось изменить избранное.');
    } finally {
      favoriteRequests.current.delete(board.id);
      setPendingFavorites(new Set(favoriteRequests.current.keys()));
    }
  }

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
      window.location.assign('/');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось выйти.');
    } finally {
      setBusy(false);
    }
  }

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const canEdit = workspace && ['owner', 'editor'].includes(workspace.role);
  const workspaceBoards = boards.filter(
    (board) => board.workspaceId === workspaceId && Boolean(board.archivedAt) === archiveList,
  );
  let listedBoards = workspaceBoards;
  if (listMode === 'favorites') listedBoards = workspaceBoards.filter((board) => board.favorite);
  if (listMode === 'recent') {
    listedBoards = workspaceBoards
      .filter((board) => board.lastOpenedAt)
      .sort((a, b) => Date.parse(b.lastOpenedAt!) - Date.parse(a.lastOpenedAt!))
      .slice(0, RECENT_BOARD_LIMIT);
  }
  const search = query.trim().toLocaleLowerCase();
  const filteredBoards = listedBoards.filter((board) =>
    board.title.toLocaleLowerCase().includes(search),
  );
  const filteredListEmpty = listMode !== 'all' && listedBoards.length === 0;
  const listTitle = {
    all: 'Все доски',
    favorites: 'Избранные доски',
    recent: 'Недавние доски',
    archive: 'Архив досок',
  };
  const emptyList = {
    all: null,
    recent: [
      'Недавних досок пока нет',
      'Откройте доску в этом пространстве, чтобы она появилась здесь.',
    ],
    favorites: ['В избранном пока пусто', 'Отметьте нужную доску звёздочкой в общем списке.'],
    archive: ['Архив пока пуст', 'Удалённые доски появляются здесь.'],
  }[listMode];

  function toggleListMode(mode: Exclude<BoardListMode, 'all'>) {
    setListMode((current) => (current === mode ? 'all' : mode));
  }

  if (loading)
    return (
      <main className="app-loading" role="status">
        Открываем ваше пространство…
      </main>
    );

  if (!user)
    return (
      <div className="auth-page">
        <header className="auth-header">
          <Brand />
          <div className="nav-actions">
            <ThemePicker />
            <a href="/" className="button-quiet">
              <ArrowLeft size={14} />
              На главную
            </a>
          </div>
        </header>
        <main className="auth-layout">
          <section className="auth-story">
            <p className="eyebrow">Место для следующей идеи</p>
            <h1>
              Начинается
              <br />с вас.
              <br />
              <span>Растёт вместе.</span>
            </h1>
            <p>
              Создайте пространство, соберите команду
              <br />и дайте мыслям форму.
            </p>
            <BoardPreview compact />
          </section>
          <section className="auth-form-card" aria-label={register ? 'Регистрация' : 'Вход'}>
            <div className="auth-card-heading">
              <span className="auth-mini-mark">a.</span>
              <h2>{register ? 'Добро пожаловать в Amartu' : 'Рады видеть вас снова'}</h2>
              <p>
                {register ? 'Ваше пространство начинается здесь.' : 'Ваши идеи ждут продолжения.'}
              </p>
            </div>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <form onSubmit={authenticate} className="auth-form">
              {register && (
                <label>
                  Как к вам обращаться
                  <input
                    name="displayName"
                    autoComplete="name"
                    placeholder="Ваше имя"
                    maxLength={120}
                    required
                    className="field"
                  />
                </label>
              )}
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.ru"
                  maxLength={320}
                  required
                  className="field"
                />
              </label>
              <label>
                Пароль
                <input
                  name="password"
                  type="password"
                  autoComplete={register ? 'new-password' : 'current-password'}
                  minLength={10}
                  maxLength={256}
                  placeholder={register ? 'Минимум 10 символов' : 'Ваш пароль'}
                  required
                  className="field"
                />
              </label>
              <button disabled={busy} className="button-primary auth-submit">
                {busy ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти в пространство'}
                <ArrowRight size={16} />
              </button>
            </form>
            <p className="auth-switch">
              {register ? 'Уже с нами?' : 'Впервые здесь?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setRegister(!register);
                  setError('');
                }}
              >
                {register ? 'Войти' : 'Создать аккаунт'}
              </button>
            </p>
          </section>
        </main>
        <footer className="auth-footer">Amartu · пространство для совместных идей</footer>
      </div>
    );

  return (
    <div className="workspace-app">
      <aside className="workspace-sidebar">
        <Brand />
        <div className="sidebar-workspaces">
          <p className="sidebar-label">Пространства</p>
          {workspaces.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setWorkspaceId(item.id);
                if (archiveList && !['owner', 'editor'].includes(item.role)) setListMode('all');
                setView('boards');
                setCreatingBoard(false);
              }}
              className={workspaceId === item.id ? 'workspace-choice selected' : 'workspace-choice'}
            >
              <span className="workspace-initial">{item.name.slice(0, 1).toLocaleUpperCase()}</span>
              <span>{item.name}</span>
              {workspaceId === item.id && <ChevronRight size={14} />}
            </button>
          ))}
          <details className="create-workspace" open={workspaces.length === 0 || undefined}>
            <summary>
              <Plus size={14} /> Новое пространство
            </summary>
            <form onSubmit={createWorkspace}>
              <label className="sr-only" htmlFor="workspace-name">
                Название пространства
              </label>
              <input
                id="workspace-name"
                name="name"
                placeholder="Название пространства"
                required
                maxLength={120}
                className="field"
              />
              <label className="sr-only" htmlFor="workspace-slug">
                Адрес пространства
              </label>
              <input
                id="workspace-slug"
                name="slug"
                placeholder="team-name"
                pattern="[a-z0-9][a-z0-9-]{2,63}"
                title="От 3 до 64 строчных латинских букв, цифр или дефисов"
                required
                className="field"
              />
              <button disabled={busy} className="button-primary">
                Создать пространство
              </button>
            </form>
          </details>
        </div>
        <nav className="workspace-navigation" aria-label="Навигация рабочего пространства">
          <button className={view === 'boards' ? 'selected' : ''} onClick={() => setView('boards')}>
            <LayoutGrid size={17} /> Мои доски{' '}
            {workspace && !archiveList && <small>{boards.length}</small>}
          </button>
          <button
            className={view === 'members' ? 'selected' : ''}
            onClick={() => setView('members')}
          >
            <Users size={17} /> Участники
          </button>
          <button
            className={view === 'appearance' ? 'selected' : ''}
            onClick={() => setView('appearance')}
          >
            <Palette size={17} /> Оформление
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-assistant">
            <Sparkles size={16} />
            <div>
              Здесь будет помощник<small>В одном из следующих обновлений</small>
            </div>
          </div>
          <div className="account-row">
            <span className="account-avatar">
              {user.displayName.slice(0, 1).toLocaleUpperCase()}
            </span>
            <div>
              <strong>{user.displayName}</strong>
              <small>{user.email}</small>
            </div>
            <button
              type="button"
              className="icon-button"
              disabled={busy}
              onClick={() => void logout()}
              title="Выйти из аккаунта"
              aria-label="Выйти из аккаунта"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-topbar">
          <div className="workspace-breadcrumb">
            <a href="/">Amartu</a>
            <ChevronRight size={13} />
            <span>{workspace?.name || 'Ваше пространство'}</span>
          </div>
          <div className="nav-actions">
            <AccountSessions />
            <ThemePicker />
            <a href="/" className="button-quiet">
              Главная <ArrowUpRight size={13} />
            </a>
          </div>
        </header>
        <main className="workspace-main theme-scope">
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {view === 'boards' && (
            <>
              <div className="workspace-heading">
                <div>
                  <p className="eyebrow">Ваше рабочее пространство</p>
                  <h1>
                    Здесь начинаются идеи<span>.</span>
                  </h1>
                  <p>Вернитесь к проекту или начните что-то новое.</p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="button-primary"
                    onClick={() => setCreatingBoard(!creatingBoard)}
                  >
                    <Plus size={17} />
                    Новая доска
                  </button>
                )}
              </div>
              {creatingBoard && canEdit && (
                <form onSubmit={createBoard} className="create-board-form">
                  <input
                    name="title"
                    placeholder="Как назовём доску?"
                    aria-label="Название новой доски"
                    required
                    maxLength={240}
                    className="field"
                    autoFocus
                  />
                  <button disabled={busy} className="button-primary">
                    Создать доску
                    <ArrowRight size={15} />
                  </button>
                </form>
              )}
              <div className="boards-toolbar">
                <h2>
                  {listTitle[listMode]} <span>{listedBoards.length}</span>
                </h2>
                {workspace && (
                  <div className="board-list-controls">
                    <button
                      type="button"
                      ref={favoriteFilter}
                      className="board-list-filter"
                      aria-pressed={listMode === 'favorites'}
                      onClick={() => toggleListMode('favorites')}
                    >
                      <Star size={15} aria-hidden="true" /> Избранное
                    </button>
                    <button
                      type="button"
                      ref={recentFilter}
                      className="board-list-filter"
                      aria-pressed={listMode === 'recent'}
                      onClick={() => toggleListMode('recent')}
                    >
                      <Clock3 size={15} aria-hidden="true" /> Недавние
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        ref={archiveFilter}
                        className="board-list-filter"
                        aria-pressed={archiveList}
                        onClick={() => toggleListMode('archive')}
                      >
                        <Archive size={15} aria-hidden="true" /> Архив
                      </button>
                    )}
                    <label className="board-search">
                      <Search size={15} aria-hidden="true" />
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Найти доску…"
                        aria-label="Найти доску"
                      />
                    </label>
                  </div>
                )}
              </div>
              {boardsLoading ? (
                <p role="status" className="workspace-empty">
                  Загрузка досок…
                </p>
              ) : (
                <div className="boards-grid">
                  {filteredBoards.map((board) => (
                    <BoardCard
                      key={board.id}
                      board={board}
                      showLastOpened={listMode === 'recent'}
                      favoritePending={pendingFavorites.has(board.id)}
                      onToggleFavorite={(trigger) => void toggleFavorite(board, trigger)}
                      onManage={canEdit ? (action) => setBoardAction({ action, board }) : undefined}
                      canDelete={workspace?.role === 'owner'}
                    />
                  ))}
                </div>
              )}
              {!boardsLoading && filteredBoards.length === 0 && (
                <div className="workspace-empty">
                  <Layers3 size={38} />
                  <h2>
                    {filteredListEmpty && emptyList
                      ? emptyList[0]
                      : search
                        ? 'Такой доски пока нет'
                        : workspace
                          ? 'Место для первой идеи'
                          : 'Создайте своё пространство'}
                  </h2>
                  <p>
                    {filteredListEmpty && emptyList
                      ? emptyList[1]
                      : search
                        ? 'Попробуйте другое название.'
                        : workspace
                          ? 'Создайте доску и начните с заметки, схемы или готового шаблона.'
                          : 'Укажите название и адрес в панели слева, затем добавьте первую доску.'}
                  </p>
                  {filteredListEmpty ? (
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => {
                        setListMode('all');
                        setQuery('');
                        const filter = {
                          recent: recentFilter,
                          favorites: favoriteFilter,
                          archive: archiveFilter,
                          all: null,
                        }[listMode];
                        filter?.current?.focus();
                      }}
                    >
                      Показать все доски
                    </button>
                  ) : (
                    canEdit &&
                    !search && (
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() => setCreatingBoard(true)}
                      >
                        <Plus size={15} />
                        Создать первую доску
                      </button>
                    )
                  )}
                </div>
              )}
              {boardAction &&
                (boardAction.action === 'rename' ? (
                  <RenameBoardDialog
                    boardId={boardAction.board.id}
                    title={boardAction.board.title}
                    onClose={() => setBoardAction(null)}
                    onSaved={(title, updatedAt) => {
                      setBoards((current) =>
                        current
                          .map((board) =>
                            board.id === boardAction.board.id
                              ? { ...board, title, updatedAt }
                              : board,
                          )
                          .sort(
                            (a, b) => Date.parse(b.updatedAt ?? '') - Date.parse(a.updatedAt ?? ''),
                          ),
                      );
                      setBoardAction(null);
                    }}
                  />
                ) : (
                  <ArchiveBoardDialog
                    boardId={boardAction.board.id}
                    title={boardAction.board.title}
                    action={boardAction.action}
                    onClose={() => setBoardAction(null)}
                    onSaved={() => {
                      setBoards((current) =>
                        current.filter((board) => board.id !== boardAction.board.id),
                      );
                      setBoardAction(null);
                      requestAnimationFrame(() => archiveFilter.current?.focus());
                    }}
                  />
                ))}
              <section className="workspace-tip">
                <span className="tip-icon">
                  <Layers3 size={21} />
                </span>
                <div>
                  <h3>Большая идея начинается с малого</h3>
                  <p>Откройте доску, добавьте стикер и соедините его с другой мыслью.</p>
                </div>
              </section>
            </>
          )}
          {view === 'members' && (
            <>
              <div className="workspace-heading">
                <div>
                  <p className="eyebrow">Вместе проще</p>
                  <h1>
                    Ваша команда<span>.</span>
                  </h1>
                  <p>Участники и доступ к доскам пространства.</p>
                </div>
              </div>
              {workspace ? (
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
              ) : (
                <p className="workspace-empty">Сначала создайте пространство.</p>
              )}
            </>
          )}
          {view === 'appearance' && (
            <>
              <div className="workspace-heading">
                <div>
                  <p className="eyebrow">В вашем ритме</p>
                  <h1>
                    Рабочее настроение<span>.</span>
                  </h1>
                  <p>Оформление сайта и редактора. Выбор сохранится в этом браузере.</p>
                </div>
              </div>
              <ThemeGallery />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
