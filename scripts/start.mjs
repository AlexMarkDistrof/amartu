// #ENG One entry point for Windows startup, dependency checks and managed-mode smoke testing.
// #RU Единая точка запуска Windows, проверки зависимостей и smoke-теста режима с аккаунтами.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import net from 'node:net';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const smoke = process.argv.includes('--smoke');
const children = [];
let stopping = false;
let env;

function launch(program, args, options = {}) {
  const child = spawn(program, args, {
    cwd: root,
    env,
    windowsHide: true,
    stdio: 'inherit',
    ...options,
  });
  return child;
}
function run(program, args) {
  return new Promise((resolve, reject) => {
    const child = launch(program, args);
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${program} завершился с кодом ${code}.`)),
    );
  });
}
function npm(command) {
  if (process.platform === 'win32') return run('cmd.exe', ['/d', '/s', '/c', `npm.cmd ${command}`]);
  return run('npm', command.split(' '));
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function dockerReady() {
  return new Promise((resolve) => {
    const child = launch('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('exit', (code) => resolve(code === 0));
  });
}
async function ensureDocker() {
  if (await dockerReady()) return;
  const candidates = [
    join(process.env.LOCALAPPDATA || '', 'Programs/DockerDesktop/Docker Desktop.exe'),
    join(process.env.ProgramFiles || '', 'Docker/Docker/Docker Desktop.exe'),
  ];
  const dockerDesktop = candidates.find(existsSync);
  if (!dockerDesktop)
    throw new Error('Установите и запустите Docker Desktop с поддержкой Linux containers.');
  console.log('Запускается Docker Desktop…');
  const desktop = launch(dockerDesktop, [], { detached: true, stdio: 'ignore' });
  desktop.unref();
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await dockerReady()) return;
    await delay(1000);
  }
  throw new Error('Docker ещё не готов. Откройте Docker Desktop и повторите запуск.');
}

async function assertFree(port) {
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () =>
      reject(
        new Error(
          `Порт ${port} занят. Остановите прежний экземпляр Amartu или измените порт в .env.`,
        ),
      ),
    );
    probe.listen(Number(port), () => probe.close(resolve));
  });
}

async function waitHttp(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (stopping) throw new Error('Один из процессов Amartu остановился.');
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1500) })).ok) return;
    } catch {}
    await delay(500);
  }
  throw new Error(`Не удалось дождаться ${url}. Смотрите сообщения процесса выше.`);
}

function stop() {
  stopping = true;
  // #ENG IPC gives Windows children time to flush writes before a forced fallback.
  // #RU IPC позволяет дочерним процессам Windows завершить запись перед принудительным резервным завершением.
  children.forEach((child) => {
    if (child.connected) child.send({ type: 'shutdown' }, () => undefined);
    else child.kill('SIGTERM');
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGTERM');
    }, 5000);
    timer.unref();
  });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  if (Number(process.versions.node.split('.')[0]) < 22)
    throw new Error(`Нужен Node.js 22+, установлен ${process.versions.node}.`);
  if (!existsSync(join(root, '.env'))) {
    await copyFile(join(root, '.env.example'), join(root, '.env'));
    console.log('Создан .env с локальными настройками.');
  }
  process.loadEnvFile(join(root, '.env'));
  env = { ...process.env };
  if (smoke)
    Object.assign(env, {
      AMARTU_WEB_PORT: '3008',
      AMARTU_API_PORT: '4008',
      AMARTU_WS_PORT: '12348',
      AMARTU_WEB_ORIGIN: 'http://localhost:3008',
      AMARTU_WS_URL: 'ws://localhost:12348',
      AMARTU_API_URL: 'http://localhost:4008',
    });
  if (!env.DATABASE_URL) throw new Error('В .env требуется DATABASE_URL для запуска с аккаунтами.');
  const webPort = Number(env.AMARTU_WEB_PORT || 3000);
  const apiPort = Number(env.AMARTU_API_PORT || 4000);
  const wsPort = Number(env.AMARTU_WS_PORT || 1234);
  await Promise.all([webPort, apiPort, wsPort].map(assertFree));
  const requiredFiles = [
    'node_modules/typescript/bin/tsc',
    'node_modules/esbuild/package.json',
    'node_modules/lucide-react/dist/lucide-react.d.ts',
  ];
  const missingCommands =
    process.platform === 'win32' && !existsSync(join(root, 'node_modules/.bin/tailwindcss.cmd'));
  if (missingCommands || requiredFiles.some((file) => !existsSync(join(root, file)))) {
    console.log('Восстановление зависимостей по package-lock.json…');
    await npm('ci');
  }
  const database = new URL(env.DATABASE_URL);
  if (['localhost', '127.0.0.1'].includes(database.hostname)) {
    await ensureDocker();
    await run('docker', ['compose', '-p', 'amartu-development', 'up', '-d', '--wait', 'postgres']);
  }
  await run(process.execPath, ['server/migrate.mjs']);
  await npm('run build');
  for (const entry of ['server/api-server.mjs', 'server/sync-server.mjs', 'dev.mjs']) {
    const child = launch(process.execPath, [entry], {
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });
    children.push(child);
    child.once('error', (error) => {
      console.error(error.message);
      stop();
      process.exitCode = 1;
    });
    child.once('exit', (code) => {
      if (!stopping) {
        console.error(`${entry} остановлен (${code}).`);
        stop();
        process.exitCode = 1;
      }
    });
  }
  await Promise.all([
    waitHttp(`http://localhost:${apiPort}/ready`),
    waitHttp(`http://localhost:${wsPort}/health`),
    waitHttp(`http://localhost:${webPort}/?dashboard=1`),
  ]);
  const url = `http://localhost:${webPort}/?dashboard=1`;
  console.log(
    `\nAmartu готова: ${url}\nДля остановки нажмите Ctrl+C. PostgreSQL останется запущенной.`,
  );
  if (smoke) {
    console.log('PASS managed startup smoke test');
    stop();
  } else if (process.platform === 'win32' && !process.argv.includes('--no-browser'))
    launch('cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], { stdio: 'ignore' });
} catch (error) {
  console.error(`\nОшибка запуска: ${error.message}`);
  stop();
  process.exitCode = 1;
}
