// #ENG Use the same session and membership checks for HTTP and WebSocket connections.
// #RU HTTP и WebSocket используют общие проверки сессии и участия в пространстве.
import { getPool } from './db.mjs';
import { SESSION_COOKIE, hashSessionToken, parseCookies } from './auth.mjs';

export async function getCurrentUser(request) {
  const sessionHash = getSessionHash(request);
  if (!sessionHash) return null;
  const { rows } = await getPool().query(
    `SELECT users.id, users.email, users.display_name
       FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = $1 AND sessions.expires_at > NOW()`,
    [sessionHash],
  );
  const row = rows[0];
  return row ? { id: row.id, email: row.email, displayName: row.display_name } : null;
}

export function getSessionHash(request) {
  const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
  return token ? hashSessionToken(token) : null;
}

export async function getBoardRole(request, boardId) {
  return (await getBoardAccess(getSessionHash(request), boardId))?.role ?? null;
}

export function canEditBoard(access) {
  return access?.role === 'owner' || access?.role === 'editor';
}

export async function getBoardAccess(sessionHash, boardId, queryable, lock = false) {
  if (!sessionHash) return null;
  // #ENG Check expiry after taking locks, in case the statement waited on a concurrent change.
  // #RU Проверяем срок сессии после блокировок: запрос мог ждать параллельного изменения.
  const { rows } = await (queryable ?? getPool()).query(
    `WITH access AS MATERIALIZED (
       SELECT boards.workspace_id AS "workspaceId", workspace_members.role,
              sessions.id AS "sessionId", sessions.user_id AS "userId", sessions.expires_at
         FROM boards
       JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
       JOIN sessions ON sessions.user_id = workspace_members.user_id
        WHERE boards.id = $1 AND sessions.token_hash = $2 AND boards.archived_at IS NULL
        ${lock ? 'FOR NO KEY UPDATE OF boards FOR SHARE OF sessions, workspace_members' : ''}
     )
     SELECT *, (EXTRACT(EPOCH FROM expires_at - clock_timestamp()) * 1000)::double precision AS "expiresInMs"
       FROM access WHERE expires_at > clock_timestamp()`,
    [boardId, sessionHash],
  );
  return rows[0] ?? null;
}
