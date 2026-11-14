// #ENG Use the same session and membership checks for HTTP and WebSocket connections.
// #RU HTTP и WebSocket используют общие проверки сессии и участия в пространстве.
import { getPool } from './db.mjs';
import { SESSION_COOKIE, hashSessionToken, parseCookies } from './auth.mjs';

export async function getCurrentUser(request) {
  const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const { rows } = await getPool().query(
    `SELECT users.id, users.email, users.display_name
       FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = $1 AND sessions.expires_at > NOW()`,
    [hashSessionToken(token)],
  );
  const row = rows[0];
  return row ? { id: row.id, email: row.email, displayName: row.display_name } : null;
}

export async function getBoardRole(request, boardId) {
  const user = await getCurrentUser(request);
  if (!user) return null;
  const { rows } = await getPool().query(
    `SELECT workspace_members.role FROM boards
       JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
      WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL`,
    [boardId, user.id],
  );
  return rows[0]?.role || null;
}
