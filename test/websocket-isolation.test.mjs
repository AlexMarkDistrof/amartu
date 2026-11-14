import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import test from 'node:test';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import WebSocket from 'ws';

const getFreePort = async () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });

const waitFor = async (predicate, timeout = 3_000) =>
  new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedAt > timeout) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for Yjs update'));
      }
    }, 20);
  });

const createProvider = (url, room, doc) =>
  new WebsocketProvider(url, room, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  });

test('WebSocket синхронизирует только клиентов одной доски', { timeout: 15_000 }, async (t) => {
  const port = await getFreePort();
  const server = spawn(process.execPath, ['server/sync-server.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: '',
      AMARTU_WS_HOST: '127.0.0.1',
      AMARTU_WS_PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const serverReady = once(server.stdout, 'data');

  t.after(() => {
    server.kill();
  });

  await serverReady;
  const url = `ws://127.0.0.1:${port}`;
  const firstBoardDoc = new Y.Doc();
  const sameBoardDoc = new Y.Doc();
  const otherBoardDoc = new Y.Doc();
  const firstBoard = createProvider(url, 'design-retro', firstBoardDoc);
  const sameBoard = createProvider(url, 'design-retro', sameBoardDoc);
  const otherBoard = createProvider(url, 'product-plan', otherBoardDoc);

  t.after(() => {
    firstBoard.destroy();
    sameBoard.destroy();
    otherBoard.destroy();
    firstBoardDoc.destroy();
    sameBoardDoc.destroy();
    otherBoardDoc.destroy();
  });

  const firstObjects = firstBoardDoc.getMap('objects');
  await waitFor(() => firstBoard.synced && sameBoard.synced && otherBoard.synced);
  firstObjects.set('note-1', { id: 'note-1', text: 'Only design-retro can see this' });

  await waitFor(() => sameBoardDoc.getMap('objects').has('note-1'));
  assert.equal(sameBoardDoc.getMap('objects').get('note-1').text, 'Only design-retro can see this');
  assert.equal(otherBoardDoc.getMap('objects').has('note-1'), false);
});
