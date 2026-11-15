import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isImageId } from '../src/lib/image-formats.js';
import { getPool } from './db.mjs';
import { HttpError } from './http-error.mjs';
import { normalizeImage, readImageBody } from './image-upload.mjs';
import { createRateLimiter } from './rate-limit.mjs';
import { canEditBoard, getBoardAccess, getSessionHash } from './session-user.mjs';

const TTL_SECONDS = 120;
const MAX_UPLOADS = 4;
const MAX_BOARD_IMAGES = 64;
const MAX_BOARD_PIXELS = 48_000_000;
const MAX_BOARD_BYTES = 64 * 1024 * 1024;
const MAX_WORKSPACE_BYTES = 256 * 1024 * 1024;
// #ENG A portable JSON import can contain up to 64 distinct uploads.
// #RU Переносимый JSON может содержать до 64 отдельных файлов.
const allowAccount = createRateLimiter({ limit: 72 });
const allowAddress = createRateLimiter({ limit: 160 });
let activeUploads = 0;

function notFound() {
  return new HttpError(404, 'Изображение недоступно на этой доске.');
}

function sign(key, sessionId, boardId, id, expires) {
  return createHmac('sha256', key)
    .update(JSON.stringify([sessionId, boardId, id, expires]))
    .digest('base64url');
}

async function storeImage(session, boardId, workspaceId, image) {
  const { data, mimeType, width, height } = image;
  const digest = createHash('sha256').update(data).digest();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    // #ENG Serialize uploads across boards in the same workspace before checking aggregate quotas.
    // #RU Проверяем общую квоту пространства последовательно для всех его досок.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 808))', [workspaceId]);
    const access = await getBoardAccess(session, boardId, client, true);
    if (!canEditBoard(access) || access.workspaceId !== workspaceId)
      throw new HttpError(403, 'Для загрузки нужны права редактирования доски.');
    const {
      rows: [existing],
    } = await client.query('SELECT id FROM board_images WHERE board_id=$1 AND digest=$2', [
      boardId,
      digest,
    ]);
    if (existing) {
      await client.query('COMMIT');
      return { id: existing.id, width, height };
    }
    const {
      rows: [usage],
    } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE i.board_id = $1) AS count,
              COALESCE(SUM(i.width * i.height) FILTER (WHERE i.board_id = $1), 0) AS "boardPixels",
              COALESCE(SUM(octet_length(i.pixels)) FILTER (WHERE i.board_id = $1), 0) AS "boardBytes",
              COALESCE(SUM(octet_length(i.pixels)), 0) AS "workspaceBytes"
       FROM board_images i JOIN boards b ON b.id = i.board_id WHERE b.workspace_id = $2`,
      [boardId, workspaceId],
    );
    if (
      Number(usage.count) >= MAX_BOARD_IMAGES ||
      Number(usage.boardPixels) + width * height > MAX_BOARD_PIXELS ||
      Number(usage.boardBytes) + data.length > MAX_BOARD_BYTES ||
      Number(usage.workspaceBytes) + data.length > MAX_WORKSPACE_BYTES
    )
      throw new HttpError(409, 'Достигнут лимит изображений доски или пространства.');
    const id = randomUUID();
    await client.query(
      `INSERT INTO board_images (id,board_id,digest,signing_key,mime_type,width,height,pixels)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, boardId, digest, randomBytes(32), mimeType, width, height, data],
    );
    await client.query('COMMIT');
    return { id, width, height };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function handleBoardImages(request, response, url, { send, assertTrustedOrigin }) {
  const match =
    /^\/api\/boards\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/images(?:\/([^/]+)(\/access)?)?$/.exec(
      url.pathname,
    );
  if (!match) return false;
  const [, boardId, id, issueToken] = match;
  const upload = !id && request.method === 'POST';
  if (!upload && (!isImageId(id) || request.method !== 'GET')) throw notFound();
  if (upload) response.setHeader('connection', 'close');
  const session = getSessionHash(request);
  if (!session) throw new HttpError(401, 'Authentication required.');
  if (upload) assertTrustedOrigin(request);
  const access = await getBoardAccess(session, boardId);
  if (!access) throw notFound();

  if (upload) {
    if (!canEditBoard(access))
      throw new HttpError(403, 'Для загрузки нужны права редактирования доски.');
    if (
      activeUploads >= MAX_UPLOADS ||
      !allowAddress(request.socket.remoteAddress) ||
      !allowAccount(access.userId)
    ) {
      response.setHeader('retry-after', '60');
      throw new HttpError(429, 'Слишком много загрузок. Повторите попытку через минуту.');
    }
    activeUploads++;
    const deadline = setTimeout(() => {
      if (!request.complete) request.destroy();
    }, 15_000);
    try {
      const { bytes, contentType } = await readImageBody(request);
      const image = await normalizeImage(bytes, contentType);
      send(response, 201, await storeImage(session, boardId, access.workspaceId, image));
    } finally {
      clearTimeout(deadline);
      activeUploads--;
    }
    return true;
  }

  const pool = getPool();
  const {
    rows: [image],
  } = await pool.query(
    'SELECT signing_key, width, height FROM board_images WHERE board_id=$1 AND id=$2',
    [boardId, id],
  );
  if (!image) throw notFound();
  const now = Math.floor(Date.now() / 1000);
  if (issueToken) {
    const expires = now + TTL_SECONDS;
    send(response, 200, {
      expires,
      signature: sign(image.signing_key, access.sessionId, boardId, id, expires),
      width: image.width,
      height: image.height,
    });
    return true;
  }

  const expires = Number(url.searchParams.get('expires'));
  const signature = url.searchParams.get('signature');
  if (
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + TTL_SECONDS ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature ?? '')
  )
    throw notFound();
  const expected = sign(image.signing_key, access.sessionId, boardId, id, expires);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw notFound();
  const {
    rows: [asset],
  } = await pool.query(
    `SELECT i.mime_type, i.pixels
       FROM board_images i JOIN boards b ON b.id = i.board_id
       JOIN workspace_members wm ON wm.workspace_id = b.workspace_id
       JOIN sessions s ON s.user_id = wm.user_id
      WHERE i.board_id = $1 AND i.id = $2 AND b.archived_at IS NULL
        AND s.id = $3 AND s.token_hash = $4 AND s.expires_at > clock_timestamp()
        AND to_timestamp($5) > clock_timestamp()`,
    [boardId, id, access.sessionId, session, expires],
  );
  if (!asset) throw notFound();
  if (response.destroyed || response.writableEnded) return true;
  response.writeHead(200, {
    'content-type': asset.mime_type,
    'content-length': asset.pixels.length,
    'content-disposition': 'inline',
    'content-security-policy': "default-src 'none'; sandbox",
    'referrer-policy': 'no-referrer',
  });
  response.end(asset.pixels);
  return true;
}
