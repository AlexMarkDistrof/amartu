import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('AppSec setup and web entry points refuse to run in production', () => {
  for (const name of ['init-appsec', 'serve-appsec']) {
    const script = fileURLToPath(new URL(`../scripts/${name}.mjs`, import.meta.url));
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /AppSec-стенд/);
  }
});
