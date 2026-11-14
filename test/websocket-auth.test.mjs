import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';

test('WebSocket с PostgreSQL отклоняет анонимное подключение', { timeout: 15_000 }, async (t) => {
  const server = spawn(process.execPath, ['server/sync-server.mjs'], {
    env: {
      ...process.env,
      DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
      AMARTU_WS_HOST: '127.0.0.1',
      AMARTU_WS_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  const base = output
    .toString()
    .match(/ws:\/\/127\.0\.0\.1:\d+/)[0]
    .replace('ws:', 'http:');
  const status = await new Promise((resolve, reject) => {
    const request = http.get(
      `${base}/demo`,
      {
        headers: {
          Origin: 'http://localhost:3000',
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('Anonymous client was accepted'));
    });
    request.on('error', reject);
  });
  assert.equal(status, 403);
});
