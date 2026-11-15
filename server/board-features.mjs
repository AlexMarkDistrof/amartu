import { randomUUID } from 'node:crypto';
import { Y } from './yjs.mjs';
import { getPool } from './db.mjs';
import { getCurrentUser, getBoardRole } from './session-user.mjs';
import { HttpError } from './http-error.mjs';
import { projectBoardObject } from '../src/lib/structured-board.js';

export async function handleBoardFeatures(
  request,
  response,
  url,
  { readJson, send, assertTrustedOrigin },
) {
  const match = url.pathname.match(
    /^\/api\/boards\/([A-Za-z0-9_-]{1,64})\/(snapshots|threads)(?:\/([0-9a-f-]{36}))?(?:\/(comments|resolve))?$/i,
  );
  if (!match) return false;
  const [, boardId, feature, id, action] = match;
  if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    throw new HttpError(400, 'Invalid ID.');
  const user = await getCurrentUser(request);
  if (!user) throw new HttpError(401, 'Authentication required.');
  const role = await getBoardRole(request, boardId);
  if (!role) throw new HttpError(404, 'Board not found.');
  const pool = getPool();

  if (feature === 'snapshots' && request.method === 'GET' && !action) {
    if (!id) {
      const { rows } = await pool.query(
        'SELECT id, title, created_at FROM board_snapshots WHERE board_id = $1 ORDER BY created_at DESC LIMIT 50',
        [boardId],
      );
      send(response, 200, { snapshots: rows });
    } else {
      const { rows } = await pool.query(
        'SELECT title, snapshot_data FROM board_snapshots WHERE id = $1 AND board_id = $2',
        [id, boardId],
      );
      if (!rows[0]) throw new HttpError(404, 'Snapshot not found.');
      const document = new Y.Doc();
      try {
        Y.applyUpdate(document, new Uint8Array(rows[0].snapshot_data));
        send(response, 200, {
          format: 'amartu',
          version: 1,
          boardId,
          title: rows[0].title,
          objects: Array.from(document.getMap('objects').values(), (object) =>
            projectBoardObject(object, document),
          ),
        });
      } finally {
        document.destroy();
      }
    }
    return true;
  }

  if (feature === 'threads' && request.method === 'GET' && !id) {
    const { rows } = await pool.query(
      `SELECT t.id, t.object_id, t.created_by, t.resolved_at, t.created_at,
        COALESCE((SELECT json_agg(json_build_object('id',c.id,'body',c.body,'authorId',c.author_id,'authorName',u.display_name,'createdAt',c.created_at) ORDER BY c.created_at, c.id)
        FROM thread_comments c JOIN users u ON u.id=c.author_id WHERE c.thread_id=t.id), '[]'::json) AS comments
       FROM comment_threads t WHERE t.board_id=$1 ORDER BY t.created_at DESC LIMIT 200`,
      [boardId],
    );
    send(response, 200, { threads: rows });
    return true;
  }

  if (feature !== 'threads' || request.method !== 'POST')
    throw new HttpError(404, 'Route not found.');
  assertTrustedOrigin(request);
  if (!['owner', 'editor', 'commenter'].includes(role))
    throw new HttpError(403, 'Comment permission required.');
  const input = await readJson(request);
  if (
    action !== 'resolve' &&
    (typeof input.body !== 'string' || !input.body.trim() || input.body.length > 10000)
  )
    throw new HttpError(400, 'Comment must contain 1–10000 characters.');
  if (
    input.objectId !== undefined &&
    (typeof input.objectId !== 'string' || input.objectId.length > 256)
  )
    throw new HttpError(400, 'Invalid object ID.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let threadId = id;
    if (!id) {
      threadId = randomUUID();
      await client.query(
        'INSERT INTO comment_threads (id,board_id,object_id,created_by) VALUES ($1,$2,$3,$4)',
        [threadId, boardId, input.objectId || null, user.id],
      );
    } else {
      const { rows } = await client.query(
        'SELECT created_by, resolved_at FROM comment_threads WHERE id=$1 AND board_id=$2 FOR UPDATE',
        [id, boardId],
      );
      if (!rows[0]) throw new HttpError(404, 'Thread not found.');
      if (action === 'resolve') {
        if (rows[0].created_by !== user.id && !['owner', 'editor'].includes(role))
          throw new HttpError(403, 'Thread author or editor permission required.');
        if (typeof input.resolved !== 'boolean')
          throw new HttpError(400, 'resolved must be boolean.');
        await client.query('UPDATE comment_threads SET resolved_at=$1 WHERE id=$2', [
          input.resolved ? new Date() : null,
          id,
        ]);
      } else if (action !== 'comments') throw new HttpError(404, 'Route not found.');
      else if (rows[0].resolved_at) throw new HttpError(409, 'Reopen the thread before replying.');
    }
    if (action !== 'resolve')
      await client.query(
        'INSERT INTO thread_comments (id,thread_id,author_id,body) VALUES ($1,$2,$3,$4)',
        [randomUUID(), threadId, user.id, input.body.trim()],
      );
    await client.query('COMMIT');
    send(response, id ? 200 : 201, { threadId });
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
