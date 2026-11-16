import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { getPool, closePool } from './db.mjs';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  parseCookies,
  sessionCookie,
  verifyPassword,
} from './auth.mjs';
import { isBoardId } from '../src/lib/board-id.js';
import { createRateLimiter } from './rate-limit.mjs';
import { getCurrentUser } from './session-user.mjs';
import { HttpError } from './http-error.mjs';
import { handleBoardFeatures } from './board-features.mjs';
import { discardBoardCover, getBoardCover } from './board-cover.mjs';
import { handleBoardImages } from './board-images.mjs';
import { listAccountSessions, revokeAccountSessions } from './account-sessions.mjs';

const host = process.env.AMARTU_API_HOST || '127.0.0.1';
const port = Number(process.env.AMARTU_API_PORT || 4000);
const allowedOrigin = process.env.AMARTU_WEB_ORIGIN || 'http://localhost:3000';
const sessionTtlSeconds = Number(process.env.SESSION_TTL_DAYS || 14) * 24 * 60 * 60;
const workspaceSlugPattern = /^[a-z0-9][a-z0-9-]{2,63}$/;
const allowAuthRequest = createRateLimiter();
const unusedLoginSalt = randomBytes(16).toString('base64url');
const unusedLoginHash = randomBytes(64).toString('base64url');

const send = (response, status, body, headers = {}) => {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(body));
};

const readJson = async (request) =>
  new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let tooLarge = false;
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      if (tooLarge) return;
      size += Buffer.byteLength(chunk);
      if (size > 100_000) {
        tooLarge = true;
        body = '';
        reject(new HttpError(413, 'Request body is too large.'));
        return;
      }
      body += chunk;
    });
    request.on('end', () => {
      if (tooLarge) return;
      if (!body) return resolve({});
      try {
        const value = JSON.parse(body);
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          reject(new HttpError(400, 'JSON body must be an object.'));
          return;
        }
        resolve(value);
      } catch {
        reject(new HttpError(400, 'Invalid JSON.'));
      }
    });
    request.on('error', reject);
  });

const applyCors = (request, response) => {
  const origin = request.headers.origin;
  if (origin === allowedOrigin) {
    response.setHeader('access-control-allow-origin', origin);
    response.setHeader('access-control-allow-credentials', 'true');
    response.setHeader('vary', 'Origin');
  }
};

const assertTrustedOrigin = (request, { required = false } = {}) => {
  const origin = request.headers.origin;
  if ((required || origin) && origin !== allowedOrigin)
    throw new HttpError(403, 'Untrusted request origin.');
};

const toUser = (row) => ({ id: row.id, email: row.email, displayName: row.display_name });
const toWorkspace = (row) => ({ id: row.id, slug: row.slug, name: row.name, role: row.role });
const toBoard = (row) => ({
  id: row.id,
  workspaceId: row.workspace_id,
  title: row.title,
  updatedAt: row.updated_at,
  role: row.role,
  archivedAt: row.archived_at,
});
const normalizeBoardTitle = (value) => {
  const title = typeof value === 'string' ? value.trim() : '';
  return title.length <= 240 && !title.includes('\0') ? title : '';
};

async function requireUser(request) {
  const user = await getCurrentUser(request);
  if (!user) throw new HttpError(401, 'Authentication required.');
  return user;
}

async function requireWorkspaceRole(userId, workspaceId, allowedRoles) {
  if (
    typeof workspaceId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)
  ) {
    throw new HttpError(400, 'Invalid workspace ID.');
  }
  const { rows } = await getPool().query(
    'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, userId],
  );
  if (!rows[0] || !allowedRoles.includes(rows[0].role))
    throw new HttpError(403, 'Insufficient workspace permission.');
  return rows[0].role;
}

async function createSession(userId, queryable = getPool()) {
  const token = createSessionToken();
  const expiresAt = new Date(Date.now() + sessionTtlSeconds * 1000);
  await queryable.query(
    `WITH account AS MATERIALIZED (SELECT id FROM users WHERE id = $2 FOR NO KEY UPDATE)
     INSERT INTO sessions (id, user_id, token_hash, expires_at)
     SELECT $1, account.id, $3, $4 FROM account`,
    [randomUUID(), userId, hashSessionToken(token), expiresAt],
  );
  return sessionCookie(token, sessionTtlSeconds);
}

