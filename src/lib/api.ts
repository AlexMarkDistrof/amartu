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
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base =
    window.__AMARTU_CONFIG__?.apiUrl ||
    __AMARTU_API_URL__ ||
    `${window.location.protocol}//${window.location.hostname}:4000`;
  const response = await fetch(`${base}${path}`, {
    ...options,
    credentials: 'include',
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Ошибка запроса.');
  return data as T;
}
