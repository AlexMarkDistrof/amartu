// #ENG Load each room once and serialize its asynchronous PostgreSQL writes.
// #RU Комната загружается один раз, записи в PostgreSQL выполняются последовательно.
import { Y } from './yjs.mjs';
import { randomUUID } from 'node:crypto';

export async function loadBoardDocument(pool, document, boardId, throughId = null) {
  const snapshot = await pool.query(
    `SELECT snapshot_data, last_update_id FROM board_snapshots
      WHERE board_id = $1 AND ($2::bigint IS NULL OR last_update_id <= $2)
      ORDER BY last_update_id DESC, created_at DESC LIMIT 1`,
    [boardId, throughId],
  );
  const saved = snapshot.rows[0];
  if (saved) Y.applyUpdate(document, new Uint8Array(saved.snapshot_data));
  const lastId = String(saved?.last_update_id ?? 0);
  const { rows } = await pool.query(
    `SELECT id, update_data FROM board_updates
      WHERE board_id = $1 AND id > $2 AND ($3::bigint IS NULL OR id <= $3) ORDER BY id`,
    [boardId, lastId, throughId],
  );
  rows.forEach((row) => Y.applyUpdate(document, new Uint8Array(row.update_data)));
  return rows.length ? String(rows.at(-1).id) : lastId;
}

export function createBoardPersistence(pool, getDocument, onFailure) {
  const rooms = new Map();

  async function load(boardId) {
    if (!rooms.has(boardId)) {
      const state = {
        pending: Promise.resolve(),
        error: null,
        ready: null,
        lastId: '0',
        discarded: false,
      };
      state.ready = (async () => {
        const document = getDocument(boardId);
        state.lastId = await loadBoardDocument(pool, document, boardId);
        document.on('update', (update) => {
          if (state.error || state.discarded) return;
          const buffer = Buffer.from(update);
          state.pending = state.pending
            .then(async () => {
              if (state.error || state.discarded) return;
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
              if (state.discarded) return;
              state.error = error;
              onFailure(boardId, error);
            });
        });
        return document;
      })();
      rooms.set(boardId, state);
      state.ready.catch(() => {
        if (rooms.get(boardId) === state) rooms.delete(boardId);
      });
    }
    const state = rooms.get(boardId);
    const document = await state.ready;
    if (state.discarded) throw new Error('Board deleted');
    if (state.error) throw state.error;
    return document;
  }

  async function flushBoard(boardId) {
    await load(boardId);
    const state = rooms.get(boardId);
    if (!state) throw new Error('Board deleted');
    await state.pending;
    if (state.discarded) throw new Error('Board deleted');
    if (state.error) throw state.error;
  }

  async function snapshot(boardId, title, userId) {
    await load(boardId);
    const state = rooms.get(boardId);
    if (!state) throw new Error('Board deleted');
    // #ENG Capture bytes before queueing the snapshot, keeping its journal boundary exact.
    // #RU Фиксируем байты до постановки снимка в очередь, сохраняя точную границу журнала.
    const bytes = Buffer.from(Y.encodeStateAsUpdate(await state.ready));
    const id = randomUUID();
    const operation = state.pending.then(async () => {
      if (state.discarded) throw new Error('Board deleted');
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
        if (state.discarded) return;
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

  function discard(boardId) {
    const state = rooms.get(boardId);
    if (state) state.discarded = true;
    rooms.delete(boardId);
  }

  return { load, flush, flushBoard, snapshot, discard };
}
