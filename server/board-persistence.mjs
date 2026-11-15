// #ENG Load each room once and serialize its asynchronous PostgreSQL writes.
// #RU Комната загружается один раз, записи в PostgreSQL выполняются последовательно.
import { Y } from './yjs.mjs';
import { randomUUID } from 'node:crypto';
import { canEditBoard, getBoardAccess } from './session-user.mjs';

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

  async function write(boardId, sessionHash, operation) {
    const document = await load(boardId);
    const state = rooms.get(boardId);
    if (!state) throw new Error('Board deleted');
    const pending = state.pending.then(async () => {
      if (state.discarded) throw new Error('Board deleted');
      if (state.error) throw state.error;
      const client = await pool.connect();
      const context = {
        document,
        client,
        access: null,
        lastId: state.lastId,
        documentChanged: false,
      };
      let failure;
      try {
        await client.query('BEGIN');
        // #ENG Keep these row locks until the authorized write commits.
        // #RU Держим блокировки строк до фиксации разрешённой записи.
        context.access = await getBoardAccess(sessionHash, boardId, client, true);
        const result = canEditBoard(context.access) ? await operation(context) : undefined;
        await client.query('COMMIT');
        state.lastId = context.lastId;
        return { access: context.access, result };
      } catch (error) {
        failure = error;
        await client.query('ROLLBACK').catch(() => {});
        if (context.documentChanged && !state.discarded) {
          state.error = error;
          onFailure(boardId, error);
        }
        throw error;
      } finally {
        client.release(failure);
      }
    });
    state.pending = pending.catch(() => {});
    return pending;
  }

  function update(boardId, sessionHash, apply) {
    return write(boardId, sessionHash, async (context) => {
      const { document, client } = context;
      const updates = [];
      const collect = (update) => updates.push(update);
      document.on('update', collect);
      try {
        apply(document);
      } finally {
        document.off('update', collect);
        context.documentChanged = updates.length > 0;
      }
      if (!updates.length) return;
      const bytes = Buffer.from(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates));
      const { rows } = await client.query(
        `WITH saved AS (
           INSERT INTO board_updates (board_id, update_data) VALUES ($1, $2) RETURNING id, board_id
         ), touched AS (UPDATE boards SET updated_at = NOW() FROM saved WHERE boards.id = saved.board_id)
         SELECT id FROM saved`,
        [boardId, bytes],
      );
      context.lastId = String(rows[0].id);
    });
  }

  function snapshot(boardId, sessionHash, title) {
    return write(boardId, sessionHash, async ({ document, client, access, lastId }) => {
      const bytes = Buffer.from(Y.encodeStateAsUpdate(document));
      const { rows } = await client.query(
        'INSERT INTO board_snapshots (id, board_id, title, snapshot_data, last_update_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, title, created_at',
        [randomUUID(), boardId, title, bytes, lastId, access.userId],
      );
      return rows[0];
    });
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

  return { load, update, flush, flushBoard, snapshot, discard };
}
