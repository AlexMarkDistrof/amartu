import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import test from 'node:test';

test('launcher detects an occupied IPv4 address before preparing services', async (t) => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = server.address();

  const child = spawn(process.execPath, ['scripts/start.mjs', '--no-browser'], {
    env: {
      ...process.env,
      DATABASE_URL: 'postgres://unused@invalid.example/amartu',
      AMARTU_WEB_HOST: '127.0.0.1',
      AMARTU_WEB_PORT: String(port),
      AMARTU_API_PORT: '0',
      AMARTU_WS_PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 10000,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => (output += chunk));
  }
  const [code] = await once(child, 'close');
  assert.equal(code, 1, output);
  assert.match(output, new RegExp(`Порт ${port} занят`));
  assert.doesNotMatch(output, /Amartu готова|Applied migration/);
});
