import assert from 'node:assert/strict';
import test from 'node:test';
import { Y } from '../server/yjs.mjs';
import { createBoardPersistence } from '../server/board-persistence.mjs';

function database(query, access = { role: 'editor' }) {
  return {
    query,
    connect: async () => ({
      async query(sql, params) {
        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return;
        if (sql.includes('WITH access AS')) return { rows: access ? [access] : [] };
        return query(sql, params);
      },
      release() {},
    }),
  };
}

test('журнал Yjs восстанавливает состояние и удаление после перезапуска сервиса', async () => {
  const rows = [];
  const pool = database(async (sql, params) => {
    if (sql.includes('FROM board_snapshots')) return { rows: [] };
    if (sql.startsWith('SELECT')) return { rows: rows.filter((row) => row.boardId === params[0]) };
    rows.push({ id: rows.length + 1, boardId: params[0], update_data: params[1] });
    return { rows: [{ id: rows.length }] };
  });
  const firstDoc = new Y.Doc();
  const storage = createBoardPersistence(pool, () => firstDoc, assert.fail);
  await storage.update('demo', 'session', (doc) => {
    doc.getMap('objects').set('note', { text: 'Сохранено' });
    doc.getMap('objects').set('deleted', { text: 'Удалить' });
  });
  await storage.update('demo', 'session', (doc) => doc.getMap('objects').delete('deleted'));
  await storage.flush();
  firstDoc.destroy();
  const restored = new Y.Doc();
  const restarted = createBoardPersistence(pool, () => restored, assert.fail);
  await restarted.load('demo');
  assert.deepEqual(restored.getMap('objects').get('note'), { text: 'Сохранено' });
  assert.equal(restored.getMap('objects').has('deleted'), false);
  restored.destroy();
});

test('подтверждение ждёт завершения записи, а не только постановки в очередь', async () => {
  let finishWrite;
  const gate = new Promise((resolve) => {
    finishWrite = resolve;
  });
  const pool = database(async (sql) => {
    if (sql.startsWith('SELECT')) return { rows: [] };
    await gate;
    return { rows: [{ id: '1' }] };
  });
  const document = new Y.Doc();
  const storage = createBoardPersistence(pool, () => document, assert.fail);
  await storage.load('demo');
  const write = storage.update('demo', 'session', (doc) => doc.getMap('objects').set('note', {}));
  let acknowledged = false;
  const barrier = storage.flushBoard('demo').then(() => {
    acknowledged = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(acknowledged, false);
  finishWrite();
  await write;
  await barrier;
  assert.equal(acknowledged, true);
  document.destroy();
});

test('ошибка записи передаётся обработчику и блокирует следующие подключения', async () => {
  const failure = new Error('Storage offline');
  let reported;
  const pool = database(async (sql) => {
    if (sql.startsWith('SELECT')) return { rows: [] };
    throw failure;
  });
  const document = new Y.Doc();
  const storage = createBoardPersistence(
    pool,
    () => document,
    (_board, error) => {
      reported = error;
    },
  );
  await assert.rejects(
    storage.update('demo', 'session', (doc) => doc.getMap('objects').set('note', {})),
    /Storage offline/,
  );
  await assert.rejects(storage.flush(), /Storage offline/);
  assert.equal(reported, failure);
  await assert.rejects(storage.load('demo'), /Storage offline/);
  document.destroy();
});

test('доступ на чтение разрешает загрузку, но блокирует запись и снимок', async () => {
  for (const access of [{ role: 'viewer' }, { role: 'commenter' }, null]) {
    const pool = database(async (sql) => {
      assert.ok(sql.startsWith('SELECT'));
      return { rows: [] };
    }, access);
    const document = new Y.Doc();
    try {
      const storage = createBoardPersistence(pool, () => document, assert.fail);
      const change = await storage.update('demo', 'session', () =>
        assert.fail('Unexpected update'),
      );
      assert.equal(change.access, access);
      const snapshot = await storage.snapshot('demo', 'session', 'Снимок');
      assert.equal(snapshot.result, undefined);
    } finally {
      document.destroy();
    }
  }
});
