import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

test(
  'API отклоняет некорректные запросы до обращения к PostgreSQL',
  { timeout: 15_000 },
  async (t) => {
    const server = spawn(process.execPath, ['server/api-server.mjs'], {
      env: { ...process.env, AMARTU_API_PORT: '0', AMARTU_API_HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(async () => {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    });
    const [output] = await once(server.stdout, 'data');
    const base = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(base);
    const post = (body, origin) =>
      fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(origin && { origin }) },
        body,
      });
    assert.equal((await post('null')).status, 400);
    assert.equal((await post('[]')).status, 400);
    assert.equal((await post('{"email":"test@example.ru","password":42}')).status, 400);
    assert.equal((await post('{}', 'https://untrusted.invalid')).status, 403);
    assert.equal((await post(JSON.stringify({ text: 'x'.repeat(100_001) }))).status, 413);
    const response = await fetch(`${base}/api/me`, { headers: { cookie: 'invalid=%ZZ' } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { user: null });
    assert.equal(response.headers.get('cache-control'), 'no-store');
  },
);
