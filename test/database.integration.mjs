import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import * as Y from 'yjs';
import { createBoardPersistence } from '../server/board-persistence.mjs';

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
try {
  const [output] = await once(server.stdout, 'data');
  const base = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  async function request(path, { cookie, body, status = 200 } = {}) {
    const response = await fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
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
  await request(`/api/workspaces/${workspaceId}/members`, {
    cookie: owner.cookie,
    body: { email: viewer.user.email, role: 'viewer' },
  });
  const visible = await request(`/api/boards/${board.id}`, { cookie: viewer.cookie });
  assert.equal(visible.board.role, 'viewer');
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
  } finally {
    first.destroy();
    restored.destroy();
  }
  console.log(
    'PASS PostgreSQL migrations, sessions, workspace roles, last-owner protection and Yjs recovery',
  );
} finally {
  server.kill();
  // #ENG Remove only records created by this run.
  // #RU Удаляем только записи, созданные этим запуском.
  if (workspaceId)
    await pool.query('DELETE FROM audit_events WHERE workspace_id = $1', [workspaceId]);
  if (workspaceId) await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
  for (const id of userIds) await pool.query('DELETE FROM users WHERE id = $1', [id]);
  await pool.end();
}
