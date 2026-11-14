import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { createBoardPersistence } from '../server/board-persistence.mjs';

test('журнал Yjs восстанавливает состояние и удаление после перезапуска сервиса', async () => {
  const rows = [];
  const pool = {
    query: async (sql, params) => {
      if (sql.startsWith('SELECT'))
        return { rows: rows.filter((row) => row.boardId === params[0]) };
      rows.push({ boardId: params[0], update_data: params[1] });
      return { rows: [] };
    },
  };
  const firstDoc = new Y.Doc();
  const storage = createBoardPersistence(pool, () => firstDoc, assert.fail);
  await storage.load('demo');
  firstDoc.getMap('objects').set('note', { text: 'Сохранено' });
  firstDoc.getMap('objects').set('deleted', { text: 'Удалить' });
  firstDoc.getMap('objects').delete('deleted');
  await storage.flush();
  firstDoc.destroy();
  const restored = new Y.Doc();
  const restarted = createBoardPersistence(pool, () => restored, assert.fail);
  await restarted.load('demo');
  assert.deepEqual(restored.getMap('objects').get('note'), { text: 'Сохранено' });
  assert.equal(restored.getMap('objects').has('deleted'), false);
  restored.destroy();
});

test('ошибка записи передаётся обработчику и блокирует следующие подключения', async () => {
  const failure = new Error('Storage offline');
  let reported;
  const pool = {
    query: async (sql) => {
      if (sql.startsWith('SELECT')) return { rows: [] };
      throw failure;
    },
  };
  const document = new Y.Doc();
  const storage = createBoardPersistence(
    pool,
    () => document,
    (_board, error) => {
      reported = error;
    },
  );
  await storage.load('demo');
  document.getMap('objects').set('note', {});
  await assert.rejects(storage.flush(), /Storage offline/);
  assert.equal(reported, failure);
  await assert.rejects(storage.load('demo'), /Storage offline/);
  document.destroy();
});
