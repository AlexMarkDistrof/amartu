import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import sharp from 'sharp';
import { startTestScanner } from './clamd-fixture.mjs';
import { Y } from '../server/yjs.mjs';
import { createRequire } from 'node:module';
import { createBoardPersistence } from '../server/board-persistence.mjs';
import { getSessionHash } from '../server/session-user.mjs';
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

const scannerPort = process.env.AMARTU_TEST_CLAMD_PORT;
const scanner = scannerPort ? undefined : await startTestScanner();
env.AMARTU_CLAMD_HOST = '127.0.0.1';
env.AMARTU_CLAMD_PORT = scannerPort || String(scanner.address().port);

const pool = new pg.Pool({ connectionString });
const server = spawn(process.execPath, ['server/api-server.mjs'], {
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const userIds = [];
let workspaceId;
let syncServer;
const liveConnections = [];
try {
  const [output] = await once(server.stdout, 'data');
  const base = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  async function request(
    path,
    { cookie, body, method = body ? 'POST' : 'GET', status = 200, origin } = {},
  ) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(cookie && { cookie }),
        ...(origin && { origin }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data = response.status === 204 ? {} : await response.json();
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
  const failedLogins = await Promise.all(
    [owner.user.email, `absent-${suffix}@example.test`].map((email) =>
      request('/api/auth/login', { status: 401, body: { email, password: 'wrong-password' } }),
    ),
  );
  assert.deepEqual(failedLogins, [
    { error: 'Invalid email or password.', cookie: undefined },
    { error: 'Invalid email or password.', cookie: undefined },
  ]);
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

  const imagePath = `/api/boards/${board.id}/images`;
  const images = await Promise.all(
    ['#a50000', '#00a500'].map((background) =>
      sharp({ create: { width: 16, height: 12, channels: 3, background } })
        .png()
        .toBuffer(),
    ),
  );
  await pool.query(
    `INSERT INTO board_images (id, board_id, digest, signing_key, mime_type, width, height, pixels)
     SELECT image_id, $1, decode(lpad(to_hex(n),64,'0'),'hex'), $3, 'image/png', 16, 12, $4
     FROM unnest($2::uuid[]) WITH ORDINALITY AS seeds(image_id,n)`,
    [board.id, Array.from({ length: 63 }, () => randomUUID()), Buffer.alloc(32), images[0]],
  );
  const uploadImage = (body) =>
    fetch(`${base}${imagePath}`, {
      method: 'POST',
      headers: { cookie: owner.cookie, 'content-type': 'image/png' },
      body,
    });
  const concurrentUploads = await Promise.all(images.map(uploadImage));
  assert.deepEqual(concurrentUploads.map(({ status }) => status).sort(), [201, 409]);
  const winner = concurrentUploads.findIndex(({ ok }) => ok);
  const uploaded = await concurrentUploads[winner].json();
  const repeated = await uploadImage(images[winner]);
  assert.equal(repeated.status, 201);
  assert.equal((await repeated.json()).id, uploaded.id);
  const { expires, signature } = await request(`${imagePath}/${uploaded.id}/access`, {
    cookie: owner.cookie,
  });
  const signedImage = `${base}${imagePath}/${uploaded.id}?expires=${expires}&signature=${signature}`;
  assert.equal((await fetch(signedImage, { headers: { cookie: owner.cookie } })).status, 200);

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
  const sessionHash = (cookie) => getSessionHash({ headers: { cookie } });
  const ownerSession = sessionHash(owner.cookie);
  const storage = createBoardPersistence(
    pool,
    () => first,
    (id, error) => {
      throw error;
    },
  );
  const change = (apply) =>
    storage.update(board.id, ownerSession, (doc) => apply(doc.getMap('objects')));
  await change((objects) => objects.set('note', { text: 'Stored in PostgreSQL' }));
  const { result: snapshot } = await storage.snapshot(board.id, ownerSession, 'Перед изменением');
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
  await change((objects) =>
    objects.set(coverNote.id, { ...coverNote, comments: ['Текст обсуждения'] }),
  );
  const cover = await request(coverPath, { cookie: viewer.cookie });
  assert.deepEqual(cover.objects, [coverNote]);
  await change((objects) => objects.delete(coverNote.id));
  assert.deepEqual((await request(coverPath, { cookie: viewer.cookie })).objects, []);
  await change((objects) => objects.set('later', { text: 'After snapshot' }));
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
    env: {
      ...env,
      AMARTU_WEB_ORIGIN: 'http://localhost:3000',
      AMARTU_WS_HOST: '127.0.0.1',
      AMARTU_WS_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [syncOutput] = await once(syncServer.stdout, 'data');
  const websocketUrl = syncOutput.toString().match(/ws:\/\/127\.0\.0\.1:\d+/)[0];
  async function connectBoard(cookie, initialRole) {
    class AuthenticatedSocket extends WebSocket {
      constructor(url, protocols) {
        super(url, protocols, { headers: { Cookie: cookie, Origin: 'http://localhost:3000' } });
      }
    }
    const document = new Y.Doc();
    const provider = new WebsocketProvider(websocketUrl, board.id, document, {
      WebSocketPolyfill: AuthenticatedSocket,
      disableBc: true,
      connect: false,
    });
    liveConnections.push({ provider, document });
    const replies = new Map();
    let role;
    provider.messageHandlers[STORAGE_MESSAGE] = (_encoder, decoder) => {
      const value = readStoragePayload(decoder);
      if (Object.hasOwn(value, 'role')) role = value.role;
      else replies.get(value.id)?.(value);
    };
    const waitForRole = (expected) => waitUntil(() => role === expected, `Board role ${expected}`);
    provider.connect();
    await waitUntil(() => provider.synced, 'Board synchronization');
    await waitForRole(initialRole);
    const rpc = (message) =>
      new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Storage acknowledgement timed out')),
          5000,
        );
        replies.set(message.id, (value) => {
          clearTimeout(timeout);
          replies.delete(message.id);
          value.error ? reject(new Error(value.error)) : resolve(value);
        });
        provider.ws.send(encodeStorageMessage(message));
      });
    return { document, provider, rpc, waitForRole };
  }

  async function waitUntil(predicate, description) {
    const deadline = Date.now() + 5000;
    while (!(await predicate())) {
      assert.ok(Date.now() < deadline, `${description} timed out`);
      await delay(20);
    }
  }

  const { document: liveDocument, rpc } = await connectBoard(owner.cookie, 'owner');
  liveDocument.getMap('objects').set('acknowledged', { text: 'Durable via WebSocket' });
  const acknowledgement = await rpc({ id: 1, action: 'save' });
  assert.equal(acknowledgement.saved, true);
  const savedSnapshot = await rpc({ id: 2, action: 'snapshot', title: 'WebSocket snapshot' });
  const liveSnapshot = await request(
    `/api/boards/${board.id}/snapshots/${savedSnapshot.snapshot.id}`,
    { cookie: owner.cookie },
  );
  assert.ok(liveSnapshot.objects.some((object) => object.text === 'Durable via WebSocket'));

  const setRole = (role) =>
    request(`/api/workspaces/${workspaceId}/members`, {
      cookie: owner.cookie,
      body: { email: viewer.user.email, role },
    });
  const viewerSession = sessionHash(viewer.cookie);
  const assertRevoked = async ({ provider, waitForRole }, revoke) => {
    const closing = once(provider.ws, 'close', { signal: AbortSignal.timeout(5000) });
    await revoke();
    await waitForRole(null);
    const [code] = await closing;
    assert.equal(code, 1008);
    provider.disconnect();
  };
  await setRole('editor');
  const colleague = await connectBoard(viewer.cookie, 'editor');
  const colleagueSocket = colleague.provider.ws;
  colleague.document.getMap('objects').set('colleague', { text: 'Saved as editor' });
  assert.equal((await colleague.rpc({ id: 1, action: 'save' })).saved, true);
  const journalSize = async () =>
    (
      await pool.query(
        `SELECT (SELECT count(*) FROM board_updates WHERE board_id = $1) AS updates,
            (SELECT count(*) FROM board_snapshots WHERE board_id = $1) AS snapshots`,
        [board.id],
      )
    ).rows[0];
  const before = await journalSize();
  const guardDocument = new Y.Doc();
  const guard = createBoardPersistence(pool, () => guardDocument, assert.fail);
  try {
    await guard.load(board.id);
    const lock = await pool.connect();
    let pendingUpdate;
    try {
      await lock.query('BEGIN');
      const {
        rows: [{ pid }],
      } = await lock.query('SELECT pg_backend_pid() AS pid');
      await lock.query(
        'UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2',
        [workspaceId, viewer.user.id, 'viewer'],
      );
      pendingUpdate = guard.update(board.id, viewerSession, () =>
        assert.fail('An outdated role was allowed to write'),
      );
      await waitUntil(
        async () =>
          (
            await pool.query(
              'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting',
              [pid],
            )
          ).rows[0].waiting,
        'Pending authorization lock',
      );
      await lock.query('COMMIT');
      assert.equal((await pendingUpdate).access.role, 'viewer');
    } finally {
      await lock.query('ROLLBACK');
      lock.release();
      await pendingUpdate?.catch(() => {});
    }

    await colleague.waitForRole('viewer');
    assert.equal((await colleague.rpc({ id: 2, action: 'save' })).readonly, true);
    await assert.rejects(
      colleague.rpc({ id: 3, action: 'snapshot', title: 'Viewing' }),
      /Editing permission/,
    );
    await setRole('commenter');
    await colleague.waitForRole('commenter');
    await assert.rejects(
      colleague.rpc({ id: 4, action: 'snapshot', title: 'Commenting' }),
      /Editing permission/,
    );
    assert.deepEqual(await journalSize(), before);
    await setRole('editor');
    await colleague.waitForRole('editor');
    assert.equal(colleague.provider.ws, colleagueSocket);
    colleague.document.getMap('objects').set('colleague', { text: 'Editing permitted again' });
    assert.equal((await colleague.rpc({ id: 5, action: 'save' })).saved, true);
    assert.ok(Number((await journalSize()).updates) > Number(before.updates));

    await assertRevoked(colleague, () =>
      pool.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [
        workspaceId,
        viewer.user.id,
      ]),
    );
    assert.equal((await guard.snapshot(board.id, viewerSession, 'Removed member')).access, null);
    await setRole('editor');
    await pool.query(
      "UPDATE sessions SET expires_at = clock_timestamp() + interval '2 seconds' WHERE token_hash = $1",
      [viewerSession],
    );
    await assertRevoked(await connectBoard(viewer.cookie, 'editor'), async () => {});
    assert.equal((await guard.snapshot(board.id, viewerSession, 'Expired session')).access, null);

    const renewed = await request('/api/auth/login', {
      body: { email: viewer.user.email, password: 'integration-password' },
    });
    await assertRevoked(await connectBoard(renewed.cookie, 'editor'), () =>
      request('/api/auth/logout', {
        method: 'POST',
        cookie: renewed.cookie,
        status: 204,
      }),
    );
    assert.equal(
      (await guard.snapshot(board.id, sessionHash(renewed.cookie), 'Signed out')).access,
      null,
    );

    const sessionsPath = '/api/auth/sessions';
    const webOrigin = 'http://localhost:3000';
    const loginViewer = () =>
      request('/api/auth/login', {
        body: { email: viewer.user.email, password: 'integration-password' },
      });
    const current = await loginViewer();
    const remote = await loginViewer();
    const getSessions = (cookie) => request(sessionsPath, { cookie });
    const { sessions, hasMore } = await getSessions(current.cookie);
    assert.equal(sessions.length, 2);
    assert.equal(hasMore, false);
    assert.equal(sessions[0].current, true);
    assert.equal(sessions[1].current, false);
    assert.deepEqual(Object.keys(sessions[0]).sort(), ['createdAt', 'current', 'expiresAt', 'id']);
    await request(sessionsPath, { status: 401 });
    await request(sessionsPath, { cookie: viewer.cookie, status: 401 });
    const revoke = (cookie, id, status = 200, origin = webOrigin) =>
      request(`${sessionsPath}/${id}`, { cookie, origin, status, method: 'DELETE' });
    const { sessions: ownerSessions } = await getSessions(owner.cookie);
    await revoke(current.cookie, ownerSessions[0].id, 404);
    await revoke(current.cookie, sessions[0].id, 409);
    await revoke(undefined, 'others', 401);
    await revoke(current.cookie, sessions[1].id, 403, 'http://127.0.0.1:3000');
    await revoke(current.cookie, sessions[1].id, 403, null);
    assert.equal((await getSessions(remote.cookie)).sessions.length, 2);
    await assertRevoked(await connectBoard(remote.cookie, 'editor'), async () => {
      assert.equal((await revoke(current.cookie, sessions[1].id)).revoked, 1);
    });
    await request(sessionsPath, { cookie: remote.cookie, status: 401 });
    assert.equal(
      (await guard.snapshot(board.id, sessionHash(remote.cookie), 'Remote logout')).access,
      null,
    );

    const others = await Promise.all([loginViewer(), loginViewer()]);
    assert.equal((await revoke(current.cookie, 'others')).revoked, 2);
    for (const item of others) {
      await request(sessionsPath, { cookie: item.cookie, status: 401 });
    }
    assert.equal((await getSessions(current.cookie)).sessions.length, 1);
    assert.equal((await revoke(current.cookie, 'others')).revoked, 0);
    const audit = await pool.query(
      `SELECT action, metadata FROM audit_events
        WHERE actor_id = $1 AND action IN ('session.revoked', 'sessions.revoked_others')
        ORDER BY action`,
      [viewer.user.id],
    );
    assert.deepEqual(audit.rows, [
      { action: 'session.revoked', metadata: { revoked: 1 } },
      { action: 'sessions.revoked_others', metadata: { revoked: 2 } },
    ]);

    const rival = await loginViewer();
    const rivalSession = (await getSessions(rival.cookie)).sessions[0];
    const revokeStatus = async (cookie, id) =>
      (
        await fetch(`${base}${sessionsPath}/${id}`, {
          method: 'DELETE',
          headers: { cookie, origin: webOrigin },
        })
      ).status;
    const simultaneous = await Promise.all([
      revokeStatus(current.cookie, rivalSession.id),
      revokeStatus(rival.cookie, sessions[0].id),
    ]);
    assert.deepEqual(simultaneous.sort(), [200, 401]);
  } finally {
    guardDocument.destroy();
  }
  await setRole('commenter');
  const activeViewer = await request('/api/auth/login', {
    body: { email: viewer.user.email, password: 'integration-password' },
  });
  const ownerConnection = liveConnections[0].provider;
  const archivedSocket = once(ownerConnection.ws, 'close', { signal: AbortSignal.timeout(5000) });
  const archive = (cookie, archived, status = 200) =>
    request(`/api/boards/${board.id}/archive`, {
      cookie,
      method: 'PATCH',
      body: { archived },
      status,
    });
  await archive(activeViewer.cookie, true, 403);
  await archive(owner.cookie, true);
  assert.equal((await fetch(signedImage, { headers: { cookie: owner.cookie } })).status, 404);
  assert.equal((await archivedSocket)[0], 1008);
  await archive(owner.cookie, true);
  assert.equal(await listedBoard(owner.cookie), undefined);
  await openBoard(owner.cookie, 404);
  await request(coverPath, { cookie: owner.cookie, status: 404 });
  const archivePath = `/api/boards?workspaceId=${workspaceId}&archived=1`;
  await request(archivePath, { cookie: activeViewer.cookie, status: 403 });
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
  await remove(activeViewer.cookie, 403);
  await remove(owner.cookie, 204);
  await openBoard(owner.cookie, 404);
  assert.equal((await request(archivePath, { cookie: owner.cookie })).boards.length, 0);
  const remains = await pool.query(
    `SELECT
        EXISTS (SELECT 1 FROM board_updates WHERE board_id = $1) AS updates,
        EXISTS (SELECT 1 FROM board_snapshots WHERE board_id = $1) AS snapshots,
        EXISTS (SELECT 1 FROM comment_threads WHERE board_id = $1) AS comments,
        EXISTS (SELECT 1 FROM board_images WHERE board_id = $1) AS images`,
    [board.id],
  );
  assert.deepEqual(remains.rows[0], {
    updates: false,
    snapshots: false,
    comments: false,
    images: false,
  });
  await request('/api/boards', {
    cookie: owner.cookie,
    status: 409,
    body: { id: board.id, workspaceId, title: 'Tombstone' },
  });
  console.log(
    'PASS PostgreSQL migrations, sessions, workspace roles, image quotas, last-owner protection and Yjs recovery',
  );
} finally {
  for (const { provider, document } of liveConnections) {
    provider.destroy();
    document.destroy();
  }
  syncServer?.kill();
  server.kill();
  scanner?.close();
  // #ENG Remove only records created by this run.
  // #RU Удаляем только записи, созданные этим запуском.
  if (workspaceId)
    await pool.query('DELETE FROM audit_events WHERE workspace_id = $1', [workspaceId]);
  if (workspaceId) await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
  for (const id of userIds) {
    await pool.query(
      `DELETE FROM audit_events WHERE actor_id = $1 AND action IN ('session.revoked', 'sessions.revoked_others')`,
      [id],
    );
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
  }
  await pool.end();
}
