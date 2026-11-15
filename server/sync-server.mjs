import http from 'node:http';
import './env.mjs';
import { createRequire } from 'node:module';
import { canEditBoard, getBoardAccess, getSessionHash } from './session-user.mjs';
import * as decoding from 'lib0/decoding';
import {
  STORAGE_MESSAGE,
  encodeStorageMessage,
  readStoragePayload,
} from '../src/lib/storage-protocol.js';
import { isBoardId } from '../src/lib/board-id.js';
import { isReadOnlyMessage } from './readonly-protocol.mjs';
import { createBoardPersistence } from './board-persistence.mjs';
import { getPool, closePool } from './db.mjs';
import pg from 'pg';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const { setupWSConnection, getYDoc, docs, setPersistence } = require('y-websocket/bin/utils');

const host = process.env.AMARTU_WS_HOST || 'localhost';
const port = Number(process.env.AMARTU_WS_PORT || process.env.PORT || 1234);
const requireAuth = Boolean(process.env.DATABASE_URL);
const allowedOrigin = process.env.AMARTU_WEB_ORIGIN || 'http://localhost:3000';
if (requireAuth) setPersistence(null);
const persistence = requireAuth
  ? createBoardPersistence(getPool(), getYDoc, (boardId, error) => {
      console.error(`Board persistence failed for ${boardId}`, error.message);
      docs.get(boardId)?.conns.forEach((_, socket) => socket.close(1011, 'Storage unavailable'));
    })
  : null;
const boardConnections = new Map();
let eventListener;
let eventRetry;
let shuttingDown = false;

async function listenForBoardEvents() {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  eventListener = client;
  function retry() {
    if (eventListener !== client) return;
    eventListener = undefined;
    void client.end().catch(() => {});
    if (!shuttingDown) {
      eventRetry = setTimeout(() => void listenForBoardEvents(), 2000);
      eventRetry.unref();
    }
  }
  client.on('error', retry);
  client.on('end', retry);
  client.on('notification', ({ channel, payload }) => {
    if (channel === 'amartu_board_deleted' && isBoardId(payload)) {
      const document = docs.get(payload);
      persistence.discard(payload);
      docs.delete(payload);
      document?.conns.forEach((_, socket) => boardConnections.get(socket)?.revoke());
      document?.destroy();
    } else if (channel === 'amartu_board_access_changed') {
      try {
        const change = JSON.parse(payload);
        boardConnections.forEach((connection) => connection.refreshIfAffected(change));
      } catch {
        console.error('Invalid board access notification');
      }
    }
  });
  try {
    await client.connect();
    await client.query('LISTEN amartu_board_deleted; LISTEN amartu_board_access_changed');
    boardConnections.forEach((connection) => connection.refresh());
  } catch {
    retry();
  }
}

const server = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'Not found' }));
});

