export interface Account {
  id: string;
  email: string;
  displayName: string;
}
declare const __AMARTU_API_URL__: string;
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: string;
}
export interface Board {
  id: string;
  workspaceId: string;
  title: string;
  updatedAt?: string;
  role?: string;
  archivedAt?: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly serverMessage: string,
  ) {
    super(message);
  }
}
export interface BoardListItem extends Board {
  favorite: boolean;
  lastOpenedAt: string | null;
}

export function apiUrl(path: string) {
  const base =
    window.__AMARTU_CONFIG__?.apiUrl ||
    __AMARTU_API_URL__ ||
    `${window.location.protocol}//${window.location.hostname}:4000`;
  return `${base}${path}`;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...options,
      credentials: 'include',
      headers: {
        ...(options.body && { 'content-type': 'application/json' }),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error instanceof TypeError)
      throw new Error('Нет связи с сервером. Проверьте подключение и повторите попытку.');
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok) {
    const messages: Record<string, string> = {
      'Invalid email or password.': 'Проверьте email и пароль.',
      'This email is already registered.': 'Этот email уже зарегистрирован. Попробуйте войти.',
      'Authentication required.': 'Войдите, чтобы открыть пространство.',
      'Session not found.': 'Сессия уже завершена или недоступна.',
      'Use logout to end the current session.':
        'Для завершения текущей сессии выйдите из аккаунта.',
      'Board not found.': 'Доска не найдена или у вас нет доступа.',
      'Board title must contain 1–240 characters.': 'Введите название от 1 до 240 символов.',
      'Insufficient workspace permission.': 'Недостаточно прав в этом пространстве.',
      'Archive the board before deleting it.': 'Сначала переместите доску в архив.',
      'This workspace slug is already in use.': 'Этот адрес пространства занят. Выберите другой.',
      'The user must register before joining a workspace.':
        'Сначала коллеге нужно создать аккаунт в Amartu.',
      'A workspace must retain at least one owner.':
        'В пространстве должен остаться хотя бы один владелец.',
      'Too many authentication attempts. Try again in a minute.':
        'Слишком много попыток. Подождите минуту и попробуйте снова.',
      'Internal server error.': 'Сервер не смог выполнить действие. Попробуйте ещё раз.',
    };
    const message = typeof data.error === 'string' ? data.error : '';
    throw new ApiError(
      messages[message] || message || 'Не удалось выполнить запрос.',
      response.status,
      message,
    );
  }
  return data as T;
}
