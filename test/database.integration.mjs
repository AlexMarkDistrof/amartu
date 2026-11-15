import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Y } from '../server/yjs.mjs';
import { createRequire } from 'node:module';
import { createBoardPersistence } from '../server/board-persistence.mjs';
import WebSocket from 'ws';
const { WebsocketProvider } = createRequire(import.meta.url)('y-websocket');
import {
  STORAGE_MESSAGE,
  encodeStorageMessage,
  readStoragePayload,
} from '../src/lib/storage-protocol.js';

// #ENG This scenario requires an explicitly selected test database.
// #RU Сценарий запускается только на явно указанной тестовой базе.
const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString)
  throw new Error('Set TEST_DATABASE_URL before running the database integration scenario.');

const env = {
  ...process.env,
  DATABASE_URL: connectionString,
  AMARTU_API_HOST: '127.0.0.1',
  AMARTU_API_PORT: '0',
};
const migration = spawn(process.execPath, ['server/migrate.mjs'], { env, stdio: 'inherit' });
const [migrationCode] = await once(migration, 'exit');
assert.equal(migrationCode, 0, 'Migrations must succeed');

const pool = new pg.Pool({ connectionString });
const server = spawn(process.execPath, ['server/api-server.mjs'], {
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const userIds = [];
let workspaceId;
let syncServer;
let provider;
let liveDocument;
try {
  const [output] = await once(server.stdout, 'data');
  const base = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  async function request(
    path,
    { cookie, body, method = body ? 'POST' : 'GET', status = 200 } = {},
  ) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(data)}`);
    return { ...data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }

  const suffix = randomUUID();
  const owner = await request('/api/auth/register', {
    status: 201,
    body: {
      email: `owner-${suffix}@example.test`,
      password: 'integration-password',
      displayName: 'Owner',
    },
  });
  userIds.push(owner.user.id);
  const viewer = await request('/api/auth/register', {
    status: 201,
    body: {
      email: `viewer-${suffix}@example.test`,
      password: 'integration-password',
      displayName: 'Viewer',
    },
  });
  userIds.push(viewer.user.id);
  const { workspace } = await request('/api/workspaces', {
    cookie: owner.cookie,
    status: 201,
    body: { name: 'Integration workspace', slug: `test-${suffix}` },
  });
  workspaceId = workspace.id;
  const { board } = await request('/api/boards', {
    cookie: owner.cookie,
    status: 201,
    body: { workspaceId, title: 'Integration board' },
  });
  await request(`/api/boards/${board.id}`, { cookie: viewer.cookie, status: 404 });
  const coverPath = `/api/boards/${board.id}/cover`;
  await request(coverPath, { status: 401 });
  await request(coverPath, { cookie: viewer.cookie, status: 404 });
  assert.deepEqual((await request(coverPath, { cookie: owner.cookie })).objects, []);
  const openBoard = (cookie, status = 200) =>
    request(`/api/boards/${board.id}/open`, { cookie, method: 'POST', status });
  await openBoard(undefined, 401);
  await openBoard(viewer.cookie, 404);
  const setFavorite = (cookie, favorite, status = 200) =>
    request(`/api/boards/${board.id}/favorite`, {
      cookie,
      method: 'PATCH',
      body: { favorite },
      status,
    });
  await setFavorite(undefined, true, 401);
  await setFavorite(viewer.cookie, true, 404);
  const rename = (cookie, title, status = 200) =>
    request(`/api/boards/${board.id}`, { cookie, method: 'PATCH', body: { title }, status });
  await rename(undefined, 'Forbidden', 401);
  await rename(viewer.cookie, 'Forbidden', 404);
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: owner.cookie,
    body: { email: viewer.user.email, role: 'viewer' },
  });
  const visible = await request(`/api/boards/${board.id}`, { cookie: viewer.cookie });
  assert.equal(visible.board.role, 'viewer');
  async function listedBoard(cookie) {
    const { boards } = await request(`/api/boards?workspaceId=${workspaceId}`, { cookie });
    return boards.find((item) => item.id === board.id);
  }
  assert.equal((await listedBoard(viewer.cookie)).lastOpenedAt, null);
  const [opened] = await Promise.all([openBoard(viewer.cookie), openBoard(viewer.cookie)]);
  assert.equal(opened.board.role, 'viewer');
  assert.equal(opened.board.id, board.id);
  const openedBoard = await listedBoard(viewer.cookie);
  assert.ok(Number.isFinite(Date.parse(openedBoard.lastOpenedAt)));
  assert.equal(openedBoard.updatedAt, visible.board.updatedAt);
  assert.equal((await listedBoard(owner.cookie)).lastOpenedAt, null);
  const visits = await pool.query('SELECT user_id FROM board_visits WHERE board_id = $1', [
    board.id,
  ]);
  assert.deepEqual(visits.rows, [{ user_id: viewer.user.id }]);
  assert.equal((await listedBoard(viewer.cookie)).favorite, false);
  await setFavorite(viewer.cookie, 'true', 400);
  assert.equal((await setFavorite(viewer.cookie, true)).favorite, true);
  assert.equal((await setFavorite(viewer.cookie, true)).favorite, true);
  const favoriteBoard = await listedBoard(viewer.cookie);
  assert.equal(favoriteBoard.favorite, true);
  assert.equal(favoriteBoard.updatedAt, visible.board.updatedAt);
  assert.equal((await listedBoard(owner.cookie)).favorite, false);
  assert.equal((await setFavorite(viewer.cookie, false)).favorite, false);
  assert.equal((await setFavorite(viewer.cookie, false)).favorite, false);
  assert.equal((await listedBoard(viewer.cookie)).favorite, false);
  await rename(viewer.cookie, 'Forbidden', 403);
  await rename(owner.cookie, '  ', 400);
  await rename(owner.cookie, 'x'.repeat(241), 400);
  const { board: renamed } = await rename(owner.cookie, '  Updated board name  ');
  assert.equal(renamed.id, board.id);
  assert.equal(renamed.title, 'Updated board name');
  const { board: sameTitle } = await rename(owner.cookie, renamed.title);
  assert.equal(sameTitle.updatedAt, renamed.updatedAt);
  const { boards } = await request(`/api/boards?workspaceId=${workspaceId}`, {
    cookie: viewer.cookie,
  });
  assert.equal(boards.find((item) => item.id === board.id)?.title, renamed.title);
  const events = await pool.query(
    "SELECT actor_id FROM audit_events WHERE action = 'board.renamed' AND entity_id = $1",
    [board.id],
  );
  assert.deepEqual(events.rows, [{ actor_id: owner.user.id }]);
  for (const role of ['commenter', 'editor', 'viewer']) {
    await request(`/api/workspaces/${workspaceId}/members`, {
      cookie: owner.cookie,
      body: { email: viewer.user.email, role },
    });
    if (role === 'commenter') await rename(viewer.cookie, 'Forbidden', 403);
    if (role === 'editor') {
      const { board: edited } = await rename(viewer.cookie, 'Named by an editor');
      assert.equal(edited.title, 'Named by an editor');
      assert.equal(edited.role, 'editor');
    }
  }
  await request('/api/boards', {
    cookie: viewer.cookie,
    status: 403,
    body: { workspaceId, title: 'Forbidden' },
  });
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: viewer.cookie,
    status: 403,
    body: { email: viewer.user.email, role: 'owner' },
  });
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: owner.cookie,
    status: 409,
    body: { email: owner.user.email, role: 'viewer' },
  });

  // #ENG Reopen a fresh Y.Doc from the real PostgreSQL update journal.
  // #RU Восстанавливаем новый Y.Doc из журнала настоящей PostgreSQL.
  const first = new Y.Doc();
  const storage = createBoardPersistence(
    pool,
    () => first,
    (id, error) => {
      throw error;
    },
  );
  await storage.load(board.id);
  first.getMap('objects').set('note', { text: 'Stored in PostgreSQL' });
  await storage.flush();
  const snapshot = await storage.snapshot(board.id, 'Перед изменением', owner.user.id);
  const objects = first.getMap('objects');
  const coverNote = {
    id: 'cover-note',
    type: 'sticky',
    x: -850,
    y: 200,
    width: 150,
    height: 100,
    color: '#fef08a',
    zIndex: 1,
    text: 'Сохранённая заметка',
  };
  objects.set(coverNote.id, { ...coverNote, comments: ['Текст обсуждения'] });
  await storage.flush();
  const cover = await request(coverPath, { cookie: viewer.cookie });
  assert.deepEqual(cover.objects, [coverNote]);
  objects.delete(coverNote.id);
  await storage.flush();
  assert.deepEqual((await request(coverPath, { cookie: viewer.cookie })).objects, []);
  first.getMap('objects').set('later', { text: 'After snapshot' });
  await storage.flush();
  const listed = await request(`/api/boards/${board.id}/snapshots`, { cookie: viewer.cookie });
  assert.equal(listed.snapshots[0].id, snapshot.id);
  const snapshotData = await request(`/api/boards/${board.id}/snapshots/${snapshot.id}`, {
    cookie: viewer.cookie,
  });
  assert.equal(snapshotData.objects.length, 1);
  await request(`/api/boards/${board.id}/snapshots/${snapshot.id}`, { status: 401 });
  const restored = new Y.Doc();
  try {
    const restarted = createBoardPersistence(
      pool,
      () => restored,
      (id, error) => {
        throw error;
      },
    );
    await restarted.load(board.id);
    assert.deepEqual(restored.getMap('objects').get('note'), { text: 'Stored in PostgreSQL' });
    assert.deepEqual(restored.getMap('objects').get('later'), { text: 'After snapshot' });
  } finally {
    first.destroy();
    restored.destroy();
  }

  const threadsPath = `/api/boards/${board.id}/threads`;
  await request(threadsPath, { cookie: viewer.cookie, status: 403, body: { body: 'Denied' } });
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: owner.cookie,
    body: { email: viewer.user.email, role: 'commenter' },
  });
  const { threadId } = await request(threadsPath, {
    cookie: viewer.cookie,
    status: 201,
    body: { body: 'Review the frame', objectId: 'frame' },
  });
  await request(`${threadsPath}/${threadId}/comments`, {
    cookie: owner.cookie,
    body: { body: 'Done' },
  });
  const discussion = await request(threadsPath, { cookie: viewer.cookie });
  assert.equal(discussion.threads[0].comments.length, 2);
  assert.equal(discussion.threads[0].comments[0].authorId, viewer.user.id);
  await request(`${threadsPath}/${threadId}/resolve`, {
    cookie: viewer.cookie,
    body: { resolved: true },
  });
  await request(`${threadsPath}/${threadId}/comments`, {
    cookie: owner.cookie,
    status: 409,
    body: { body: 'Closed' },
  });
  await request(`${threadsPath}/${threadId}/resolve`, {
    cookie: owner.cookie,
    body: { resolved: false },
  });

  syncServer = spawn(process.execPath, ['server/sync-server.mjs'], {
    env: { ...env, AMARTU_WS_HOST: '127.0.0.1', AMARTU_WS_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [syncOutput] = await once(syncServer.stdout, 'data');
  const websocketUrl = syncOutput.toString().match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  class AuthenticatedSocket extends WebSocket {
    constructor(url, protocols) {
      super(url, protocols, { headers: { Cookie: owner.cookie, Origin: 'http://localhost:3000' } });
    }
  }
  liveDocument = new Y.Doc();
  provider = new WebsocketProvider(websocketUrl, board.id, liveDocument, {
    WebSocketPolyfill: AuthenticatedSocket,
    disableBc: true,
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Sync timed out')), 10000);
    provider.on('sync', (synced) => {
      if (synced) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  const replies = new Map();
  provider.messageHandlers[STORAGE_MESSAGE] = (_encoder, decoder) => {
    const value = readStoragePayload(decoder);
    replies.get(value.id)?.(value);
  };
  const rpc = (message) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Storage acknowledgement timed out')),
        10000,
      );
      replies.set(message.id, (value) => {
        clearTimeout(timeout);
        replies.delete(message.id);
        value.error ? reject(new Error(value.error)) : resolve(value);
      });
      provider.ws.send(encodeStorageMessage(message));
    });
  liveDocument.getMap('objects').set('acknowledged', { text: 'Durable via WebSocket' });
  const acknowledgement = await rpc({ id: 1, action: 'save' });
  assert.equal(acknowledgement.saved, true);
  const savedSnapshot = await rpc({ id: 2, action: 'snapshot', title: 'WebSocket snapshot' });
  const liveSnapshot = await request(
    `/api/boards/${board.id}/snapshots/${savedSnapshot.snapshot.id}`,
    { cookie: owner.cookie },
  );
  assert.ok(liveSnapshot.objects.some((object) => object.text === 'Durable via WebSocket'));
  const archive = (cookie, archived, status = 200) =>
    request(`/api/boards/${board.id}/archive`, {
      cookie,
      method: 'PATCH',
      body: { archived },
      status,
    });
  await archive(viewer.cookie, true, 403);
  await archive(owner.cookie, true);
  await archive(owner.cookie, true);
  assert.equal(await listedBoard(owner.cookie), undefined);
  await openBoard(owner.cookie, 404);
  await request(coverPath, { cookie: owner.cookie, status: 404 });
  const archivePath = `/api/boards?workspaceId=${workspaceId}&archived=1`;
  await request(archivePath, { cookie: viewer.cookie, status: 403 });
  const archived = await request(archivePath, { cookie: owner.cookie });
  assert.equal(archived.boards[0].id, board.id);
  assert.ok(archived.boards[0].archivedAt);
  await archive(owner.cookie, false);
  await openBoard(owner.cookie);
  assert.equal((await listedBoard(owner.cookie)).archivedAt, null);
  const restoredSnapshot = await request(
    `/api/boards/${board.id}/snapshots/${savedSnapshot.snapshot.id}`,
    {
      cookie: owner.cookie,
    },
  );
  assert.deepEqual(restoredSnapshot.objects, liveSnapshot.objects);
  const audit = await pool.query(
    "SELECT action FROM audit_events WHERE entity_id = $1 AND action IN ('board.archived', 'board.restored') ORDER BY created_at",
    [board.id],
  );
  assert.deepEqual(
    audit.rows.map((row) => row.action),
    ['board.archived', 'board.restored'],
  );
  const remove = (cookie, status) =>
    fetch(`${base}/api/boards/${board.id}`, { method: 'DELETE', headers: { cookie } }).then(
      (response) => assert.equal(response.status, status),
    );
  await remove(owner.cookie, 409);
  await archive(owner.cookie, true);
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: owner.cookie,
    body: { email: viewer.user.email, role: 'editor' },
  });
  await remove(viewer.cookie, 403);
  const disconnected = once(provider.ws, 'close', { signal: AbortSignal.timeout(5000) });
  await remove(owner.cookie, 204);
  await disconnected;
  await openBoard(owner.cookie, 404);
  assert.equal((await request(archivePath, { cookie: owner.cookie })).boards.length, 0);
  const remains = await pool.query(
    `SELECT
        EXISTS (SELECT 1 FROM board_updates WHERE board_id = $1) AS updates,
        EXISTS (SELECT 1 FROM board_snapshots WHERE board_id = $1) AS snapshots,
        EXISTS (SELECT 1 FROM comment_threads WHERE board_id = $1) AS comments`,
    [board.id],
  );
  assert.deepEqual(remains.rows[0], { updates: false, snapshots: false, comments: false });
  await request('/api/boards', {
    cookie: owner.cookie,
    status: 409,
    body: { id: board.id, workspaceId, title: 'Tombstone' },
  });
  console.log(
    'PASS PostgreSQL migrations, sessions, workspace roles, last-owner protection and Yjs recovery',
  );
} finally {
  provider?.destroy();
  liveDocument?.destroy();
  syncServer?.kill();
  server.kill();
  // #ENG Remove only records created by this run.
  // #RU Удаляем только записи, созданные этим запуском.
  if (workspaceId)
    await pool.query('DELETE FROM audit_events WHERE workspace_id = $1', [workspaceId]);
  if (workspaceId) await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
  for (const id of userIds) await pool.query('DELETE FROM users WHERE id = $1', [id]);
  await pool.end();
}
