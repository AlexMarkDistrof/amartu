// #ENG Hold the advisory lock on one database connection throughout the migration run.
// #RU Блокировка миграций удерживается одним соединением на протяжении запуска.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from './db.mjs';

const migrationsDirectory = fileURLToPath(new URL('./migrations/', import.meta.url));
const pool = getPool();
let migrationClient;

try {
  migrationClient = await pool.connect();
  await migrationClient.query('SELECT pg_advisory_lock(42091001)');
  await migrationClient.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
  );
  const applied = new Set(
    (await migrationClient.query('SELECT name FROM schema_migrations')).rows.map((row) => row.name),
  );
  const files = (await readdir(migrationsDirectory)).filter((file) => file.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const client = migrationClient;
    try {
      await client.query('BEGIN');
      await client.query(await readFile(join(migrationsDirectory, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`Applied migration ${file}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
} finally {
  try {
    if (migrationClient) await migrationClient.query('SELECT pg_advisory_unlock(42091001)');
  } finally {
    migrationClient?.release();
    await closePool();
  }
}
