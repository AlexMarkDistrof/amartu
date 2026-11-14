// #ENG Load each room once and serialize its asynchronous PostgreSQL writes.
// #RU Комната загружается один раз, записи в PostgreSQL выполняются последовательно.
import * as Y from 'yjs';

export function createBoardPersistence(pool, getDocument, onFailure) {
  const rooms = new Map();

  async function load(boardId) {
    if (!rooms.has(boardId)) {
      const state = { pending: Promise.resolve(), error: null, ready: null };
      state.ready = (async () => {
        const { rows } = await pool.query(
          'SELECT update_data FROM board_updates WHERE board_id = $1 ORDER BY id',
          [boardId],
        );
        const document = getDocument(boardId);
        rows.forEach((row) => Y.applyUpdate(document, new Uint8Array(row.update_data)));
        document.on('update', (update) => {
          if (state.error) return;
          const buffer = Buffer.from(update);
          state.pending = state.pending
            .then(() => {
              if (state.error) return;
              return pool.query(
                `WITH saved AS (
                INSERT INTO board_updates (board_id, update_data) VALUES ($1, $2) RETURNING board_id
              ) UPDATE boards SET updated_at = NOW() FROM saved WHERE boards.id = saved.board_id`,
                [boardId, buffer],
              );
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

  async function flush() {
    for (const state of rooms.values()) {
      await state.ready;
      await state.pending;
      if (state.error) throw state.error;
    }
  }

  return { load, flush };
}
