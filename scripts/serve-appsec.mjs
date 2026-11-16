import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

if (process.env.NODE_ENV !== 'development')
  throw new Error('AppSec-стенд запускается только в режиме разработки.');

const files = new Map(
  await Promise.all(
    [
      ['/', 'index.html', 'text/html; charset=utf-8'],
      ['/bundle.js', 'bundle.js', 'text/javascript; charset=utf-8'],
      ['/bundle.css', 'bundle.css', 'text/css; charset=utf-8'],
    ].map(async ([path, name, type]) => [
      path,
      { type, body: await readFile(new URL(`../public/${name}`, import.meta.url)) },
    ]),
  ),
);

createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const file = files.get(request.url.split('?', 1)[0]);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, {
      'content-type': file.type,
      'content-length': file.body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    .end(request.method === 'HEAD' ? undefined : file.body);
}).listen(3001, process.env.AMARTU_APPSEC_WEB_HOST || '127.0.0.1');
