import http from 'node:http';
import './env.mjs';
import { createRequire } from 'node:module';
import { getBoardRole, getCurrentUser } from './session-user.mjs';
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
let deletionListener;
let deletionRetry;
let shuttingDown = false;

async function listenForBoardDeletion() {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
  });
  deletionListener = client;
  function retry() {
    if (deletionListener !== client) return;
    deletionListener = undefined;
    void client.end().catch(() => {});
    if (!shuttingDown) {
      deletionRetry = setTimeout(() => void listenForBoardDeletion(), 2000);
      deletionRetry.unref();
    }
  }
  client.on('error', retry);
  client.on('end', retry);
  client.on('notification', ({ payload: boardId }) => {
    if (!isBoardId(boardId)) return;
    const document = docs.get(boardId);
    persistence.discard(boardId);
    docs.delete(boardId);
    document?.conns.forEach((_, socket) => socket.close(1008, 'Board deleted'));
    document?.destroy();
  });
  try {
    await client.connect();
    await client.query('LISTEN amartu_board_deleted');
  } catch {
    retry();
  }
}
if (persistence) void listenForBoardDeletion();

const server = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: 'Not found' }));
});

const wss = new WebSocket.Server({ noServer: true, maxPayload: 10 * 1024 * 1024 });
wss.on('connection', (socket, request, boardId, initialRole) => {
  let role = initialRole;
  setupWSConnection(socket, request, { docName: boardId });
  if (!requireAuth) return;
  const handlers = socket.listeners('message');
  socket.removeAllListeners('message');
  socket.on('message', async (data) => {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    let message;
    try {
      if (decoding.readVarUint(decoder) === STORAGE_MESSAGE) {
        message = readStoragePayload(decoder);
        if (!Number.isSafeInteger(message.id) || !['save', 'snapshot'].includes(message.action))
          throw new Error('Invalid storage request');
        const currentRole = await getBoardRole(request, boardId);
        if (!currentRole) throw new Error('Access revoked');
        if (!['owner', 'editor'].includes(currentRole)) {
          if (message.action === 'snapshot') throw new Error('Editing permission required');
          if (socket.readyState === WebSocket.OPEN)
            socket.send(encodeStorageMessage({ id: message.id, readonly: true }));
          return;
        }
        let snapshot;
        if (message.action === 'snapshot') {
          if (
            typeof message.title !== 'string' ||
            !message.title.trim() ||
            message.title.length > 160
          )
            throw new Error('Invalid snapshot title');
          const user = await getCurrentUser(request);
          if (!user) throw new Error('Session expired');
          snapshot = await persistence.snapshot(boardId, message.title.trim(), user.id);
        } else await persistence.flushBoard(boardId);
        if (socket.readyState === WebSocket.OPEN)
          socket.send(encodeStorageMessage({ id: message.id, saved: true, snapshot }));
        return;
      }
    } catch (error) {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(encodeStorageMessage({ id: message?.id, error: error.message }));
      return;
    }
    if (!['owner', 'editor'].includes(role) && !isReadOnlyMessage(data)) return;
    handlers.forEach((handler) => handler.call(socket, data));
  });
  let checking = false;
  const timer = setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      role = await getBoardRole(request, boardId);
      if (!role) socket.close(1008, 'Session expired or board access revoked');
    } catch {
      socket.close(1011, 'Authorization unavailable');
    } finally {
      checking = false;
    }
  }, 30_000);
  socket.once('close', () => clearInterval(timer));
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
    const role = requireAuth ? await getBoardRole(request, boardId) : 'editor';
    if (!role) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (persistence) await persistence.load(boardId);
    if (socket.destroyed) return;
    wss.handleUpgrade(request, socket, head, (websocket) => {
      wss.emit('connection', websocket, request, boardId, role);
    });
  } catch (error) {
    console.error('WebSocket authorization failed', error.message);
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
  }
});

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
    clearTimeout(deletionRetry);
    const listener = deletionListener;
    deletionListener = undefined;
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
