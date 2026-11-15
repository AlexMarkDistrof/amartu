import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test as base } from '@playwright/test';
import { startTestScanner } from '../clamd-fixture.mjs';

async function serveBuild() {
  const files = new Map(
    await Promise.all(
      [
        ['/', 'index.html', 'text/html; charset=utf-8'],
        ['/bundle.js', 'bundle.js', 'text/javascript'],
        ['/bundle.css', 'bundle.css', 'text/css'],
      ].map(async ([path, filename, type]) => [
        path,
        { type, body: await readFile(`public/${filename}`) },
      ]),
    ),
  );
  const web = createServer((request, response) => {
    const file = files.get(request.url.split('?')[0]);
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': file.type }).end(file.body);
  });
  web.listen(0, '127.0.0.1');
  await once(web, 'listening');
  return web;
}

export const test = base.extend({
  app: [
    async ({}, use) => {
      if (!process.env.TEST_DATABASE_URL)
        throw new Error('Set TEST_DATABASE_URL to a dedicated PostgreSQL test database.');
      const env = { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL };
      const migration = spawn(process.execPath, ['server/migrate.mjs'], { env, stdio: 'inherit' });
      const [code] = await once(migration, 'exit');
      if (code !== 0) throw new Error(`Test migration exited with code ${code}.`);

      const web = await serveBuild();
      const children = [];
      let scanner;
      async function start(entry, extraEnv) {
        const child = spawn(process.execPath, [entry], {
          env: { ...env, ...extraEnv },
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        });
        children.push(child);
        const closed = once(child, 'exit').then(([code]) => {
          throw new Error(`${entry} exited during startup (${code}).`);
        });
        const [message] = await Promise.race([
          once(child, 'message', { signal: AbortSignal.timeout(10000) }),
          closed,
        ]);
        return message.port;
      }

      try {
        const scannerPort = process.env.AMARTU_TEST_CLAMD_PORT;
        if (!scannerPort) scanner = await startTestScanner();
        env.AMARTU_CLAMD_HOST = '127.0.0.1';
        env.AMARTU_CLAMD_PORT = scannerPort || String(scanner.address().port);
        const origin = `http://127.0.0.1:${web.address().port}`;
        env.AMARTU_WEB_ORIGIN = origin;
        const [api, sync] = await Promise.all([
          start('server/api-server.mjs', { AMARTU_API_HOST: '127.0.0.1', AMARTU_API_PORT: '0' }),
          start('server/sync-server.mjs', { AMARTU_WS_HOST: '127.0.0.1', AMARTU_WS_PORT: '0' }),
        ]);
        await use({
          origin,
          config: {
            managed: true,
            apiUrl: `http://127.0.0.1:${api}`,
            websocketUrl: `ws://127.0.0.1:${sync}`,
          },
        });
      } finally {
        web.close();
        scanner?.close();
        await Promise.all(
          children.map(async (child) => {
            if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
            const finished = once(child, 'exit');
            const timeout = setTimeout(() => child.kill(), 5000);
            if (child.connected) child.send({ type: 'shutdown' }, () => {});
            else child.kill();
            await finished;
            clearTimeout(timeout);
          }),
        );
      }
    },
    { scope: 'worker' },
  ],
});
