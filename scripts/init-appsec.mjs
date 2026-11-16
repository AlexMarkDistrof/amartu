import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

if (process.env.NODE_ENV === 'production')
  throw new Error('AppSec-стенд предназначен для локальной разработки.');

const file = new URL('../.env.appsec', import.meta.url);
try {
  await writeFile(file, `AMARTU_APPSEC_DB_PASSWORD=${randomBytes(32).toString('hex')}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('Создан .env.appsec с отдельным паролем PostgreSQL.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Используется существующий .env.appsec.');
}
