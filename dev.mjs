// dev.mjs
// Скрипт сборки и dev-сервера на чистом esbuild.
import * as esbuild from 'esbuild';
import './server/env.mjs';

const isBuild = process.argv.includes('--build');
const wsUrl = process.env.AMARTU_WS_URL || 'ws://localhost:1234';
const roomName = process.env.AMARTU_ROOM || 'amartu-room';

const options = {
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outfile: 'public/bundle.js',
  sourcemap: true,
  target: ['es2020'],
  jsx: 'automatic',
  format: 'esm',
  define: {
    'process.env.NODE_ENV': isBuild ? '"production"' : '"development"',
    __AMARTU_WS_URL__: JSON.stringify(wsUrl),
    __AMARTU_ROOM__: JSON.stringify(roomName),
    __AMARTU_MANAGED__: JSON.stringify(Boolean(process.env.DATABASE_URL)),
    __AMARTU_API_URL__: JSON.stringify(process.env.AMARTU_API_URL || ''),
  },
  minify: isBuild,
  logLevel: 'info',
};

if (isBuild) {
  await esbuild.build(options);
  console.log('✅ Build complete');
  process.exit(0);
} else {
  const ctx = await esbuild.context(options);
  await ctx.watch();

  const { host, hosts, port } = await ctx.serve({
    servedir: 'public',
    host: process.env.AMARTU_WEB_HOST || '127.0.0.1',
    port: Number(process.env.AMARTU_WEB_PORT || 3000),
  });

  // Совместимость с esbuild < 0.25.0 (host) и >= 0.25.0 (hosts)
  const displayHost = host || (hosts && hosts[0]) || 'localhost';

  console.log(`🚀 Dev server: http://${displayHost}:${port}`);
  if (process.connected) process.send({ type: 'listening', port });
  console.log('   Файлы пересобираются автоматически, но браузер нужно обновлять вручную (F5).');
  console.log('   Останови через Ctrl+C.');
  let stopping = false;
  const stopDev = async () => {
    if (stopping) return;
    stopping = true;
    await ctx.dispose();
    if (process.connected) process.disconnect();
  };
  process.once('SIGINT', stopDev);
  process.once('SIGTERM', stopDev);
  process.on('message', (message) => {
    if (message?.type === 'shutdown') void stopDev();
  });
}