async function route(request, response) {
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  applyCors(request, response);
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers': 'content-type',
    });
    return response.end();
  }

  const url = new URL(request.url, `http://${request.headers.host}`);
  const path = url.pathname;
  if (await handleBoardImages(request, response, url, { send, assertTrustedOrigin })) return;
  if (await handleBoardFeatures(request, response, url, { readJson, send, assertTrustedOrigin }))
    return;
  if (request.method === 'POST' && ['/api/auth/register', '/api/auth/login'].includes(path)) {
    if (!allowAuthRequest(request.socket.remoteAddress)) {
      response.setHeader('retry-after', '60');
      throw new HttpError(429, 'Too many authentication attempts. Try again in a minute.');
    }
  }

  if (request.method === 'GET' && path === '/health') return send(response, 200, { status: 'ok' });
  if (request.method === 'GET' && path === '/ready') {
    await getPool().query('SELECT 1');
    return send(response, 200, { status: 'ready' });
  }

  if (request.method === 'POST' && path === '/api/auth/register') {
    assertTrustedOrigin(request);
    const { email: rawEmail, password, displayName } = await readJson(request);
    const email = normalizeEmail(rawEmail);
    const name = typeof displayName === 'string' ? displayName.trim() : '';
    if (!isValidEmail(email)) throw new HttpError(400, 'A valid email is required.');
    if (!isValidPassword(password))
      throw new HttpError(400, 'Password must contain 10–256 characters.');
    if (!name || name.length > 120)
      throw new HttpError(400, 'Display name must contain 1–120 characters.');
    const { salt, hash } = await hashPassword(password);
    const user = { id: randomUUID(), email, displayName: name };
    const client = await getPool().connect();
    let cookie;
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO users (id, email, display_name, password_hash, password_salt) VALUES ($1, $2, $3, $4, $5)',
        [user.id, user.email, user.displayName, hash, salt],
      );
      cookie = await createSession(user.id, client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505') throw new HttpError(409, 'This email is already registered.');
      throw error;
    } finally {
      client.release();
    }
    response.setHeader('set-cookie', cookie);
    return send(response, 201, { user });
  }

  if (request.method === 'POST' && path === '/api/auth/login') {
    assertTrustedOrigin(request);
    const { email: rawEmail, password } = await readJson(request);
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email) || !isValidPassword(password)) {
      throw new HttpError(400, 'A valid email and a password of 10–256 characters are required.');
    }
    const { rows } = await getPool().query(
      'SELECT id, email, display_name, password_salt, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = rows[0];
    const verified = await verifyPassword(
      password,
      user?.password_salt ?? unusedLoginSalt,
      user?.password_hash ?? unusedLoginHash,
    );
    if (!user || !verified) {
      throw new HttpError(401, 'Invalid email or password.');
    }
    response.setHeader('set-cookie', await createSession(user.id));
    return send(response, 200, { user: toUser(user) });
  }

  if (request.method === 'POST' && path === '/api/auth/logout') {
    assertTrustedOrigin(request);
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (token)
      await getPool().query('DELETE FROM sessions WHERE token_hash = $1', [
        hashSessionToken(token),
      ]);
    response.setHeader('set-cookie', clearSessionCookie());
    return send(response, 204, {});
  }

  if (request.method === 'GET' && path === '/api/me')
    return send(response, 200, { user: await getCurrentUser(request) });

  if (request.method === 'GET' && path === '/api/auth/sessions')
    return send(response, 200, await listAccountSessions(request));

  if (request.method === 'DELETE' && path.startsWith('/api/auth/sessions/')) {
    assertTrustedOrigin(request, { required: true });
    const target = path.slice('/api/auth/sessions/'.length);
    return send(response, 200, await revokeAccountSessions(request, target));
  }

  if (request.method === 'GET' && path === '/api/workspaces') {
    const user = await requireUser(request);
    const { rows } = await getPool().query(
      `SELECT workspaces.id, workspaces.slug, workspaces.name, workspace_members.role
         FROM workspaces JOIN workspace_members ON workspace_members.workspace_id = workspaces.id
        WHERE workspace_members.user_id = $1 ORDER BY workspaces.created_at`,
      [user.id],
    );
    return send(response, 200, { workspaces: rows.map(toWorkspace) });
  }

  if (request.method === 'POST' && path === '/api/workspaces') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const { name: rawName, slug: rawSlug } = await readJson(request);
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    const slug = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';
    if (!name || name.length > 120 || !workspaceSlugPattern.test(slug))
      throw new HttpError(400, 'Workspace name or slug is invalid.');
    const workspace = { id: randomUUID(), name, slug };
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO workspaces (id, name, slug) VALUES ($1, $2, $3)', [
        workspace.id,
        workspace.name,
        workspace.slug,
      ]);
      await client.query(
        'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)',
        [workspace.id, user.id, 'owner'],
      );
      await client.query(
        'INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), workspace.id, user.id, 'workspace.created', 'workspace', workspace.id],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505')
        throw new HttpError(409, 'This workspace slug is already in use.');
      throw error;
    } finally {
      client.release();
    }
    return send(response, 201, { workspace: { ...workspace, role: 'owner' } });
  }

  if (request.method === 'GET' && path === '/api/boards') {
    const user = await requireUser(request);
    const workspaceId = url.searchParams.get('workspaceId');
    if (!workspaceId) throw new HttpError(400, 'workspaceId is required.');
    const archived = url.searchParams.get('archived') === '1';
    await requireWorkspaceRole(
      user.id,
      workspaceId,
      archived ? ['owner', 'editor'] : ['owner', 'editor', 'commenter', 'viewer'],
    );
    const { rows } = await getPool().query(
      `SELECT boards.id, boards.workspace_id, boards.title, boards.updated_at, boards.archived_at,
              board_visits.last_opened_at,
              board_favorites.board_id IS NOT NULL AS favorite
         FROM boards LEFT JOIN board_favorites
           ON board_favorites.board_id = boards.id AND board_favorites.user_id = $2
         LEFT JOIN board_visits
           ON board_visits.board_id = boards.id AND board_visits.user_id = $2
        WHERE boards.workspace_id = $1 AND (boards.archived_at IS NOT NULL) = $3
        ORDER BY COALESCE(boards.archived_at, boards.updated_at) DESC`,
      [workspaceId, user.id, archived],
    );
    return send(response, 200, {
      boards: rows.map((row) => ({
        ...toBoard(row),
        favorite: row.favorite,
        lastOpenedAt: row.last_opened_at,
      })),
    });
  }

  if (request.method === 'POST' && path === '/api/boards') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const { workspaceId, id: requestedId, title: rawTitle } = await readJson(request);
    const title = normalizeBoardTitle(rawTitle);
    const boardId = typeof requestedId === 'string' ? requestedId : `board-${randomUUID()}`;
    if (!workspaceId || !isBoardId(boardId) || !title)
      throw new HttpError(400, 'Board data is invalid.');
    await requireWorkspaceRole(user.id, workspaceId, ['owner', 'editor']);
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 331))', [boardId]);
      const retired = await client.query(
        "SELECT 1 FROM audit_events WHERE entity_type = 'board' AND entity_id = $1 AND action = 'board.deleted' LIMIT 1",
        [boardId],
      );
      if (retired.rowCount) throw new HttpError(409, 'This board ID is already in use.');
      await client.query(
        'INSERT INTO boards (id, workspace_id, title, created_by) VALUES ($1, $2, $3, $4)',
        [boardId, workspaceId, title, user.id],
      );
      await client.query(
        'INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), workspaceId, user.id, 'board.created', 'board', boardId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505') throw new HttpError(409, 'This board ID is already in use.');
      throw error;
    } finally {
      client.release();
    }
    return send(response, 201, { board: { id: boardId, workspaceId, title } });
  }

  const membersMatch = path.match(/^\/api\/workspaces\/([0-9a-f-]+)\/members$/i);
  if (membersMatch && request.method === 'GET') {
    const user = await requireUser(request);
    const workspaceId = membersMatch[1];
    await requireWorkspaceRole(user.id, workspaceId, ['owner', 'editor', 'commenter', 'viewer']);
    const { rows } = await getPool().query(
      `SELECT users.id, users.email, users.display_name, workspace_members.role
       FROM workspace_members JOIN users ON users.id = workspace_members.user_id
       WHERE workspace_id = $1 ORDER BY users.display_name`,
      [workspaceId],
    );
    return send(response, 200, {
      members: rows.map((row) => ({ ...toUser(row), role: row.role })),
    });
  }

  if (membersMatch && request.method === 'POST') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const workspaceId = membersMatch[1];
    const { email: rawEmail, role } = await readJson(request);
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email) || !['owner', 'editor', 'commenter', 'viewer'].includes(role)) {
      throw new HttpError(400, 'A valid email and workspace role are required.');
    }
    await requireWorkspaceRole(user.id, workspaceId, ['owner']);
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      // #ENG Serialize role changes so concurrent requests cannot remove the last owner.
      // #RU Последовательное изменение ролей защищает последнего владельца от одновременного понижения.
      await client.query('SELECT id FROM workspaces WHERE id = $1 FOR UPDATE', [workspaceId]);
      const actor = await client.query(
        'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
        [workspaceId, user.id],
      );
      if (actor.rows[0]?.role !== 'owner') throw new HttpError(403, 'Owner permission required.');
      const target = await client.query(
        'SELECT id, email, display_name FROM users WHERE email = $1',
        [email],
      );
      if (!target.rows[0])
        throw new HttpError(404, 'The user must register before joining a workspace.');
      const member = target.rows[0];
      const current = await client.query(
        'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
        [workspaceId, member.id],
      );
      if (current.rows[0]?.role === 'owner' && role !== 'owner') {
        const owners = await client.query(
          "SELECT COUNT(*)::int AS count FROM workspace_members WHERE workspace_id = $1 AND role = 'owner'",
          [workspaceId],
        );
        if (owners.rows[0].count <= 1)
          throw new HttpError(409, 'A workspace must retain at least one owner.');
      }
      await client.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [workspaceId, member.id, role],
      );
      await client.query(
        'INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id, metadata) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          randomUUID(),
          workspaceId,
          user.id,
          'membership.updated',
          'user',
          member.id,
          JSON.stringify({ role }),
        ],
      );
      await client.query('COMMIT');
      return send(response, 200, { member: { ...toUser(member), role } });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const archiveMatch = path.match(/^\/api\/boards\/([A-Za-z0-9_-]{1,64})\/archive$/);
  if (archiveMatch && request.method === 'PATCH') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const { archived } = await readJson(request);
    if (typeof archived !== 'boolean') throw new HttpError(400, 'Archived must be a boolean.');
    const {
      rows: [board],
    } = await getPool().query(
      `WITH accessible AS (
         SELECT boards.id, boards.workspace_id, boards.archived_at, workspace_members.role
           FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
          WHERE boards.id = $1 AND workspace_members.user_id = $2
          FOR UPDATE OF boards
       ), changed AS (
         UPDATE boards SET archived_at = CASE WHEN $3 THEN NOW() ELSE NULL END
           FROM accessible WHERE boards.id = accessible.id AND accessible.role IN ('owner', 'editor')
            AND (accessible.archived_at IS NOT NULL) <> $3
         RETURNING boards.id, boards.workspace_id
       ), audited AS (
         INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id)
         SELECT $4, workspace_id, $2, $5, 'board', id FROM changed
       )
       SELECT role FROM accessible`,
      [
        archiveMatch[1],
        user.id,
        archived,
        randomUUID(),
        archived ? 'board.archived' : 'board.restored',
      ],
    );
    if (!board) throw new HttpError(404, 'Board not found.');
    if (!['owner', 'editor'].includes(board.role))
      throw new HttpError(403, 'Insufficient workspace permission.');
    return send(response, 200, { archived });
  }

  const openMatch = path.match(/^\/api\/boards\/([A-Za-z0-9_-]{1,64})\/open$/);
  if (openMatch && request.method === 'POST') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const {
      rows: [board],
    } = await getPool().query(
      `WITH accessible AS (
         SELECT boards.id, boards.workspace_id, boards.title, boards.updated_at, workspace_members.role
           FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
          WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL
       ), visited AS (
         INSERT INTO board_visits (user_id, board_id, last_opened_at)
         SELECT $2, id, statement_timestamp() FROM accessible
         ON CONFLICT (user_id, board_id) DO UPDATE
         SET last_opened_at = GREATEST(board_visits.last_opened_at, EXCLUDED.last_opened_at)
       )
       SELECT * FROM accessible`,
      [openMatch[1], user.id],
    );
    if (!board) throw new HttpError(404, 'Board not found.');
    return send(response, 200, { board: toBoard(board) });
  }

  const favoriteMatch = path.match(/^\/api\/boards\/([A-Za-z0-9_-]{1,64})\/favorite$/);
  if (favoriteMatch && request.method === 'PATCH') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const { favorite } = await readJson(request);
    if (typeof favorite !== 'boolean') throw new HttpError(400, 'Favorite must be a boolean.');

    const change = favorite
      ? `INSERT INTO board_favorites (user_id, board_id)
         SELECT $2, id FROM accessible ON CONFLICT (user_id, board_id) DO NOTHING`
      : `DELETE FROM board_favorites USING accessible
         WHERE board_favorites.user_id = $2 AND board_favorites.board_id = accessible.id`;
    const { rowCount } = await getPool().query(
      `WITH accessible AS (
         SELECT boards.id
           FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
          WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL
       ), changed AS (${change})
       SELECT id FROM accessible`,
      [favoriteMatch[1], user.id],
    );
    if (!rowCount) throw new HttpError(404, 'Board not found.');
    return send(response, 200, { favorite });
  }

  const coverMatch = path.match(/^\/api\/boards\/([A-Za-z0-9_-]{1,64})\/cover$/);
  if (coverMatch && request.method === 'GET') {
    const user = await requireUser(request);
    const boardId = coverMatch[1];
    const pool = getPool();
    const {
      rows: [board],
    } = await pool.query(
      `SELECT GREATEST(0,
         (SELECT id FROM board_updates WHERE board_id = boards.id ORDER BY id DESC LIMIT 1),
         (SELECT MAX(last_update_id) FROM board_snapshots WHERE board_id = boards.id)
       )::text AS revision
         FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
        WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL`,
      [boardId, user.id],
    );
    if (!board) throw new HttpError(404, 'Board not found.');
    return send(response, 200, { objects: await getBoardCover(pool, boardId, board.revision) });
  }

  const boardMatch = path.match(/^\/api\/boards\/([A-Za-z0-9_-]{1,64})$/);
  if (boardMatch && request.method === 'DELETE') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const boardId = boardMatch[1];
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 331))', [boardId]);
      const {
        rows: [board],
      } = await client.query(
        `SELECT boards.workspace_id, boards.archived_at, workspace_members.role
           FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
          WHERE boards.id = $1 AND workspace_members.user_id = $2 FOR UPDATE OF boards`,
        [boardId, user.id],
      );
      if (!board) throw new HttpError(404, 'Board not found.');
      if (board.role !== 'owner') throw new HttpError(403, 'Insufficient workspace permission.');
      if (!board.archived_at) throw new HttpError(409, 'Archive the board before deleting it.');
      await client.query('DELETE FROM boards WHERE id = $1', [boardId]);
      await client.query(
        'INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), board.workspace_id, user.id, 'board.deleted', 'board', boardId],
      );
      await client.query("SELECT pg_notify('amartu_board_deleted', $1)", [boardId]);
      await client.query('COMMIT');
      discardBoardCover(boardId);
      response.writeHead(204).end();
      return;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  if (boardMatch && request.method === 'GET') {
    const user = await requireUser(request);
    const { rows } = await getPool().query(
      `SELECT boards.id, boards.workspace_id, boards.title, boards.updated_at, workspace_members.role
         FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
        WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL`,
      [boardMatch[1], user.id],
    );
    if (!rows[0]) throw new HttpError(404, 'Board not found.');
    return send(response, 200, { board: toBoard(rows[0]) });
  }

  if (boardMatch && request.method === 'PATCH') {
    assertTrustedOrigin(request);
    const user = await requireUser(request);
    const { title: rawTitle } = await readJson(request);
    const title = normalizeBoardTitle(rawTitle);
    if (!title) throw new HttpError(400, 'Board title must contain 1–240 characters.');

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const {
        rows: [board],
      } = await client.query(
        `SELECT boards.id, boards.workspace_id, boards.title, boards.updated_at, workspace_members.role
           FROM boards JOIN workspace_members ON workspace_members.workspace_id = boards.workspace_id
          WHERE boards.id = $1 AND workspace_members.user_id = $2 AND boards.archived_at IS NULL
          FOR UPDATE OF boards`,
        [boardMatch[1], user.id],
      );
      if (!board) throw new HttpError(404, 'Board not found.');
      if (!['owner', 'editor'].includes(board.role))
        throw new HttpError(403, 'Insufficient workspace permission.');

      if (title !== board.title) {
        const {
          rows: [renamed],
        } = await client.query(
          'UPDATE boards SET title = $2, updated_at = NOW() WHERE id = $1 RETURNING title, updated_at',
          [board.id, title],
        );
        await client.query(
          'INSERT INTO audit_events (id, workspace_id, actor_id, action, entity_type, entity_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [randomUUID(), board.workspace_id, user.id, 'board.renamed', 'board', board.id],
        );
        Object.assign(board, renamed);
      }
      await client.query('COMMIT');
      return send(response, 200, { board: toBoard(board) });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  throw new HttpError(404, 'Route not found.');
}

const server = http.createServer(async (request, response) => {
  try {
    await route(request, response);
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error);
    send(response, error instanceof HttpError ? error.status : 500, {
      error: error instanceof HttpError ? error.message : 'Internal server error.',
    });
  }
});

server.listen(port, host, () => {
  console.log(`Amartu API: http://${host}:${server.address().port}`);
  if (process.connected) process.send({ type: 'listening', port: server.address().port });
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  await closePool();
  if (process.connected) process.disconnect();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (message) => {
  if (message?.type === 'shutdown') void shutdown();
});
