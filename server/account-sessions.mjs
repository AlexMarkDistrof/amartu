import { randomUUID } from 'node:crypto';
import { getPool } from './db.mjs';
import { HttpError } from './http-error.mjs';
import { getSessionHash } from './session-user.mjs';

const LIST_LIMIT = 50;
const sessionIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function requireSessionHash(request) {
  const hash = getSessionHash(request);
  if (!hash) throw new HttpError(401, 'Authentication required.');
  return hash;
}

export async function listAccountSessions(request) {
  const { rows } = await getPool().query(
    `SELECT session.id, session.created_at AS "createdAt", session.expires_at AS "expiresAt",
            (session.id = active.id) AS "current"
       FROM sessions AS active
       JOIN sessions AS session ON session.user_id = active.user_id
      WHERE active.token_hash = $1 AND active.expires_at > statement_timestamp()
        AND session.expires_at > statement_timestamp()
      ORDER BY "current" DESC, session.created_at DESC, session.id
      LIMIT $2`,
    [requireSessionHash(request), LIST_LIMIT + 1],
  );
  if (!rows.length) throw new HttpError(401, 'Authentication required.');
  return { sessions: rows.slice(0, LIST_LIMIT), hasMore: rows.length > LIST_LIMIT };
}

export async function revokeAccountSessions(request, target) {
  const hash = requireSessionHash(request);
  const allOthers = target === 'others';
  if (!allOthers && !sessionIdPattern.test(target)) throw new HttpError(404, 'Session not found.');

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    // Serialize new sessions and revocations for this account before locking session rows.
    const { rows: accounts } = await client.query(
      `SELECT users.id FROM users JOIN sessions ON sessions.user_id = users.id
        WHERE sessions.token_hash = $1 FOR NO KEY UPDATE OF users`,
      [hash],
    );
    const account = accounts[0];
    if (!account) throw new HttpError(401, 'Authentication required.');
    const { rows: activeSessions } = await client.query(
      `WITH active AS MATERIALIZED (
         SELECT id, expires_at FROM sessions WHERE token_hash = $1 AND user_id = $2 FOR SHARE
       )
       SELECT id FROM active WHERE expires_at > clock_timestamp()`,
      [hash, account.id],
    );
    const current = activeSessions[0];
    if (!current) throw new HttpError(401, 'Authentication required.');
    if (!allOthers && target.toLowerCase() === current.id)
      throw new HttpError(409, 'Use logout to end the current session.');

    const { rowCount: revoked } = await client.query(
      `DELETE FROM sessions WHERE user_id = $1 AND id <> $2 AND expires_at > clock_timestamp()
        ${allOthers ? '' : 'AND id = $3'}`,
      allOthers ? [account.id, current.id] : [account.id, current.id, target],
    );
    if (!allOthers && !revoked) throw new HttpError(404, 'Session not found.');
    if (revoked) {
      await client.query(
        `INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          account.id,
          allOthers ? 'sessions.revoked_others' : 'session.revoked',
          allOthers ? 'account' : 'session',
          allOthers ? account.id : target.toLowerCase(),
          { revoked },
        ],
      );
    }
    await client.query('COMMIT');
    return { revoked };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