const maxPayload = 10 * 1024 * 1024;
const wss = new WebSocket.Server({ noServer: true, maxPayload });
wss.on('connection', (socket, request, boardId, sessionHash, initialAccess) => {
  setupWSConnection(socket, request, { docName: boardId });
  if (!requireAuth) return;
  const handlers = socket.listeners('message');
  socket.removeAllListeners('message');

  let access = initialAccess;
  let sentRole;
  let expiryTimer;
  let rejectedUpdate = false;
  let pending = Promise.resolve();
  let queuedBytes = 0;
  let queuedMessages = 0;
  const isOpen = () => socket.readyState === WebSocket.OPEN;
  const send = (value) => {
    if (isOpen()) socket.send(encodeStorageMessage(value));
  };
  function revoke() {
    send({ role: null });
    socket.close(1008, 'Session expired or board access revoked');
  }
  function updateAccess(nextAccess) {
    if (!isOpen()) return;
    if (!nextAccess) {
      revoke();
      return;
    }
    const expiryChanged = access.expires_at.getTime() !== nextAccess.expires_at.getTime();
    access = nextAccess;
    if (sentRole !== access.role) {
      sentRole = access.role;
      send({ role: access.role });
    }
    if (!expiryTimer || expiryChanged) {
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(
        () => {
          expiryTimer = undefined;
          refresh();
        },
        Math.max(1, Math.min(access.expiresInMs, 2 ** 31 - 1)),
      );
    }
  }
  function enqueue(operation) {
    pending = pending.then(async () => {
      if (!isOpen()) return;
      try {
        await operation();
      } catch (error) {
        console.error('Board WebSocket operation failed', error.message);
        socket.close(1011, 'Board service unavailable');
      }
    });
    return pending;
  }
  function refresh() {
    enqueue(async () => {
      const current = await getBoardAccess(sessionHash, boardId);
      updateAccess(current);
    });
  }
  boardConnections.set(socket, {
    revoke,
    refresh,
    refreshIfAffected({ sessionId, workspaceId, userId, boardId: changedBoardId }) {
      if (
        sessionId === access.sessionId ||
        (workspaceId === access.workspaceId && userId === access.userId) ||
        changedBoardId === boardId
      )
        refresh();
    },
  });
  refresh();
  const timer = setInterval(refresh, 30_000);
  socket.once('close', () => {
    boardConnections.delete(socket);
    clearInterval(timer);
    clearTimeout(expiryTimer);
  });

  async function handleStorage(decoder) {
    let message;
    try {
      message = readStoragePayload(decoder);
      if (!Number.isSafeInteger(message.id) || !['save', 'snapshot'].includes(message.action))
        throw new Error('Invalid storage request');
      if (message.action === 'snapshot') {
        if (
          typeof message.title !== 'string' ||
          !message.title.trim() ||
          message.title.length > 160
        )
          throw new Error('Invalid snapshot title');
      }
    } catch (error) {
      send({ id: message?.id, error: error.message });
      return;
    }
    const { id, action } = message;
    if (action === 'snapshot') {
      const { access: current, result } = await persistence.snapshot(
        boardId,
        sessionHash,
        message.title.trim(),
      );
      updateAccess(current);
      if (result) send({ id, saved: true, snapshot: result });
      else send({ id, error: 'Editing permission required' });
    } else {
      await persistence.flushBoard(boardId);
      const current = await getBoardAccess(sessionHash, boardId);
      updateAccess(current);
      if (!canEditBoard(current)) send({ id, readonly: true });
      else if (rejectedUpdate) send({ id, error: 'Board changes were rejected by permissions' });
      else send({ id, saved: true });
    }
  }

  async function handleMessage(data) {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    let type;
    let syncType;
    try {
      type = decoding.readVarUint(decoder);
      if (type === 0) syncType = decoding.readVarUint(decoder);
    } catch {
      return;
    }
    if (type === STORAGE_MESSAGE) return handleStorage(decoder);
    const forward = () => {
      if (isOpen()) handlers.forEach((handler) => handler.call(socket, data));
    };
    if (isReadOnlyMessage(data)) {
      // #ENG Presence stays lightweight. State requests recheck read access.
      // #RU Курсоры не нагружают БД. Запрос состояния перепроверяет доступ на чтение.
      if (type === 0) updateAccess(await getBoardAccess(sessionHash, boardId));
      forward();
    } else if (syncType === 1 || syncType === 2) {
      const { access: current } = await persistence.update(boardId, sessionHash, forward);
      if (syncType === 2 && !canEditBoard(current)) rejectedUpdate = true;
      updateAccess(current);
    }
  }

  socket.on('message', (data) => {
    if (!isOpen()) return;
    const bytes = data.byteLength;
    if (queuedBytes + bytes > 2 * maxPayload || queuedMessages >= 256) {
      socket.close(1008, 'Too many pending board messages');
      return;
    }
    queuedBytes += bytes;
    queuedMessages += 1;
    void enqueue(() => handleMessage(data)).then(() => {
      queuedBytes -= bytes;
      queuedMessages -= 1;
    });
  });
});

server.on('upgrade', async (request, socket, head) => {
  socket.on('error', () => socket.destroy());
  try {
    const boardId = new URL(request.url, 'http://localhost').pathname.slice(1);
    if (!isBoardId(boardId)) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    if (requireAuth && request.headers.origin !== allowedOrigin) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const sessionHash = requireAuth ? getSessionHash(request) : null;
    const access = requireAuth ? await getBoardAccess(sessionHash, boardId) : null;
    if (requireAuth && !access) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (persistence) await persistence.load(boardId);
    if (socket.destroyed) return;
    wss.handleUpgrade(request, socket, head, (websocket) => {
      wss.emit('connection', websocket, request, boardId, sessionHash, access);
    });
  } catch (error) {
    console.error('WebSocket authorization failed', error.message);
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
  }
});

if (persistence) void listenForBoardEvents();
server.listen(port, host, () => {
  console.log(`Amartu sync server: ws://${host}:${server.address().port}`);
  console.log(`Health check: http://${host}:${server.address().port}/health`);
  if (process.connected) process.send({ type: 'listening', port: server.address().port });
});

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  wss.clients.forEach((socket) => socket.terminate());
  try {
    await persistence?.flush();
  } catch (error) {
    console.error('Failed to flush board changes', error.message);
    process.exitCode = 1;
  } finally {
    docs.forEach((document) => document.destroy());
    clearTimeout(eventRetry);
    const listener = eventListener;
    eventListener = undefined;
    await listener?.end().catch(() => {});
    await closePool();
    if (process.connected) process.disconnect();
  }
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (message) => {
  if (message?.type === 'shutdown') void shutdown();
});
