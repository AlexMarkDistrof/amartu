// #ENG Load each room once and serialize its asynchronous PostgreSQL writes.
// #RU Комната загружается один раз, записи в PostgreSQL выполняются последовательно.
import { Y } from './yjs.mjs';
import { randomUUID } from 'node:crypto';

export function createBoardPersistence(pool, getDocument, onFailure) {
  const rooms = new Map();

  async function load(boardId) {
    if (!rooms.has(boardId)) {
      const state = { pending: Promise.resolve(), error: null, ready: null, lastId: '0' };
      state.ready = (async () => {
        const document = getDocument(boardId);
        const snapshot = await pool.query(
          'SELECT snapshot_data, last_update_id FROM board_snapshots WHERE board_id = $1 ORDER BY last_update_id DESC, created_at DESC LIMIT 1',
          [boardId],
        );
        if (snapshot.rows[0]) {
          Y.applyUpdate(document, new Uint8Array(snapshot.rows[0].snapshot_data));
          state.lastId = String(snapshot.rows[0].last_update_id);
        }
        const { rows } = await pool.query(
          'SELECT id, update_data FROM board_updates WHERE board_id = $1 AND id > $2 ORDER BY id',
          [boardId, state.lastId],
        );
        rows.forEach((row) => Y.applyUpdate(document, new Uint8Array(row.update_data)));
        if (rows.length) state.lastId = String(rows.at(-1).id);
        document.on('update', (update) => {
          if (state.error) return;
          const buffer = Buffer.from(update);
          state.pending = state.pending
            .then(async () => {
              if (state.error) return;
              const result = await pool.query(
                `WITH saved AS (
                INSERT INTO board_updates (board_id, update_data) VALUES ($1, $2) RETURNING id, board_id
              ), touched AS (UPDATE boards SET updated_at = NOW() FROM saved WHERE boards.id = saved.board_id)
              SELECT id FROM saved`,
                [boardId, buffer],
              );
              state.lastId = String(result.rows[0].id);
            })
            .catch((error) => {
              state.error = error;
              onFailure(boardId, error);
            });
        });
        return document;
      })();
      rooms.set(boardId, state);
      state.ready.catch(() => rooms.delete(boardId));
    }
    const state = rooms.get(boardId);
    const document = await state.ready;
    if (state.error) throw state.error;
    return document;
  }

  async function flushBoard(boardId) {
    await load(boardId);
    const state = rooms.get(boardId);
    await state.pending;
    if (state.error) throw state.error;
  }

  async function snapshot(boardId, title, userId) {
    await load(boardId);
    const state = rooms.get(boardId);
    // #ENG Capture bytes before queueing the snapshot, keeping its journal boundary exact.
    // #RU Фиксируем байты до постановки снимка в очередь, сохраняя точную границу журнала.
    const bytes = Buffer.from(Y.encodeStateAsUpdate(await state.ready));
    const id = randomUUID();
    const operation = state.pending.then(async () => {
      if (state.error) throw state.error;
      const result = await pool.query(
        'INSERT INTO board_snapshots (id, board_id, title, snapshot_data, last_update_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, title, created_at',
        [id, boardId, title, bytes, state.lastId, userId],
      );
      return result.rows[0];
    });
    state.pending = operation
      .then(() => undefined)
      .catch((error) => {
        state.error = error;
        onFailure(boardId, error);
      });
    return operation;
  }

  async function flush() {
    for (const state of rooms.values()) {
      await state.ready;
      await state.pending;
      if (state.error) throw state.error;
    }
  }

  return { load, flush, flushBoard, snapshot };
}
